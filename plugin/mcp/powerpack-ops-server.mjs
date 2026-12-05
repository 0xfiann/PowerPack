#!/usr/bin/env node
/**
 * PowerPack Ops MCP Server v4.2 (Pure Node.js v24 Built-ins)
 *
 * Newline-delimited JSON-RPC 2.0 over stdio exposing:
 * - Tools: check_system_arsenal, mine_session_learnings, scaffold_workspace_agents, scaffold_project_doc, verify_workspace_health
 * - MCP App Resource (SEP-1865): ui://powerpack-ops/dashboard.html
 */

import { execFile } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = import.meta.dirname ?? dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(__dirname, '..');
const GEMINI_CONFIG_DIR = join(homedir(), '.gemini', 'config');
const LEARNER_SCRIPT = join(PLUGIN_ROOT, 'scripts', 'transcript-self-learner.py');
const STARTER_KIT_RULES_DIR =
  process.env.AGY_STARTER_KIT_RULES_DIR || join(PLUGIN_ROOT, 'starter-rules');

const DASHBOARD_URI = 'ui://powerpack-ops/dashboard.html';
const DASHBOARD_MIME = 'text/html;profile=mcp-app';
const DEFAULT_PROTOCOL_VERSION = '2025-03-26';
const SERVER_INFO = { name: 'powerpack-ops', version: '4.2.0' };

const TARGET_RULE_BYTES = 12000;
const MAX_RULE_BYTES = 24000;
const CLI_BINARIES = [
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

const FALLBACK_STARTER_RULES = {
  'typescript-web.md': `---
trigger: glob
globs: "**/*.ts, **/*.tsx, **/*.mts"
---

# TypeScript & Web Engineering Rules

1. **Strict Type Safety**: Avoid \`any\`. Narrow untrusted inputs (\`unknown\`) explicitly and handle rejected Promises.
2. **Respect Lockfiles**: Follow existing \`bun.lock\`, \`pnpm-lock.yaml\`, or \`package-lock.json\`; default to \`bun\`/\`bunx\` when greenfield.
3. **Windows-Safe Node**: Use \`node:path\`, strip optional UTF-8 BOM on stdin/JSON, and route \`.cmd\` shims via \`cmd.exe /d /s /c\` with \`windowsVerbatimArguments: true\` instead of calling \`npm.cmd\` directly in \`execFileSync\`.
4. **Pre-Completion Checks**: Run \`node --check\` on \`.mjs\` files and the repo typecheck before reporting completion.
`,
  'python-fast.md': `---
trigger: glob
globs: "**/*.py, **/pyproject.toml"
---

# Python & Fast Tooling Rules

1. **Modern \`uv\` + \`ruff\` Workflow**: Prefer \`uv\` (\`uv run\`, \`uv sync\`, \`uvx\`) unless the repository locks another environment manager.
2. **Mandatory Syntax & Lint Checks**: Run \`python -m py_compile <files>\` and \`ruff check\` (falling back to \`%USERPROFILE%\\.local\\bin\\ruff.exe\` on Windows if needed) before finishing.
3. **Clean Stdlib & UTF-8 I/O**: Use \`encoding="utf-8"\` on file operations and invoke subprocesses via argument arrays without \`shell=True\`.
`,
  'ui-popup-consistency.md': `---
trigger: glob
globs: "**/popup*.html, **/popup*.css, **/popup*.tsx, **/manifest.json"
---

# UI Popup & Extension Window Consistency Rules

1. **Fixed Outer Dimensions Across Menu Tabs**: Lock deterministic width and height on \`html\`, \`body\`, and the root popup container so tab switches never resize or jitter the window.
2. **Stable Header & Dedicated Scroll Area**: Use a flex column shell with a fixed header/tab bar and \`overflow-y: auto; scrollbar-gutter: stable;\` on the inner body viewport.
3. **Manifest & Visual Verification**: Keep \`manifest.json\` valid JSON with strict MV3 CSP and verify identical bounding boxes across all tabs.
`,
  'verification-and-e2e.md': `---
trigger: model_decision
description: Verification, regression testing, persistent Playwright E2E spec standards, and strict ban on diagnostic suppressions when building features, web UIs, or fixing bugs.
---

# Verification, E2E Regression & Zero-Suppression Standards

1. **Layered Test & Check Order**: Execute the most targeted unit or integration test suite covering modified files first, followed by project-wide typechecking (\`tsc --noEmit\`, \`pyright\`/\`mypy\`), syntax/lint gates (\`ruff check\`, \`biome\`/\`eslint\`), and build verification.
2. **Visual Check -> Persistent Playwright CI Spec**: For web UI and \`localhost\` changes, inspect live rendering, console errors, and network requests via \`browser\` / \`chrome-devtools\` first, then codify critical user journeys and bug regressions into **persistent Playwright test specs** (\`@playwright/test\` via \`playwright\` MCP) inside the repository so CI enforces regression safety permanently.
3. **Zero Silent Quality-Bar Lowering**: Never bypass failing checks, type errors, or flaky assertions using \`@ts-ignore\`, \`@ts-expect-error\`, \`eslint-disable\`, \`biome-ignore\`, \`# noqa\`, \`# type: ignore\`, or skipped tests (\`.skip\`, \`xit\`, \`pytest.mark.skip\`) without explicit user approval.
4. **Clean Workspace Artifacts**: Direct temporary Playwright snapshots/traces to \`%TEMP%\\playwright-mcp\` (or gitignored test-results folders) so repository roots stay clean.
`,
};

function sendMessage(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function sendResult(id, result) {
  sendMessage({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  sendMessage({ jsonrpc: '2.0', id, error: err });
}

function runExecFile(file, args, options = {}) {
  return new Promise((resolveRun) => {
    execFile(
      file,
      args,
      {
        encoding: 'utf8',
        windowsHide: true,
        windowsVerbatimArguments: Boolean(options.windowsVerbatimArguments),
        maxBuffer: 4 * 1024 * 1024,
        timeout: options.timeout ?? 5000,
        cwd: options.cwd,
        env: options.env ?? {
          ...process.env,
          PYTHONIOENCODING: 'utf-8',
          PYTHONUTF8: '1',
          PYTHONDONTWRITEBYTECODE: '1',
        },
      },
      (error, stdout, stderr) => {
        if (!error) {
          resolveRun({ ok: true, code: 0, stdout: stdout || '', stderr: stderr || '' });
          return;
        }
        const code = typeof error.code === 'number' ? error.code : 1;
        resolveRun({
          ok: false,
          code,
          stdout: stdout || '',
          stderr: stderr || error.message || '',
          errorMessage: error.message,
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
  const result = [];
  for (const dir of dirs) {
    const key = process.platform === 'win32' ? dir.toLowerCase() : dir;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(dir);
    }
  }
  return result;
}

function getLocalBinDirs() {
  const homes = new Set([homedir()]);
  if (process.env.USERPROFILE) homes.add(process.env.USERPROFILE);
  const dirs = [];
  for (const h of homes) {
    dirs.push(join(h, '.local', 'bin'));
  }
  return dedupeDirs(dirs);
}

function getExtraUserBinDirs() {
  const homes = new Set([homedir()]);
  if (process.env.USERPROFILE) homes.add(process.env.USERPROFILE);
  const dirs = [];
  for (const h of homes) {
    dirs.push(join(h, '.bun', 'bin'));
  }
  return dedupeDirs(dirs);
}

const VERSION_CACHE = new Map();
let regDirsCache = { dirs: null, at: 0 };

async function getRegistryPathDirs() {
  if (process.platform !== 'win32') return [];
  const now = Date.now();
  if (regDirsCache.dirs && now - regDirsCache.at < 60000) {
    return regDirsCache.dirs;
  }
  const res = await runExecFile(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      '[Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [Environment]::GetEnvironmentVariable("Path","User")',
    ],
    { timeout: 4000 }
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
        // Use lstatSync so Windows Store App Execution Aliases (e.g. WindowsApps\pwsh.exe) are detected.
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

function quoteCmdArg(arg) {
  return `"${String(arg).replace(/"/g, '""')}"`;
}

async function readBinaryVersion(binPath) {
  let cacheKey = binPath;
  try {
    const st = lstatSync(binPath);
    cacheKey = `${binPath}|${st.mtimeMs}`;
  } catch {
    // Fallback to raw path cache key
  }
  if (VERSION_CACHE.has(cacheKey)) {
    return VERSION_CACHE.get(cacheKey);
  }
  const lower = binPath.toLowerCase();
  const isBatch = process.platform === 'win32' && (lower.endsWith('.cmd') || lower.endsWith('.bat'));
  const res = isBatch
    ? await runExecFile(
        process.env.ComSpec || 'cmd.exe',
        ['/d', '/s', '/c', `"${quoteCmdArg(binPath)} --version"`],
        { timeout: 2500, windowsVerbatimArguments: true }
      )
    : await runExecFile(binPath, ['--version'], { timeout: 2500 });
  const text = `${res.stdout}\n${res.stderr}`.trim();
  if (!text) return null;
  const firstLine = text.split(/\r?\n/).find((ln) => ln.trim()) || '';
  const ver = firstLine.trim().slice(0, 120) || null;
  if (ver) VERSION_CACHE.set(cacheKey, ver);
  return ver;
}

async function inspectCliArsenal() {
  const procDirs = dedupeDirs(splitPathDirs(process.env.PATH));
  const regDirs = await getRegistryPathDirs();
  const localBinDirs = getLocalBinDirs();
  const extraUserDirs = getExtraUserBinDirs();
  const allDirs = dedupeDirs([...procDirs, ...regDirs, ...localBinDirs, ...extraUserDirs]);

  const tools = await Promise.all(
    CLI_BINARIES.map(async (name) => {
      const procPath = findBinaryInDirs(name, procDirs);
      const localPath = findBinaryInDirs(name, localBinDirs);
      const anyPath = procPath || findBinaryInDirs(name, allDirs);
      const version = anyPath ? await readBinaryVersion(anyPath) : null;
      return {
        name,
        installed: Boolean(anyPath),
        activeInProcess: Boolean(procPath),
        inLocalBin: Boolean(localPath),
        path: anyPath,
        version,
      };
    })
  );

  return { tools, allDirs };
}

async function inspectPythonSdk(pythonPath) {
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

  const res = await runExecFile(pyBin, ['-c', probe], { timeout: 6000 });
  if (res.ok && res.stdout.trim()) {
    try {
      return JSON.parse(res.stdout.trim());
    } catch {
      // Fall through to structured error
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
    error: (res.stderr || res.errorMessage || 'Python execution failed').trim().slice(0, 240),
  };
}

function inspectHooks() {
  const hooksPath = join(PLUGIN_ROOT, 'hooks.json');
  if (!existsSync(hooksPath)) return { path: hooksPath, exists: false, entries: [] };
  try {
    const raw = JSON.parse(readFileSync(hooksPath, 'utf8').replace(/^\uFEFF/, ''));
    const entries = Object.entries(raw).map(([name, cfg]) => {
      const events = Object.keys(cfg || {}).filter((k) => k !== 'enabled');
      const scripts = [];
      for (const ev of events) {
        const blocks = Array.isArray(cfg[ev]) ? cfg[ev] : [];
        for (const block of blocks) {
          const innerHooks = Array.isArray(block?.hooks) ? block.hooks : [block];
          for (const hk of innerHooks) {
            if (typeof hk?.command === 'string') {
              const match = hk.command.match(/\.\/scripts\/([^\s"']+)/);
              const scriptRel = match ? `scripts/${match[1]}` : null;
              const scriptExists = scriptRel ? existsSync(join(PLUGIN_ROOT, scriptRel)) : null;
              scripts.push({ event: ev, command: hk.command, scriptExists });
            }
          }
        }
      }
      return {
        name,
        enabled: cfg?.enabled !== false,
        events,
        scripts,
      };
    });
    return { path: hooksPath, exists: true, entries };
  } catch (err) {
    return { path: hooksPath, exists: true, error: err.message, entries: [] };
  }
}

function inspectRuleBudget() {
  const rulesDir = join(PLUGIN_ROOT, 'rules');
  if (!existsSync(rulesDir)) {
    return {
      path: rulesDir,
      exists: false,
      files: [],
      bytes: 0,
      lines: 0,
      targetMaxBytes: TARGET_RULE_BYTES,
      hardCapBytes: MAX_RULE_BYTES,
      percentOfHardCap: 0,
      status: 'missing',
    };
  }
  const mdFiles = readdirSync(rulesDir)
    .filter((f) => f.toLowerCase().endsWith('.md'))
    .sort();
  let totalBytes = 0;
  let totalLines = 0;
  let maxSingleFileBytes = 0;
  const files = mdFiles.map((name) => {
    const fullPath = join(rulesDir, name);
    const content = readFileSync(fullPath, 'utf8');
    const bytes = Buffer.byteLength(content, 'utf8');
    const lines = content ? content.split(/\r?\n/).length : 0;
    totalBytes += bytes;
    totalLines += lines;
    if (bytes > maxSingleFileBytes) maxSingleFileBytes = bytes;
    return { name, bytes, lines };
  });
  const percentOfHardCap = Math.round((totalBytes / MAX_RULE_BYTES) * 1000) / 10;
  const status =
    maxSingleFileBytes > MAX_RULE_BYTES
      ? 'over_cap'
      : totalBytes > TARGET_RULE_BYTES
        ? 'warning'
        : 'healthy';
  return {
    path: rulesDir,
    exists: files.length > 0,
    files,
    bytes: totalBytes,
    lines: totalLines,
    targetMaxBytes: TARGET_RULE_BYTES,
    hardCapBytes: MAX_RULE_BYTES,
    percentOfHardCap,
    status,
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

function inspectMcpConfig() {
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
        const enabled =
          pluginStates[entry.name]?.enabled !== false && pluginManifest.disabled !== true;
        if (!enabled) continue;
        otherPlugins.push(
          ...readMcpServersFromFile(
            join(pluginsRoot, entry.name, 'mcp_config.json'),
            `plugin:${entry.name}`
          )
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

function inspectCapabilities() {
  const skillsDir = join(PLUGIN_ROOT, 'skills');
  const skills = existsSync(skillsDir)
    ? readdirSync(skillsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && existsSync(join(skillsDir, d.name, 'SKILL.md')))
        .map((d) => d.name)
        .sort()
    : [];

  const agentsDir = join(PLUGIN_ROOT, 'agents');
  const agents = existsSync(agentsDir)
    ? readdirSync(agentsDir)
        .filter((f) => f.endsWith('.md'))
        .map((f) => f.replace(/\.md$/, ''))
        .sort()
    : [];

  return { skills, agents };
}

function getPluginVersion() {
  try {
    const pkg = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'plugin.json'), 'utf8').replace(/^\uFEFF/, ''));
    return pkg?.version || '4.2.0';
  } catch {
    return '4.2.0';
  }
}

function sanitizeInlineText(val, maxLen = 120) {
  return String(val || '')
    .replace(/[\r\n\t`<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function assertSafeTargetDir(rawDir, options = {}) {
  const allowWrite = Boolean(options.allowWrite);
  if (typeof rawDir !== 'string' || !rawDir.trim()) {
    return { ok: false, error: 'targetDir must be a non-empty directory path string.' };
  }
  if (rawDir.includes('\0')) {
    return { ok: false, error: 'targetDir contains invalid null byte.' };
  }
  const resolved = resolve(rawDir.trim());
  if (resolved === resolve(resolved, '..')) {
    return { ok: false, error: 'Refusing filesystem root as targetDir.' };
  }
  let real = resolved;
  try {
    real = realpathSync.native(resolved);
  } catch {
    try {
      real = join(realpathSync.native(dirname(resolved)), basename(resolved));
    } catch {
      // Non-existent parent directory on greenfield scaffold
    }
  }
  const norm = real.replace(/\\/g, '/').toLowerCase();
  const rawNorm = rawDir.replace(/\\/g, '/').toLowerCase();
  const homeNorm = homedir().replace(/\\/g, '/').toLowerCase();

  if (
    [norm, rawNorm].some(
      (p) =>
        /(^|\/)workspaces?\/\.private(\/|$)/.test(p) ||
        /(^|\/)\.private(\/|$)/.test(p)
    )
  ) {
    return { ok: false, error: 'Boundary violation: paths targeting .private are strictly forbidden.' };
  }

  if (
    norm.startsWith(`${homeNorm}/.ssh`) ||
    norm.startsWith(`${homeNorm}/.aws`) ||
    norm.startsWith(`${homeNorm}/.gnupg`) ||
    norm.startsWith('c:/windows') ||
    norm.startsWith('c:/program files')
  ) {
    return { ok: false, error: 'Boundary violation: system or credential directory is off-limits.' };
  }

  if (
    allowWrite &&
    (norm.startsWith(`${homeNorm}/.gemini/config`) || norm.startsWith(`${homeNorm}/.gemini/antigravity/builtin`))
  ) {
    return { ok: false, error: 'Boundary violation: scaffold tools cannot overwrite live global Antigravity config.' };
  }

  return { ok: true, resolved: real };
}

async function handleCheckSystemArsenal() {
  const [{ tools }, hooks, ruleBudget, mcpServers, { skills, agents }] = await Promise.all([
    inspectCliArsenal(),
    Promise.resolve(inspectHooks()),
    Promise.resolve(inspectRuleBudget()),
    Promise.resolve(inspectMcpConfig()),
    Promise.resolve(inspectCapabilities()),
  ]);

  const pythonTool = tools.find((t) => t.name === 'python' || t.name === 'python3');
  const pythonSdk = await inspectPythonSdk(pythonTool?.path);

  const installedCount = tools.filter((t) => t.installed).length;
  const activeCount = tools.filter((t) => t.activeInProcess).length;
  const missingNames = tools.filter((t) => !t.installed).map((t) => t.name);

  const structuredContent = {
    tool: 'check_system_arsenal',
    generatedAt: new Date().toISOString(),
    pluginVersion: getPluginVersion(),
    ruleBudget,
    pythonSdk,
    hooks,
    mcpServers,
    skills,
    agents,
    cliSummary: {
      total: tools.length,
      installed: installedCount,
      activeInProcess: activeCount,
      missing: missingNames,
    },
    cliTools: tools,
  };

  const lines = [
    `PowerPack v${structuredContent.pluginVersion} Arsenal Check`,
    `- CLI Binaries: ${installedCount}/${tools.length} installed (${activeCount} active in current PATH)${
      missingNames.length ? `; missing: ${missingNames.join(', ')}` : ''
    }`,
    `- Python SDK (google.antigravity): ${
      pythonSdk.installed ? `installed (${pythonSdk.sdkVersion || 'module present'})` : `missing (${pythonSdk.error || 'not found'})`
    }`,
    `- Rules Budget (${(ruleBudget.files || []).map((f) => `${f.name}:${f.bytes}B`).join(' + ') || 'rules/*.md'}): ${ruleBudget.bytes}/${ruleBudget.hardCapBytes} bytes (${ruleBudget.percentOfHardCap}%, ${ruleBudget.status})`,
    `- Hooks (${hooks.entries.length}): ${hooks.entries.map((h) => `${h.name}:${h.enabled ? 'on' : 'off'}`).join(', ') || 'none'}`,
    `- MCP Servers (core: ${mcpServers.count}, ecosystem: ${mcpServers.ecosystemCount}): ${(mcpServers.ecosystemNames || mcpServers.names).join(', ') || 'none'}`,
    `- Capabilities: ${agents.length} subagents (${agents.join(', ') || 'none'}) | ${skills.length} skills (${skills.join(', ') || 'none'})`,
  ];

  return {
    content: [{ type: 'text', text: lines.join('\n') }],
    structuredContent,
    _meta: { ui: { resourceUri: DASHBOARD_URI } },
  };
}

async function handleMineSessionLearnings(args = {}) {
  const days =
    Number.isInteger(args.days) && args.days >= 0 && args.days <= 365 ? args.days : 14;
  const limit =
    Number.isInteger(args.limit) && args.limit >= 1 && args.limit <= 200 ? args.limit : 25;

  if (!existsSync(LEARNER_SCRIPT)) {
    return {
      isError: true,
      content: [{ type: 'text', text: `Learner script not found: ${LEARNER_SCRIPT}` }],
      structuredContent: {
        tool: 'mine_session_learnings',
        error: `Missing script: ${LEARNER_SCRIPT}`,
      },
      _meta: { ui: { resourceUri: DASHBOARD_URI } },
    };
  }

  const pyBin = process.platform === 'win32' ? 'python' : 'python3';
  const res = await runExecFile(
    pyBin,
    [LEARNER_SCRIPT, '--days', String(days), '--limit', String(limit), '--json'],
    { timeout: 12000 }
  );

  if (!res.ok) {
    return {
      isError: true,
      content: [{ type: 'text', text: `Failed running transcript-self-learner.py: ${res.stderr}` }],
      structuredContent: {
        tool: 'mine_session_learnings',
        error: res.stderr.trim() || res.errorMessage,
      },
      _meta: { ui: { resourceUri: DASHBOARD_URI } },
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(res.stdout.replace(/^\uFEFF/, ''));
  } catch (err) {
    return {
      isError: true,
      content: [{ type: 'text', text: `Invalid JSON from transcript-self-learner.py: ${err.message}` }],
      structuredContent: { tool: 'mine_session_learnings', error: err.message },
      _meta: { ui: { resourceUri: DASHBOARD_URI } },
    };
  }

  const topSignatures = Array.isArray(parsed.top_signatures) ? parsed.top_signatures : [];
  const userCorrections = Array.isArray(parsed.user_corrections) ? parsed.user_corrections : [];

  const candidateGuardrails = [
    ...topSignatures.slice(0, 5).map((item) => ({
      kind: 'error_signature',
      tool: item.tool,
      count: item.count,
      signature: item.signature,
      target: 'rules/AGENTS.md or .agents/rules/',
      guardrail: `[${item.tool}] Guard against \`${item.signature}\` (observed ${item.count}x).`,
    })),
    ...userCorrections.slice(0, 5).map((corr) => ({
      kind: 'user_correction',
      conversationId: corr.conversation_id,
      stepIndex: corr.step_index,
      precedingTools: corr.preceding_tools || [],
      target: '.agents/rules/ or skills/',
      guardrail: `[User Correction] ${String(corr.user_text || '').slice(0, 180)}`,
    })),
  ];

  const structuredContent = {
    tool: 'mine_session_learnings',
    generatedAt: new Date().toISOString(),
    days,
    limit,
    transcripts_scanned: parsed.transcripts_scanned || 0,
    tool_failures_count: parsed.tool_failures_count || 0,
    user_corrections_count: parsed.user_corrections_count || 0,
    top_signatures: topSignatures,
    user_corrections: userCorrections,
    candidateGuardrails,
  };

  const summaryLines = [
    `Session Learning Digest (last ${days} days, limit ${limit})`,
    `- Transcripts scanned: ${structuredContent.transcripts_scanned}`,
    `- Tool failures: ${structuredContent.tool_failures_count} | User corrections: ${structuredContent.user_corrections_count}`,
    '',
    'Candidate Guardrails:',
    ...candidateGuardrails.map((g) => `- ${g.guardrail}`),
  ];

  return {
    content: [{ type: 'text', text: summaryLines.join('\n') }],
    structuredContent,
    _meta: { ui: { resourceUri: DASHBOARD_URI } },
  };
}

function handleScaffoldWorkspaceAgents(args = {}) {
  const check = assertSafeTargetDir(args.targetDir, { allowWrite: true });
  if (!check.ok) {
    return {
      isError: true,
      content: [{ type: 'text', text: check.error }],
      structuredContent: { tool: 'scaffold_workspace_agents', error: check.error, rejected: true },
      _meta: { ui: { resourceUri: DASHBOARD_URI } },
    };
  }

  const targetRoot = check.resolved;
  const overwrite = Boolean(args.overwrite);
  const destRulesDir = join(targetRoot, '.agents', 'rules');
  mkdirSync(destRulesDir, { recursive: true });

  const starterFiles =
    existsSync(STARTER_KIT_RULES_DIR) && statSync(STARTER_KIT_RULES_DIR).isDirectory()
      ? readdirSync(STARTER_KIT_RULES_DIR).filter((f) => {
          const full = join(STARTER_KIT_RULES_DIR, f);
          const lst = lstatSync(full);
          return lst.isFile() && !lst.isSymbolicLink() && f.endsWith('.md');
        })
      : [];

  const sourceMode = starterFiles.length > 0 ? 'starter-kit' : 'fallback';
  const entries =
    sourceMode === 'starter-kit'
      ? starterFiles.map((name) => ({ name, src: join(STARTER_KIT_RULES_DIR, name) }))
      : Object.entries(FALLBACK_STARTER_RULES).map(([name, content]) => ({ name, content }));

  const written = [];
  const skipped = [];

  for (const entry of entries) {
    const destPath = join(destRulesDir, entry.name);
    if (existsSync(destPath) && !overwrite) {
      skipped.push({ file: entry.name, path: destPath, reason: 'exists_and_overwrite_false' });
      continue;
    }
    if (entry.src) {
      copyFileSync(entry.src, destPath);
    } else {
      writeFileSync(destPath, entry.content, 'utf8');
    }
    const bytes = statSync(destPath).size;
    written.push({ file: entry.name, path: destPath, bytes });
  }

  const structuredContent = {
    tool: 'scaffold_workspace_agents',
    generatedAt: new Date().toISOString(),
    targetDir: targetRoot,
    destRulesDir,
    sourceMode,
    overwrite,
    written,
    skipped,
  };

  const text = [
    `Scaffolded .agents/rules in ${destRulesDir} (source: ${sourceMode}, overwrite: ${overwrite})`,
    `- Written (${written.length}): ${written.map((w) => `${w.file} (${w.bytes} B)`).join(', ') || 'none'}`,
    `- Skipped (${skipped.length}): ${skipped.map((s) => s.file).join(', ') || 'none'}`,
  ].join('\n');

  return {
    content: [{ type: 'text', text }],
    structuredContent,
    _meta: { ui: { resourceUri: DASHBOARD_URI } },
  };
}

function handleScaffoldProjectDoc(args = {}) {
  const check = assertSafeTargetDir(args.targetDir, { allowWrite: true });
  if (!check.ok) {
    return {
      isError: true,
      content: [{ type: 'text', text: check.error }],
      structuredContent: { tool: 'scaffold_project_doc', error: check.error, rejected: true },
      _meta: { ui: { resourceUri: DASHBOARD_URI } },
    };
  }

  const targetRoot = check.resolved;
  if (existsSync(targetRoot) && !statSync(targetRoot).isDirectory()) {
    const errMsg = `Target path exists and is not a directory: ${targetRoot}`;
    return {
      isError: true,
      content: [{ type: 'text', text: errMsg }],
      structuredContent: { tool: 'scaffold_project_doc', error: errMsg },
      _meta: { ui: { resourceUri: DASHBOARD_URI } },
    };
  }
  mkdirSync(targetRoot, { recursive: true });
  const overwrite = Boolean(args.overwrite);
  const destPath = join(targetRoot, 'AGENTS.md');

  if (existsSync(destPath) && !overwrite) {
    const existingContent = readFileSync(destPath, 'utf8');
    const existingLines = existingContent.trimEnd() ? existingContent.trimEnd().split(/\r?\n/).length : 0;
    const msg = `Skipped: ${destPath} already exists (${existingLines} lines). Pass overwrite=true to replace.`;
    return {
      content: [{ type: 'text', text: msg }],
      structuredContent: {
        tool: 'scaffold_project_doc',
        generatedAt: new Date().toISOString(),
        targetDir: targetRoot,
        destPath,
        action: 'skipped',
        lines: existingLines,
        bytes: Buffer.byteLength(existingContent, 'utf8'),
      },
      _meta: { ui: { resourceUri: DASHBOARD_URI } },
    };
  }

  const projName =
    sanitizeInlineText(args.projectName, 64) || sanitizeInlineText(basename(targetRoot), 64) || 'project';

  let stackDesc = 'Modular TypeScript / Python engineering workspace';
  let commandsBlock = [
    '- Setup: `bun install` (or `uv sync`)',
    '- Dev / Run: `bun run dev` (or `uv run python src/main.py`)',
    '- Test & Lint: `bun test` / `ruff check --select E9,F63,F7,F82 .`',
  ];
  let depsLine = '- Standard runtime built-ins preferred; pin external packages explicitly in lockfiles.';
  let snippetLang = 'ts';
  let snippetCode = 'export async function executeTask(id: string): Promise<Result> { /* strict typed IO */ }';

  const pkgPath = join(targetRoot, 'package.json');
  const pyprojPath = join(targetRoot, 'pyproject.toml');
  const foundryPath = join(targetRoot, 'foundry.toml');
  const cargoPath = join(targetRoot, 'Cargo.toml');

  if (existsSync(foundryPath)) {
    stackDesc = 'Solidity smart-contract & EVM engineering workspace managed with Foundry (`forge`/`cast`/`anvil`).';
    commandsBlock = [
      '- Build: `forge build --sizes`',
      '- Test & Fuzz: `forge test -vvv`',
      '- Format & Gas Snapshot: `forge fmt --check && forge snapshot`',
    ];
    depsLine = '- Foundry stdlib (`forge-std`) and audited OpenZeppelin primitives (`SafeERC20`, `ReentrancyGuard`).';
    snippetLang = 'solidity';
    snippetCode = 'error Unauthorized(); function execute(uint256 minOut) external nonReentrant { /* CEI */ }';
  } else if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8').replace(/^\uFEFF/, ''));
      const isPlainObj = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v));
      const pm = existsSync(join(targetRoot, 'pnpm-lock.yaml'))
        ? 'pnpm'
        : existsSync(join(targetRoot, 'yarn.lock'))
          ? 'yarn'
          : existsSync(join(targetRoot, 'package-lock.json'))
            ? 'npm'
            : 'bun';
      const runCmd = pm === 'npm' ? 'npm run' : pm;
      const scriptsObj = isPlainObj(pkg?.scripts) ? pkg.scripts : {};
      const scripts = Object.keys(scriptsObj);
      const rawDesc = typeof pkg?.description === 'string' ? pkg.description : '';
      const cleanDesc = sanitizeInlineText(rawDesc, 100) || 'JavaScript/TypeScript project';
      stackDesc = `${cleanDesc} managed with \`${pm}\`.`;
      commandsBlock = [
        `- Install: \`${pm} install\``,
        ...(scripts.includes('dev')
          ? [`- Dev: \`${runCmd} dev\``]
          : scripts.includes('start')
            ? [`- Start: \`${runCmd} start\``]
            : []),
        scripts.includes('test') ? `- Test: \`${pm} test\`` : `- Check: \`node --check\``,
        ...(scripts.includes('typecheck') ? [`- Typecheck: \`${runCmd} typecheck\``] : []),
      ];
      const depsObj = isPlainObj(pkg?.dependencies) ? pkg.dependencies : {};
      const devDepsObj = isPlainObj(pkg?.devDependencies) ? pkg.devDependencies : {};
      const depNames = Object.keys({ ...depsObj, ...devDepsObj }).slice(0, 6);
      if (depNames.length) depsLine = `- Key packages: ${depNames.map((d) => `\`${sanitizeInlineText(d, 40)}\``).join(', ')}.`;
    } catch {
      // Keep clean default fallback on malformed package.json
    }
  } else if (existsSync(pyprojPath)) {
    stackDesc = 'Python 3.13 project managed with `uv` and linted with `ruff`.';
    commandsBlock = [
      '- Sync env: `uv sync`',
      '- Test: `uv run pytest -q`',
      '- Lint & Syntax: `ruff check --select E9,F63,F7,F82 .`',
    ];
    depsLine = '- Managed in `pyproject.toml` (`uv.lock`); prefer `httpx`, `pydantic`, and Python 3.13 stdlib.';
    snippetLang = 'python';
    snippetCode = 'async def fetch_json(client: httpx.AsyncClient, url: str) -> dict[str, Any]: ...';
  } else if (existsSync(cargoPath)) {
    stackDesc = 'Rust workspace managed with `cargo`.';
    commandsBlock = ['- Check: `cargo check`', '- Test: `cargo test`', '- Lint: `cargo clippy -- -D warnings`'];
    depsLine = '- Crates pinned in `Cargo.toml` / `Cargo.lock`.';
    snippetLang = 'rust';
    snippetCode = 'pub fn process(input: &[u8]) -> Result<Output, AppError> { /* zero unwrap in prod */ }';
  }

  let envVars = ['`<API_KEY>`', '`${RPC_URL}`'];
  const envExamplePath = join(targetRoot, '.env.example');
  try {
    if (existsSync(envExamplePath) && statSync(envExamplePath).isFile()) {
      const parsedKeys = readFileSync(envExamplePath, 'utf8')
        .split(/\r?\n/)
        .map((l) => l.trim().replace(/^export\s+/, ''))
        .filter((l) => l && !l.startsWith('#') && l.includes('='))
        .map((l) => l.split('=')[0].trim())
        .filter((k) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k))
        .slice(0, 6);
      if (parsedKeys.length) {
        envVars = parsedKeys.map((k) => `\`${k}=<YOUR_${k}>\``);
      }
    }
  } catch {
    // Keep sanitized placeholder defaults
  }

  const docLines = [
    `# ${projName} — Agent Operating Guide`,
    '',
    '## Overview',
    `${projName}: ${stackDesc}`,
    '',
    '## Commands',
    ...commandsBlock,
    '',
    '## Conventions',
    '- Write 100% English code, comments, identifiers, docs, and commit messages; use `BigInt`/Decimal for financial/token math.',
    `\`\`\`${snippetLang}`,
    snippetCode,
    '```',
    '',
    '## Boundaries',
    '- **NEVER** commit `.env` secrets, private keys, mnemonics, or raw bearer tokens; stage exact files (`git add <file>`), never `git add .`.',
    '- **NEVER** leave temporary scripts, `.log`, or dump files in project root; **ALWAYS** run syntax/test checks before finishing.',
    '',
    '## Dependencies',
    depsLine,
    '',
    '## Config',
    `- Sanitized env placeholders in \`.env\` (untracked): ${envVars.join(', ')}.`,
    '',
    '## Error Handling',
    '- Fail fast with structured context (`operation`, `status`, `retryable`), explicit timeouts, and bounded exponential backoff.',
    '',
    '## Troubleshooting',
    '- Windows `.cmd` `EINVAL` in Node `execFileSync`: invoke via `cmd.exe /d /s /c`.',
    '- Missing CLI in fresh shell: refresh Registry `PATH` + `%USERPROFILE%\\.local\\bin`.',
    '- Python pipe `UnicodeEncodeError`: set `PYTHONUTF8=1` and `PYTHONIOENCODING=utf-8`.',
    '',
  ];

  const finalContent = docLines.join('\n');
  writeFileSync(destPath, finalContent, 'utf8');
  const lineCount = finalContent.trimEnd().split(/\r?\n/).length;
  const byteCount = Buffer.byteLength(finalContent, 'utf8');

  const structuredContent = {
    tool: 'scaffold_project_doc',
    generatedAt: new Date().toISOString(),
    targetDir: targetRoot,
    destPath,
    projectName: projName,
    action: 'written',
    lines: lineCount,
    bytes: byteCount,
    under60Lines: lineCount < 60,
  };

  return {
    content: [
      {
        type: 'text',
        text: `Generated ${destPath} (${lineCount} lines, ${byteCount} bytes; <60-line SOUL.md contract: ${lineCount < 60 ? 'PASS' : 'WARN'}).`,
      },
    ],
    structuredContent,
    _meta: { ui: { resourceUri: DASHBOARD_URI } },
  };
}

function unquoteGitPath(raw) {
  let p = raw.trim();
  if (p.includes(' -> ')) {
    p = p.split(' -> ').pop().trim();
  }
  if (p.startsWith('"') && p.endsWith('"')) {
    p = p.slice(1, -1).replace(/\\(["\\])/g, '$1');
  }
  return p;
}

function walkCheckableFiles(rootDir, maxFiles = 60) {
  const skipDirs = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', 'dist', 'build']);
  const exts = new Set(['.js', '.mjs', '.cjs', '.py', '.json']);
  const collected = [];

  function visit(dir, depth) {
    if (depth > 3 || collected.length >= maxFiles) return;
    let items;
    try {
      items = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      if (collected.length >= maxFiles) break;
      if (item.isDirectory()) {
        if (!skipDirs.has(item.name)) visit(join(dir, item.name), depth + 1);
      } else if (item.isFile() && exts.has(extname(item.name).toLowerCase())) {
        collected.push(relative(rootDir, join(dir, item.name)));
      }
    }
  }

  visit(rootDir, 0);
  return collected;
}

async function resolveRuffPath() {
  const procDirs = dedupeDirs(splitPathDirs(process.env.PATH));
  const regDirs = await getRegistryPathDirs();
  const localDirs = getLocalBinDirs();
  return findBinaryInDirs('ruff', dedupeDirs([...procDirs, ...regDirs, ...localDirs]));
}

async function handleVerifyWorkspaceHealth(args = {}) {
  const check = assertSafeTargetDir(args.targetDir);
  if (!check.ok) {
    return {
      isError: true,
      content: [{ type: 'text', text: check.error }],
      structuredContent: { tool: 'verify_workspace_health', error: check.error, rejected: true },
      _meta: { ui: { resourceUri: DASHBOARD_URI } },
    };
  }

  const targetRoot = check.resolved;
  if (!existsSync(targetRoot) || !statSync(targetRoot).isDirectory()) {
    const errMsg = `Target directory does not exist or is not a directory: ${targetRoot}`;
    return {
      isError: true,
      content: [{ type: 'text', text: errMsg }],
      structuredContent: { tool: 'verify_workspace_health', error: errMsg },
      _meta: { ui: { resourceUri: DASHBOARD_URI } },
    };
  }

  const gitCheck = await runExecFile('git', ['-C', targetRoot, 'rev-parse', '--is-inside-work-tree'], {
    timeout: 4000,
  });
  const isGitRepo = gitCheck.ok && gitCheck.stdout.trim() === 'true';

  let candidateFiles = [];
  let scanMode = 'git-changed';

  if (isGitRepo) {
    const topRes = await runExecFile('git', ['-C', targetRoot, 'rev-parse', '--show-toplevel'], { timeout: 3000 });
    const repoRoot = topRes.ok && topRes.stdout.trim() ? resolve(topRes.stdout.trim()) : targetRoot;
    const normTargetPrefix = targetRoot.replace(/\\/g, '/').toLowerCase();
    const statusRes = await runExecFile(
      'git',
      ['-C', repoRoot, '-c', 'core.quotePath=false', 'status', '--porcelain', '-uall'],
      { timeout: 6000 }
    );
    if (statusRes.ok) {
      const seen = new Set();
      for (const line of statusRes.stdout.split(/\r?\n/)) {
        if (candidateFiles.length >= 60) break;
        if (!line || line.length < 4) continue;
        const xy = line.slice(0, 2);
        if (xy.includes('D')) continue;
        const repoRel = unquoteGitPath(line.slice(3));
        if (!repoRel) continue;
        const full = resolve(repoRoot, repoRel);
        if (!full.replace(/\\/g, '/').toLowerCase().startsWith(normTargetPrefix)) continue;
        const relPath = relative(targetRoot, full);
        if (relPath && !seen.has(relPath)) {
          seen.add(relPath);
          candidateFiles.push(relPath);
        }
      }
    }
  } else {
    scanMode = 'workspace-walk';
    candidateFiles = walkCheckableFiles(targetRoot, 60);
  }

  const ruffPath = await resolveRuffPath();
  const pyBin = process.platform === 'win32' ? 'python' : 'python3';
  const checks = [];

  for (const relPath of candidateFiles) {
    const absPath = resolve(targetRoot, relPath);
    if (!existsSync(absPath) || !statSync(absPath).isFile()) continue;
    const ext = extname(absPath).toLowerCase();

    if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
      const res = await runExecFile(process.execPath, ['--check', absPath], { timeout: 5000 });
      checks.push({
        file: relPath,
        checker: 'node --check',
        passed: res.ok,
        details: res.ok ? 'OK' : (res.stderr || res.stdout || res.errorMessage).trim().slice(0, 400),
      });
    } else if (ext === '.py') {
      const astCode = 'import pathlib, sys; compile(pathlib.Path(sys.argv[1]).read_bytes(), sys.argv[1], "exec")';
      const pyRes = await runExecFile(pyBin, ['-B', '-c', astCode, absPath], { timeout: 5000 });
      checks.push({
        file: relPath,
        checker: 'python AST compile (zero-bytecode)',
        passed: pyRes.ok,
        details: pyRes.ok ? 'OK' : (pyRes.stderr || pyRes.stdout || pyRes.errorMessage).trim().slice(0, 400),
      });

      if (ruffPath) {
        const ruffRes = await runExecFile(
          ruffPath,
          ['check', '--no-cache', '--select', 'E9,F63,F7,F82', '--', absPath],
          { timeout: 5000 }
        );
        checks.push({
          file: relPath,
          checker: 'ruff check --no-cache --select E9,F63,F7,F82',
          passed: ruffRes.ok,
          details: ruffRes.ok
            ? 'OK'
            : `${ruffRes.stdout}\n${ruffRes.stderr}`.trim().slice(0, 400),
        });
      }
    } else if (ext === '.json') {
      try {
        JSON.parse(readFileSync(absPath, 'utf8').replace(/^\uFEFF/, ''));
        checks.push({ file: relPath, checker: 'JSON.parse', passed: true, details: 'OK' });
      } catch (err) {
        checks.push({ file: relPath, checker: 'JSON.parse', passed: false, details: err.message });
      }
    }
  }

  const passedCount = checks.filter((c) => c.passed).length;
  const failedCount = checks.filter((c) => !c.passed).length;
  const overallPass = failedCount === 0;

  const structuredContent = {
    tool: 'verify_workspace_health',
    generatedAt: new Date().toISOString(),
    targetDir: targetRoot,
    isGitRepo,
    scanMode,
    candidateFilesCount: candidateFiles.length,
    ruffAvailable: Boolean(ruffPath),
    ruffPath,
    overallPass,
    summary: {
      totalChecks: checks.length,
      passed: passedCount,
      failed: failedCount,
    },
    checks,
  };

  const lines = [
    `Workspace Health (${targetRoot}) [${scanMode}] -> ${overallPass ? 'PASS' : 'FAIL'}`,
    `- Files inspected: ${candidateFiles.length} | Checks: ${passedCount} passed, ${failedCount} failed`,
    `- Ruff check: ${ruffPath ? `enabled (${ruffPath})` : 'skipped (ruff not found)'}`,
    ...checks
      .filter((c) => !c.passed)
      .map((c) => `- FAIL [${c.checker}] ${c.file}: ${c.details}`),
  ];

  return {
    content: [{ type: 'text', text: lines.join('\n') }],
    structuredContent,
    _meta: { ui: { resourceUri: DASHBOARD_URI } },
  };
}

function buildDashboardHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>PowerPack Ops Telemetry v4.2</title>
  <style>
    :root {
      --bg: var(--color-background-primary, #0b1120);
      --surface: var(--color-background-secondary, #111827);
      --surface-alt: var(--color-background-tertiary, #1e293b);
      --fg: var(--color-text-primary, #e2e8f0);
      --muted: var(--color-text-secondary, #94a3b8);
      --border: var(--color-border-primary, rgba(148, 163, 184, 0.22));
      --accent: var(--color-text-info, #38bdf8);
      --ok: var(--color-text-success, #22c55e);
      --warn: var(--color-text-warning, #f59e0b);
      --danger: var(--color-text-danger, #ef4444);
      --font: var(--font-sans, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 12px;
      background: var(--bg);
      color: var(--fg);
      font-family: var(--font);
      font-size: 13px;
      line-height: 1.45;
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 10px;
      flex-wrap: wrap;
    }
    .brand { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 14px; }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      border: 1px solid var(--border);
      background: var(--surface-alt);
      color: var(--accent);
    }
    .actions { display: flex; gap: 6px; flex-wrap: wrap; }
    button {
      background: var(--surface);
      color: var(--fg);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 4px 10px;
      font-size: 12px;
      cursor: pointer;
    }
    button:hover:not(:disabled) { border-color: var(--accent); }
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 10px;
      margin-bottom: 10px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 11px;
      margin-bottom: 10px;
    }
    .grid .card { margin-bottom: 0; }
    .card h3 {
      margin: 0 0 7px 0;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--muted);
    }
    .meter {
      height: 7px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.2);
      overflow: hidden;
      margin: 6px 0;
    }
    .meter-fill { height: 100%; background: var(--ok); transition: width 0.2s ease; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 8px;
      border-radius: 6px;
      font-size: 11.5px;
      border: 1px solid var(--border);
      background: rgba(148, 163, 184, 0.06);
    }
    .dot { width: 7px; height: 7px; border-radius: 50%; display: inline-block; }
    .dot.ok { background: var(--ok); }
    .dot.warn { background: var(--warn); }
    .dot.danger { background: var(--danger); }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { text-align: left; padding: 5px 4px; border-bottom: 1px solid var(--border); vertical-align: top; }
    th { color: var(--muted); font-weight: 600; }
    code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11.5px; }
    .muted { color: var(--muted); font-size: 11.5px; }
    .list { margin: 0; padding-left: 16px; }
    .list li { margin-bottom: 5px; }
  </style>
</head>
<body>
  <div class="topbar">
    <div class="brand">
      <span>PowerPack Ops Telemetry</span>
      <span class="pill" id="toolBadge">v4.2 MCP App</span>
    </div>
    <div class="actions">
      <button id="btnArsenal" type="button" disabled>Check Arsenal</button>
      <button id="btnLearn" type="button" disabled>Mine Learnings</button>
    </div>
  </div>
  <div id="statusBar" class="muted" style="margin-bottom: 8px;">Waiting for MCP tool payload via SEP-1865 host...</div>
  <div id="root"></div>

  <script>
    (function () {
      const rootEl = document.getElementById('root');
      const statusEl = document.getElementById('statusBar');
      const badgeEl = document.getElementById('toolBadge');
      const btnArsenal = document.getElementById('btnArsenal');
      const btnLearn = document.getElementById('btnLearn');
      let nextRpcId = 10;
      let hostCaps = {};
      const pending = new Map();

      function esc(val) {
        return String(val ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function applyHostContext(ctx) {
        if (!ctx) return;
        if (typeof ctx.theme === 'string') {
          document.documentElement.dataset.theme = ctx.theme.slice(0, 32);
        }
        const vars = ctx.styles && ctx.styles.variables;
        if (vars && typeof vars === 'object') {
          for (const [k, v] of Object.entries(vars)) {
            if (
              /^--[a-zA-Z0-9-]+$/.test(k) &&
              typeof v === 'string' &&
              v.length <= 120 &&
              !/url\s*\(|[;{}<>\\]/i.test(v)
            ) {
              document.documentElement.style.setProperty(k, v);
            }
          }
        }
      }

      function reportSize() {
        if (window.parent === window) return;
        const height = Math.min(800, Math.max(180, document.documentElement.scrollHeight));
        const width = document.documentElement.scrollWidth;
        window.parent.postMessage(
          { jsonrpc: '2.0', method: 'ui/notifications/size-changed', params: { width, height } },
          '*'
        );
      }

      function renderArsenal(d) {
        const b = d.ruleBudget || {};
        const sdk = d.pythonSdk || {};
        const mcp = d.mcpServers || {};
        const hooks = (d.hooks && d.hooks.entries) || [];
        const tools = d.cliTools || [];
        const agents = d.agents || [];
        const skills = d.skills || [];
        const ecoCount = mcp.ecosystemCount !== undefined ? mcp.ecosystemCount : (mcp.count || 0);
        const ecoNames = Array.isArray(mcp.ecosystemNames) && mcp.ecosystemNames.length ? mcp.ecosystemNames : (mcp.names || []);
        const pct = Math.min(100, Number(b.percentOfHardCap || 0));
        const barColor = b.status === 'over_cap' ? 'var(--danger)' : b.status === 'warning' ? 'var(--warn)' : 'var(--ok)';

        rootEl.innerHTML =
          '<div class="grid">' +
            '<div class="card">' +
              '<h3>Rules Budget (SOUL.md + AGENTS.md)</h3>' +
              '<div><strong>' + esc((b.bytes || 0).toLocaleString()) + '</strong> / ' + esc((b.hardCapBytes || 24000).toLocaleString()) + ' B (' + esc(b.percentOfHardCap || 0) + '%)</div>' +
              '<div class="meter"><div class="meter-fill" style="width:' + pct + '%;background:' + barColor + '"></div></div>' +
              '<div class="muted">Status: ' + esc(b.status || 'unknown') + ' • ' + esc(b.lines || 0) + ' lines</div>' +
            '</div>' +
            '<div class="card">' +
              '<h3>Python SDK &amp; Ecosystem MCP</h3>' +
              '<div class="chips" style="margin-bottom:6px">' +
                '<span class="chip"><span class="dot ' + (sdk.installed ? 'ok' : 'warn') + '"></span><code>google.antigravity</code> ' + esc(sdk.installed ? (sdk.sdkVersion || 'installed') : 'missing') + '</span>' +
                '<span class="chip"><span class="dot ' + ((mcp.count || 0) > 0 ? 'ok' : 'warn') + '"></span>Core MCP: ' + esc(mcp.count || 0) + ' • Ecosystem: ' + esc(ecoCount) + '</span>' +
              '</div>' +
              '<div class="muted">' + esc(ecoNames.join(', ') || 'No MCP servers configured') + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="card">' +
            '<h3>CLI Arsenal (' + esc(d.cliSummary ? d.cliSummary.installed + '/' + d.cliSummary.total : tools.length) + ')</h3>' +
            '<div class="chips">' +
              tools.map(function (t) {
                const cls = t.activeInProcess ? 'ok' : (t.installed ? 'warn' : 'danger');
                const note = t.activeInProcess ? '' : (t.inLocalBin ? ' (.local/bin)' : (t.installed ? ' (PATH refresh)' : ' (missing)'));
                return '<span class="chip" title="' + esc(t.path || '') + '"><span class="dot ' + cls + '"></span><code>' + esc(t.name) + '</code>' + esc(note) + '</span>';
              }).join('') +
            '</div>' +
          '</div>' +
          '<div class="card">' +
            '<h3>Lifecycle Hooks (' + esc(hooks.length) + ')</h3>' +
            '<div class="chips">' +
              (hooks.length ? hooks.map(function (h) {
                return '<span class="chip"><span class="dot ' + (h.enabled ? 'ok' : 'warn') + '"></span><code>' + esc(h.name) + '</code> (' + esc((h.events || []).join(', ')) + ')</span>';
              }).join('') : '<span class="muted">No hooks found</span>') +
            '</div>' +
          '</div>' +
          ((agents.length || skills.length) ? (
            '<div class="card">' +
              '<h3>Active Subagents (' + esc(agents.length) + ') &amp; Progressive Skills (' + esc(skills.length) + ')</h3>' +
              '<div class="chips">' +
                agents.map(function (a) { return '<span class="chip">Agent: <code>' + esc(a) + '</code></span>'; }).join('') +
                skills.map(function (s) { return '<span class="chip">Skill: <code>' + esc(s) + '</code></span>'; }).join('') +
              '</div>' +
            '</div>'
          ) : '');
      }

      function renderLearnings(d) {
        const sigs = (d.top_signatures || []).slice(0, 10);
        const corrs = (d.user_corrections || []).slice(0, 8);
        const guards = d.candidateGuardrails || [];
        rootEl.innerHTML =
          '<div class="card">' +
            '<h3>Transcript Mining Summary</h3>' +
            '<div class="chips">' +
              '<span class="chip">Scanned: <strong>' + esc(d.transcripts_scanned || 0) + '</strong></span>' +
              '<span class="chip">Failures: <strong>' + esc(d.tool_failures_count || 0) + '</strong></span>' +
              '<span class="chip">Corrections: <strong>' + esc(d.user_corrections_count || 0) + '</strong></span>' +
            '</div>' +
          '</div>' +
          '<div class="card">' +
            '<h3>Top Root-Cause Error Signatures</h3>' +
            '<table><thead><tr><th>Tool</th><th>Signature</th><th>Hits</th></tr></thead><tbody>' +
              (sigs.length ? sigs.map(function (r) {
                return '<tr><td><code>' + esc(r.tool) + '</code></td><td><code>' + esc(r.signature) + '</code></td><td>' + esc(r.count) + '</td></tr>';
              }).join('') : '<tr><td colspan="3" class="muted">No repeated failures detected.</td></tr>') +
            '</tbody></table>' +
          '</div>' +
          '<div class="card">' +
            '<h3>Recent User Corrections</h3>' +
            (corrs.length ? '<ul class="list">' + corrs.map(function (c) {
              return '<li><code>' + esc(String(c.conversation_id || '').slice(0, 8)) + '#' + esc(c.step_index) + '</code>: ' + esc(c.user_text) + '</li>';
            }).join('') + '</ul>' : '<div class="muted">No user corrections detected.</div>') +
          '</div>' +
          '<div class="card">' +
            '<h3>Candidate Guardrails</h3>' +
            (guards.length ? '<ul class="list">' + guards.map(function (g) {
              return '<li>' + esc(g.guardrail) + '</li>';
            }).join('') + '</ul>' : '<div class="muted">None</div>') +
          '</div>';
      }

      function renderScaffold(d) {
        const written = d.written || [];
        const skipped = d.skipped || [];
        rootEl.innerHTML =
          '<div class="card">' +
            '<h3>Workspace Rules Scaffold</h3>' +
            '<div>Target: <code>' + esc(d.destRulesDir || d.targetDir) + '</code></div>' +
            '<div class="muted">Source: ' + esc(d.sourceMode) + ' • Overwrite: ' + esc(d.overwrite) + '</div>' +
          '</div>' +
          '<div class="card">' +
            '<h3>Files (' + esc(written.length) + ' written, ' + esc(skipped.length) + ' skipped)</h3>' +
            '<ul class="list">' +
              written.map(function (w) { return '<li><span class="dot ok"></span> <code>' + esc(w.file) + '</code> (' + esc(w.bytes) + ' B)</li>'; }).join('') +
              skipped.map(function (s) { return '<li><span class="dot warn"></span> <code>' + esc(s.file) + '</code> (skipped: ' + esc(s.reason) + ')</li>'; }).join('') +
            '</ul>' +
          '</div>';
      }

      function renderHealth(d) {
        const sum = d.summary || {};
        const checks = d.checks || [];
        rootEl.innerHTML =
          '<div class="card">' +
            '<h3>Workspace Verification: ' + (d.overallPass ? '<span style="color:var(--ok)">PASS</span>' : '<span style="color:var(--danger)">FAIL</span>') + '</h3>' +
            '<div class="muted">' + esc(d.targetDir) + ' (' + esc(d.scanMode) + ') • ' + esc(sum.passed || 0) + ' passed, ' + esc(sum.failed || 0) + ' failed</div>' +
          '</div>' +
          '<div class="card">' +
            '<h3>Check Results</h3>' +
            '<table><thead><tr><th>File</th><th>Checker</th><th>Status</th></tr></thead><tbody>' +
              (checks.length ? checks.map(function (c) {
                return '<tr><td><code>' + esc(c.file) + '</code></td><td><code>' + esc(c.checker) + '</code></td><td><span class="dot ' + (c.passed ? 'ok' : 'danger') + '"></span> ' + esc(c.passed ? 'PASS' : c.details) + '</td></tr>';
              }).join('') : '<tr><td colspan="3" class="muted">No modified JS/Python/JSON files found.</td></tr>') +
            '</tbody></table>' +
          '</div>';
      }

      function renderPayload(sc, fallbackText) {
        if (!sc || typeof sc !== 'object') {
          rootEl.innerHTML = '<div class="card"><pre style="margin:0;white-space:pre-wrap">' + esc(fallbackText || 'No structured payload.') + '</pre></div>';
          reportSize();
          return;
        }
        badgeEl.textContent = sc.tool || 'v4.2 MCP App';
        statusEl.textContent = 'Updated: ' + (sc.generatedAt || new Date().toISOString());
        if (sc.error) {
          rootEl.innerHTML = '<div class="card"><strong style="color:var(--danger)">Error:</strong> ' + esc(sc.error) + '</div>';
        } else if (sc.tool === 'check_system_arsenal') {
          renderArsenal(sc);
        } else if (sc.tool === 'mine_session_learnings') {
          renderLearnings(sc);
        } else if (sc.tool === 'scaffold_workspace_agents') {
          renderScaffold(sc);
        } else if (sc.tool === 'scaffold_project_doc') {
          rootEl.innerHTML =
            '<div class="card">' +
              '<h3>Project AGENTS.md Scaffold (' + esc(sc.action) + ')</h3>' +
              '<div>Path: <code>' + esc(sc.destPath) + '</code></div>' +
              '<div class="muted">' + esc(sc.lines) + ' lines • ' + esc(sc.bytes) + ' bytes (&lt;60-line contract: ' + (sc.lines < 60 ? 'PASS' : 'WARN') + ')</div>' +
            '</div>';
        } else if (sc.tool === 'verify_workspace_health') {
          renderHealth(sc);
        } else {
          rootEl.innerHTML = '<div class="card"><pre style="margin:0;white-space:pre-wrap">' + esc(JSON.stringify(sc, null, 2)) + '</pre></div>';
        }
        reportSize();
      }

      function callServerTool(name, args) {
        if (window.parent === window) return;
        const id = nextRpcId++;
        statusEl.textContent = 'Running ' + name + '...';
        return new Promise(function (resolveCall, rejectCall) {
          pending.set(id, { resolve: resolveCall, reject: rejectCall });
          window.parent.postMessage(
            { jsonrpc: '2.0', id: id, method: 'tools/call', params: { name: name, arguments: args || {} } },
            '*'
          );
        });
      }

      window.addEventListener('message', function (ev) {
        if (window.parent !== window && ev.source !== window.parent) return;
        const msg = ev.data;
        if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') return;

        if (msg.id !== undefined && pending.has(msg.id)) {
          const waiter = pending.get(msg.id);
          pending.delete(msg.id);
          if (msg.error) waiter.reject(msg.error);
          else waiter.resolve(msg.result);
          return;
        }

        if (msg.method === 'ping' && msg.id !== undefined) {
          window.parent.postMessage({ jsonrpc: '2.0', id: msg.id, result: {} }, '*');
          return;
        }

        if (msg.method === 'ui/notifications/tool-input') {
          const name = (msg.params && msg.params.name) || 'tool';
          statusEl.textContent = 'Executing ' + name + '...';
          return;
        }

        if (msg.method === 'ui/notifications/tool-result') {
          const params = msg.params || {};
          const textBlock = Array.isArray(params.content) && params.content[0] ? params.content[0].text : '';
          renderPayload(params.structuredContent, textBlock);
          return;
        }

        if (msg.method === 'ui/notifications/tool-cancelled') {
          statusEl.textContent = 'Tool execution cancelled.';
          return;
        }

        if (msg.method === 'ui/notifications/host-context-changed') {
          applyHostContext(msg.params);
        }
      });

      btnArsenal.addEventListener('click', function () {
        callServerTool('check_system_arsenal', {}).then(function (res) {
          if (res) renderPayload(res.structuredContent);
        });
      });

      btnLearn.addEventListener('click', function () {
        callServerTool('mine_session_learnings', { days: 14, limit: 25 }).then(function (res) {
          if (res) renderPayload(res.structuredContent);
        });
      });

      if (window.parent !== window) {
        const initId = 1;
        pending.set(initId, {
          resolve: function (res) {
            hostCaps = (res && res.hostCapabilities) || {};
            applyHostContext(res && res.hostContext);
            const canCallTools = Boolean(hostCaps.serverTools);
            btnArsenal.disabled = !canCallTools;
            btnLearn.disabled = !canCallTools;
            window.parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} }, '*');
            reportSize();
          },
          reject: function () {},
        });
        window.parent.postMessage(
          {
            jsonrpc: '2.0',
            id: initId,
            method: 'ui/initialize',
            params: {
              appInfo: { name: 'powerpack-ops-dashboard', version: '4.2.0' },
              appCapabilities: {},
              protocolVersion: '2026-01-26',
            },
          },
          '*'
        );
      } else {
        statusEl.textContent = 'Standalone preview mode (no SEP-1865 host attached).';
      }

      if (typeof ResizeObserver === 'function') {
        new ResizeObserver(reportSize).observe(document.body);
      }
    })();
  </script>
</body>
</html>`;
}

const TOOLS = [
  {
    name: 'check_system_arsenal',
    title: 'Check System Arsenal',
    description:
      'Inspects fast CLI binaries (serena, rg, fd, ast-grep, jq, uv, ruff, pwsh, bun, node, python, git), Python SDK (google.antigravity), 4-layer lifecycle hooks, core & ecosystem MCP servers, subagents/skills, and SOUL.md + AGENTS.md byte budget.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    _meta: { ui: { resourceUri: DASHBOARD_URI } },
  },
  {
    name: 'mine_session_learnings',
    title: 'Mine Session Learnings',
    description:
      'Runs transcript-self-learner.py on recent Antigravity session logs to return repeated tool failure signatures, recent user corrections, and candidate guardrails.',
    inputSchema: {
      type: 'object',
      properties: {
        days: {
          type: 'integer',
          minimum: 0,
          maximum: 365,
          description: 'Number of days to inspect (0 = all, default 14).',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 200,
          description: 'Maximum transcript files to scan (default 25).',
        },
      },
      additionalProperties: false,
    },
    _meta: { ui: { resourceUri: DASHBOARD_URI } },
  },
  {
    name: 'scaffold_workspace_agents',
    title: 'Scaffold Workspace .agents/rules',
    description:
      'Safely copies .agents/rules/* from the bundled starter-rules directory (or generates clean fallback rules) into <targetDir>/.agents/rules/. Rejects protected/off-limits paths.',
    inputSchema: {
      type: 'object',
      properties: {
        targetDir: {
          type: 'string',
          description: 'Target workspace directory path.',
        },
        overwrite: {
          type: 'boolean',
          description: 'Overwrite existing rule files if true (default false).',
        },
      },
      required: ['targetDir'],
      additionalProperties: false,
    },
    _meta: { ui: { resourceUri: DASHBOARD_URI } },
  },
  {
    name: 'scaffold_project_doc',
    title: 'Scaffold <60-Line Project AGENTS.md',
    description:
      'Auto-detects project stack (Foundry/Solidity, Node/Bun/TS, Python/uv, Rust/Cargo) and generates a concise (<60 lines) 100%-English root AGENTS.md per SOUL.md Section 6. Rejects protected/off-limits paths.',
    inputSchema: {
      type: 'object',
      properties: {
        targetDir: {
          type: 'string',
          description: 'Target project root directory path.',
        },
        projectName: {
          type: 'string',
          description: 'Optional display name for the project (defaults to folder basename).',
        },
        overwrite: {
          type: 'boolean',
          description: 'Overwrite existing AGENTS.md if true (default false).',
        },
      },
      required: ['targetDir'],
      additionalProperties: false,
    },
    _meta: { ui: { resourceUri: DASHBOARD_URI } },
  },
  {
    name: 'verify_workspace_health',
    title: 'Verify Workspace Health',
    description:
      'Checks git-changed files (or shallow workspace walk if non-git) in targetDir using node --check, zero-bytecode Python AST compile, ruff check --no-cache --select E9,F63,F7,F82, and JSON.parse.',
    inputSchema: {
      type: 'object',
      properties: {
        targetDir: {
          type: 'string',
          description: 'Target workspace directory path.',
        },
      },
      required: ['targetDir'],
      additionalProperties: false,
    },
    _meta: { ui: { resourceUri: DASHBOARD_URI } },
  },
];

async function handleRequest(msg) {
  if (!msg || typeof msg !== 'object') {
    sendError(null, -32600, 'Invalid Request');
    return;
  }

  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined;
  const method = msg.method;

  // Notifications (including notifications/initialized or any message without id) emit no response.
  if (!hasId || method === 'notifications/initialized' || String(method || '').startsWith('notifications/')) {
    return;
  }

  const id = msg.id;
  const params = msg.params || {};

  switch (method) {
    case 'initialize': {
      sendResult(id, {
        protocolVersion: params?.protocolVersion || DEFAULT_PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false },
        },
        serverInfo: SERVER_INFO,
      });
      return;
    }

    case 'ping': {
      sendResult(id, {});
      return;
    }

    case 'resources/list': {
      sendResult(id, {
        resources: [
          {
            uri: DASHBOARD_URI,
            name: 'PowerPack Ops Telemetry UI',
            mimeType: DASHBOARD_MIME,
            description: 'Interactive telemetry view for PowerPack v4.2',
          },
        ],
      });
      return;
    }

    case 'resources/read': {
      if (params?.uri !== DASHBOARD_URI) {
        sendError(id, -32002, `Resource not found: ${params?.uri || ''}`);
        return;
      }
      sendResult(id, {
        contents: [
          {
            uri: DASHBOARD_URI,
            mimeType: DASHBOARD_MIME,
            text: buildDashboardHtml(),
            _meta: { ui: { prefersBorder: false } },
          },
        ],
      });
      return;
    }

    case 'tools/list': {
      sendResult(id, { tools: TOOLS });
      return;
    }

    case 'tools/call': {
      const toolName = params?.name;
      const toolArgs = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {};
      try {
        if (toolName === 'check_system_arsenal') {
          sendResult(id, await handleCheckSystemArsenal());
          return;
        }
        if (toolName === 'mine_session_learnings') {
          sendResult(id, await handleMineSessionLearnings(toolArgs));
          return;
        }
        if (toolName === 'scaffold_workspace_agents') {
          sendResult(id, handleScaffoldWorkspaceAgents(toolArgs));
          return;
        }
        if (toolName === 'scaffold_project_doc') {
          sendResult(id, handleScaffoldProjectDoc(toolArgs));
          return;
        }
        if (toolName === 'verify_workspace_health') {
          sendResult(id, await handleVerifyWorkspaceHealth(toolArgs));
          return;
        }
        sendError(id, -32602, `Unknown tool: ${toolName || ''}`);
      } catch (err) {
        sendResult(id, {
          isError: true,
          content: [{ type: 'text', text: `Tool execution failed: ${err.message}` }],
          structuredContent: { error: err.message },
        });
      }
      return;
    }

    default: {
      sendError(id, -32601, `Method not found: ${String(method || '')}`);
    }
  }
}

process.stdin.setEncoding('utf8');
process.stdout.on('error', (err) => {
  if (err && err.code === 'EPIPE') process.exit(0);
});

const rl = createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

let firstLine = true;
let queue = Promise.resolve();

rl.on('line', (rawLine) => {
  let line = rawLine;
  if (firstLine) {
    firstLine = false;
    line = line.replace(/^\uFEFF/, '');
  }
  const trimmed = line.trim();
  if (!trimmed) return;

  queue = queue
    .then(async () => {
      let msg;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        sendError(null, -32700, 'Parse error');
        return;
      }
      await handleRequest(msg);
    })
    .catch((err) => {
      process.stderr.write(`[powerpack-ops] unhandled error: ${err?.stack || err}\n`);
    });
});

rl.on('close', () => {
  queue.finally(() => {
    process.exit(0);
  });
});
