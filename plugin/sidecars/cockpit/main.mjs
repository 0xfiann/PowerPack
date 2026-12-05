import { execFile } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Response, SidecarApp } from 'sidecar_sdk';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = join(__dirname, '..', '..');
const GEMINI_CONFIG_DIR = join(homedir(), '.gemini', 'config');
const MAX_RULE_BYTES = 24000;
const TARGET_RULE_BYTES = 12000;

let cachedTelemetry = null;
let cachedAt = 0;
let inFlightTelemetry = null;
const CACHE_TTL_MS = 20000;

let regDirsCache = { dirs: null, at: 0 };
let sdkCache = { data: null, at: 0 };
let learnerCache = { data: null, at: 0 };
const REG_CACHE_TTL_MS = 60000;
const SDK_CACHE_TTL_MS = 120000;
const LEARNER_CACHE_TTL_MS = 60000;

function runExecFileAsync(file, args, options = {}) {
  return new Promise((resolveRun) => {
    execFile(
      file,
      args,
      {
        encoding: 'utf8',
        windowsHide: true,
        maxBuffer: 4 * 1024 * 1024,
        timeout: options.timeout ?? 6000,
        env: options.env ?? {
          ...process.env,
          PYTHONIOENCODING: 'utf-8',
          PYTHONUTF8: '1',
          PYTHONDONTWRITEBYTECODE: '1',
        },
      },
      (err, stdout, stderr) => {
        if (!err) {
          resolveRun({ ok: true, stdout: stdout || '', stderr: stderr || '' });
          return;
        }
        resolveRun({
          ok: false,
          stdout: stdout || '',
          stderr: stderr || err.message || '',
        });
      }
    );
  });
}

function splitPathDirs(raw) {
  const sep = process.platform === 'win32' ? ';' : ':';
  return String(raw || '')
    .split(sep)
    .map((d) => d.trim().replace(/^"(.*)"$/, '$1'))
    .filter(Boolean);
}

function dedupeDirs(dirs) {
  const seen = new Set();
  const out = [];
  for (const dir of dirs) {
    const key = process.platform === 'win32' ? dir.toLowerCase() : dir;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(dir);
    }
  }
  return out;
}

function getLocalBinDirs() {
  const homes = new Set([homedir()]);
  if (process.env.USERPROFILE) homes.add(process.env.USERPROFILE);
  return dedupeDirs([...homes].map((h) => join(h, '.local', 'bin')));
}

function getExtraUserBinDirs() {
  const homes = new Set([homedir()]);
  if (process.env.USERPROFILE) homes.add(process.env.USERPROFILE);
  return dedupeDirs([...homes].map((h) => join(h, '.bun', 'bin')));
}

async function getRegistryPathDirs() {
  if (process.platform !== 'win32') return [];
  const now = Date.now();
  if (regDirsCache.dirs && now - regDirsCache.at < REG_CACHE_TTL_MS) {
    return regDirsCache.dirs;
  }
  const res = await runExecFileAsync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      '[Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [Environment]::GetEnvironmentVariable("Path","User")',
    ],
    { timeout: 3500 }
  );
  const dirs = res.ok ? splitPathDirs(res.stdout) : [];
  regDirsCache = { dirs, at: now };
  return dirs;
}

function findBinaryInDirs(name, dirs) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, `${name}${ext}`);
      try {
        const st = lstatSync(candidate);
        if (!st.isDirectory()) {
          return candidate;
        }
      } catch {
        // Ignore missing or inaccessible paths
      }
    }
  }
  return null;
}

async function checkCliTools() {
  const tools = [
    'serena',
    'rg',
    'fd',
    'ast-grep',
    'jq',
    'uv',
    'ruff',
    ...(process.platform === 'win32' ? ['pwsh'] : []),
    'bun',
    'node',
    process.platform === 'win32' ? 'python' : 'python3',
    'git',
  ];
  const procDirs = dedupeDirs(splitPathDirs(process.env.PATH));
  const regDirs = await getRegistryPathDirs();
  const localBinDirs = getLocalBinDirs();
  const extraUserDirs = getExtraUserBinDirs();
  const allDirs = dedupeDirs([...procDirs, ...regDirs, ...localBinDirs, ...extraUserDirs]);

  return tools.map((name) => {
    const procPath = findBinaryInDirs(name, procDirs);
    const localPath = findBinaryInDirs(name, localBinDirs);
    const foundPath = procPath || findBinaryInDirs(name, allDirs);
    return {
      name,
      installed: Boolean(foundPath),
      activeInProcess: Boolean(procPath),
      inLocalBin: Boolean(localPath),
      path: foundPath,
    };
  });
}

async function checkPythonSdk(pythonPath, force = false) {
  const now = Date.now();
  if (!force && sdkCache.data && now - sdkCache.at < SDK_CACHE_TTL_MS) {
    return sdkCache.data;
  }

  const pyBin = pythonPath || (process.platform === 'win32' ? 'python' : 'python3');
  const probe = [
    'import importlib.util, importlib.metadata, json, pathlib, platform, sys',
    'out = {"installed": False, "packageName": "google-antigravity", "moduleName": "google.antigravity", "pythonExecutable": sys.executable, "pythonVersion": platform.python_version(), "sdkVersion": None, "modulePath": None, "bundledRuntime": False, "error": None}',
    'try:',
    '    spec = importlib.util.find_spec("google.antigravity")',
    '    if spec is not None:',
    '        out["installed"] = True',
    '        origin = spec.origin or (list(spec.submodule_search_locations)[0] if spec.submodule_search_locations else None)',
    '        out["modulePath"] = origin',
    '        if origin:',
    '            pkg_dir = pathlib.Path(origin).parent if str(origin).endswith("__init__.py") else pathlib.Path(origin)',
    '            out["bundledRuntime"] = (pkg_dir / "bin" / "localharness.exe").is_file() or (pkg_dir / "bin" / "localharness").is_file()',
    '        for pkg in ("google-antigravity", "google_antigravity"):',
    '            try:',
    '                out["sdkVersion"] = importlib.metadata.version(pkg)',
    '                break',
    '            except Exception:',
    '                pass',
    '    else:',
    '        out["error"] = "ModuleSpec not found"',
    'except Exception as exc:',
    '    out["error"] = f"{type(exc).__name__}: {exc}"',
    'print(json.dumps(out))',
  ].join('\n');

  const res = await runExecFileAsync(pyBin, ['-c', probe], { timeout: 6000 });
  if (res.ok && res.stdout.trim()) {
    try {
      const parsed = JSON.parse(res.stdout.trim());
      sdkCache = { data: parsed, at: now };
      return parsed;
    } catch {
      // Fall through to error return
    }
  }

  return {
    installed: false,
    packageName: 'google-antigravity',
    moduleName: 'google.antigravity',
    pythonExecutable: pythonPath || null,
    pythonVersion: null,
    sdkVersion: null,
    modulePath: null,
    bundledRuntime: false,
    error: (res.stderr || 'Python probe failed').trim().slice(0, 240),
  };
}

function readJsonSafe(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

function readMcpServersFromFile(filePath, scope) {
  const parsed = readJsonSafe(filePath);
  const map = parsed?.mcpServers && typeof parsed.mcpServers === 'object' ? parsed.mcpServers : {};
  return Object.entries(map).map(([name, cfg]) => ({
    name,
    scope,
    transport: cfg?.url || cfg?.serverUrl ? 'http' : 'stdio',
    command: cfg?.command || null,
    url: cfg?.url || cfg?.serverUrl || null,
  }));
}

function collectMcpServers() {
  const primary = [
    ...readMcpServersFromFile(join(PLUGIN_ROOT, 'mcp_config.json'), 'powerpack'),
    ...readMcpServersFromFile(join(GEMINI_CONFIG_DIR, 'mcp_config.json'), 'global'),
  ];

  const cfg = readJsonSafe(join(GEMINI_CONFIG_DIR, 'config.json'));
  const pluginStates = cfg?.plugins || {};
  const pluginsRoot = join(PLUGIN_ROOT, '..');
  const otherPlugins = [];

  if (existsSync(pluginsRoot)) {
    try {
      for (const entry of readdirSync(pluginsRoot, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name === 'powerpack') continue;
        const pluginManifest = readJsonSafe(join(pluginsRoot, entry.name, 'plugin.json'));
        if (!pluginManifest) continue;
        const enabled = pluginStates[entry.name]?.enabled !== false && pluginManifest.disabled !== true;
        if (!enabled) continue;
        otherPlugins.push(
          ...readMcpServersFromFile(join(pluginsRoot, entry.name, 'mcp_config.json'), `plugin:${entry.name}`)
        );
      }
    } catch {
      // Ignore unreadable sibling plugin directories
    }
  }

  const ecosystem = [...primary, ...otherPlugins];
  return {
    count: primary.length,
    names: primary.map((s) => s.name),
    servers: primary,
    ecosystemCount: ecosystem.length,
    ecosystemNames: ecosystem.map((s) => s.name),
    ecosystemServers: ecosystem,
  };
}

async function runLearnerAsync(pythonPath, force = false) {
  const now = Date.now();
  if (!force && learnerCache.data && now - learnerCache.at < LEARNER_CACHE_TTL_MS) {
    return learnerCache.data;
  }
  const fallback = {
    transcripts_scanned: 0,
    tool_failures_count: 0,
    user_corrections_count: 0,
    top_signatures: [],
    user_corrections: [],
  };
  const learnerScript = join(PLUGIN_ROOT, 'scripts', 'transcript-self-learner.py');
  if (!existsSync(learnerScript)) return fallback;

  const pyBin = pythonPath || (process.platform === 'win32' ? 'python' : 'python3');
  const res = await runExecFileAsync(pyBin, ['-B', learnerScript, '--days', '14', '--limit', '25', '--json'], {
    timeout: 8000,
  });
  if (!res.ok || !res.stdout.trim()) return fallback;
  try {
    const parsed = JSON.parse(res.stdout.replace(/^\uFEFF/, ''));
    const out = {
      transcripts_scanned: parsed.transcripts_scanned || 0,
      tool_failures_count: parsed.tool_failures_count || 0,
      user_corrections_count: parsed.user_corrections_count || 0,
      top_signatures: Array.isArray(parsed.top_signatures) ? parsed.top_signatures : [],
      user_corrections: Array.isArray(parsed.user_corrections) ? parsed.user_corrections : [],
    };
    learnerCache = { data: out, at: now };
    return out;
  } catch {
    return fallback;
  }
}

async function collectTelemetry(force = false) {
  const now = Date.now();
  if (!force && cachedTelemetry && now - cachedAt < CACHE_TTL_MS) {
    return cachedTelemetry;
  }
  if (inFlightTelemetry) {
    return inFlightTelemetry;
  }

  inFlightTelemetry = (async () => {
    try {

  const pluginJson = readJsonSafe(join(PLUGIN_ROOT, 'plugin.json'));
  const version = pluginJson?.version || '4.2.0';

  const rulesDir = join(PLUGIN_ROOT, 'rules');
  const ruleFiles = existsSync(rulesDir)
    ? readdirSync(rulesDir)
        .filter((f) => f.toLowerCase().endsWith('.md'))
        .sort()
        .map((name) => ({ name, bytes: statSync(join(rulesDir, name)).size }))
    : [];
  const ruleBytes = ruleFiles.reduce((sum, item) => sum + item.bytes, 0);
  const maxSingleRuleBytes = ruleFiles.reduce((mx, item) => Math.max(mx, item.bytes), 0);

  let hooksList = [];
  const hooksRaw = readJsonSafe(join(PLUGIN_ROOT, 'hooks.json'));
  if (hooksRaw && typeof hooksRaw === 'object') {
    hooksList = Object.entries(hooksRaw).map(([name, cfg]) => ({
      name,
      enabled: cfg?.enabled !== false,
      events: Object.keys(cfg || {}).filter((k) => k !== 'enabled'),
    }));
  }

      const skillsDir = join(PLUGIN_ROOT, 'skills');
      const skills = existsSync(skillsDir)
        ? readdirSync(skillsDir, { withFileTypes: true })
            .filter((d) => d.isDirectory() && existsSync(join(skillsDir, d.name, 'SKILL.md')))
            .map((d) => d.name)
        : [];

  const agentsDir = join(PLUGIN_ROOT, 'agents');
  const agents = existsSync(agentsDir)
    ? readdirSync(agentsDir).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, ''))
    : [];

  const cliTools = await checkCliTools();
  const pythonTool = cliTools.find((t) => t.name === 'python' || t.name === 'python3');
  const mcpServers = collectMcpServers();

  // Run fast SDK probe and transcript mining concurrently without blocking the HTTP server
  const [pythonSdk, learner] = await Promise.all([
    checkPythonSdk(pythonTool?.path, force),
    runLearnerAsync(pythonTool?.path, force),
  ]);

  cachedTelemetry = {
    updatedAt: new Date().toISOString(),
    version,
    ruleBudget: {
      files: ruleFiles,
      bytes: ruleBytes,
      targetMaxBytes: TARGET_RULE_BYTES,
      hardCapBytes: MAX_RULE_BYTES,
      percentOfHardCap: Math.round((ruleBytes / MAX_RULE_BYTES) * 1000) / 10,
      status:
        maxSingleRuleBytes > MAX_RULE_BYTES
          ? 'over_cap'
          : ruleBytes > TARGET_RULE_BYTES
            ? 'warning'
            : 'healthy',
    },
    hooks: hooksList,
    skills,
    agents,
    cliTools,
    pythonSdk,
    mcpServers,
    learner,
  };
      cachedAt = Date.now();
      return cachedTelemetry;
    } finally {
      inFlightTelemetry = null;
    }
  })();

  return inFlightTelemetry;
}

const app = new SidecarApp();

app.page(
  '/',
  () =>
    new Response(readFileSync(join(__dirname, 'index.html'), 'utf-8'), {
      contentType: 'text/html; charset=utf-8',
    })
);

app.api(
  '/api/telemetry',
  async (data) =>
    new Response(JSON.stringify(await collectTelemetry(data?.refresh === '1')), {
      contentType: 'application/json; charset=utf-8',
    }),
  'GET'
);

app.run();
