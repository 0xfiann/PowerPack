#!/usr/bin/env node
/**
 * Antigravity Stop Hook — Deterministic Verification & Secret Gate (PowerPack v4.2 Hardened)
 *
 * Prevents premature turn completion when modified workspace files fail:
 *   1. Node `--check` on `.mjs`/`.js`/`.cjs` (absolute paths — immune to CLI flag injection)
 *   2. Zero-bytecode Python AST compile + `ruff check --select E9,F63,F7,F82 --` on `.py`
 *   3. `JSON.parse` on `.json`
 *   4. Secret Leak Gate on modified/untracked files (`git status --porcelain -uall` + shallow walk fallback)
 *   5. Optional repo `typecheck` (`AGY_STOP_RUN_TYPECHECK=1` across bun/pnpm/yarn/npm) or `AGY_STOP_CMD`
 *
 * Loop prevention:
 *   Honors `payload.continuationActive === true` and non-normal `terminationReason`.
 */

import { execFileSync, execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, delimiter, extname, join, relative, resolve } from 'node:path';

const ALLOWED_NON_NORMAL_REASONS = new Set([
  'USER_CANCELED',
  'ERROR',
  'MAX_INVOCATIONS',
  'MAX_FORCED_INVOCATIONS',
  'MAX_TOKEN_BUDGET_EXCEEDED',
  'TERMINAL_STEP_TYPE',
  'TERMINAL_CUSTOM_HOOK',
  'INJECTED_RESPONSE',
]);

const TRACKED_ENV_TEMPLATES = /^\.env\.(?:example|sample|template|dist|defaults)$/i;

const SECRET_LEAK_PATTERNS = [
  { re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/, label: 'PEM private key header' },
  {
    re: /\b(?:private_?key|priv_?key|wallet_?key|signer_?key)['"`]?\s*[:=]\s*['"`]?(?:0x)?[a-fA-F0-9]{64}(?![a-fA-F0-9])['"`]?/i,
    label: 'raw 64-hex private key',
  },
  {
    re: /\b(?:ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50,}|sk-(?:proj-|ant-)[A-Za-z0-9_-]{20,})\b/,
    label: 'raw API/PAT secret token',
  },
];

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
  }
  return Buffer.concat(chunks).toString('utf8').trim();
}

function emit(decision, reason) {
  const res = { decision };
  if (reason) res.reason = reason;
  process.stdout.write(JSON.stringify(res) + '\n');
}

function quoteWinCmdArg(arg) {
  return `"${String(arg).replace(/"/g, '""')}"`;
}

function checkExec(cmd, args, cwd, timeoutMs = 8000, extraOpts = {}) {
  try {
    execFileSync(cmd, args, {
      cwd,
      encoding: 'utf8',
      timeout: timeoutMs,
      windowsHide: true,
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      ...extraOpts,
    });
    return null;
  } catch (err) {
    const stderr = err?.stderr ? String(err.stderr).trim() : '';
    const stdout = err?.stdout ? String(err.stdout).trim() : '';
    const msg = stderr || stdout || err?.message || 'Command failed';
    return msg.slice(0, 600);
  }
}

function checkPackageManagerExec(pmBin, pmArgs, cwd, timeoutMs = 15000) {
  if (process.platform === 'win32') {
    const cmdLine = [pmBin, ...pmArgs].map(quoteWinCmdArg).join(' ');
    return checkExec(
      process.env.ComSpec || 'cmd.exe',
      ['/d', '/s', '/c', `"${cmdLine}"`],
      cwd,
      timeoutMs,
      { windowsVerbatimArguments: true }
    );
  }
  return checkExec(pmBin, pmArgs, cwd, timeoutMs);
}

function shallowWalkRecentFiles(rootDir, maxFiles = 80) {
  const skipDirs = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', 'dist', 'build', 'target']);
  const nowMs = Date.now();
  const recentWindowMs = 20 * 60 * 1000;
  const out = [];

  function visit(dir, depth) {
    if (depth > 3 || out.length >= maxFiles) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (out.length >= maxFiles) break;
      const full = join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!skipDirs.has(ent.name)) visit(full, depth + 1);
      } else if (ent.isFile()) {
        try {
          const st = statSync(full);
          if (nowMs - st.mtimeMs <= recentWindowMs) {
            out.push(relative(rootDir, full));
          }
        } catch {
          // Ignore transient files
        }
      }
    }
  }

  visit(rootDir, 0);
  return out;
}

function getChangedFiles(targetDir) {
  let repoRoot = '';
  let raw = '';
  try {
    repoRoot = execFileSync('git', ['-C', targetDir, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      timeout: 3000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    raw = execFileSync('git', ['-C', repoRoot, '-c', 'core.quotePath=false', 'status', '--porcelain', '-uall'], {
      encoding: 'utf8',
      timeout: 3500,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    return shallowWalkRecentFiles(targetDir);
  }

  const normTargetPrefix = resolve(targetDir).replace(/\\/g, '/').toLowerCase();
  const files = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.length < 4) continue;
    const statusCode = line.slice(0, 2);
    if (statusCode.includes('D')) continue;
    let filePath = line.slice(3).trim();
    const renameIdx = filePath.indexOf(' -> ');
    if (renameIdx !== -1) filePath = filePath.slice(renameIdx + 4);
    if (filePath.startsWith('"') && filePath.endsWith('"')) {
      filePath = filePath.slice(1, -1).replace(/\\(["\\])/g, '$1');
    }
    const full = resolve(repoRoot, filePath);
    const normFull = full.replace(/\\/g, '/').toLowerCase();
    if (!normFull.startsWith(normTargetPrefix)) continue;
    try {
      if (filePath && existsSync(full) && statSync(full).isFile()) {
        files.push(relative(targetDir, full));
      }
    } catch {
      // Ignore unreadable paths
    }
  }
  return files;
}

function resolveRuffBin() {
  const binName = process.platform === 'win32' ? 'ruff.exe' : 'ruff';
  const pathDirs = (process.env.PATH || '').split(delimiter).filter(Boolean);
  for (const dir of pathDirs) {
    const candidate = join(dir, binName);
    if (existsSync(candidate)) return candidate;
  }
  const localFallback = join(homedir(), '.local', 'bin', binName);
  if (existsSync(localFallback)) return localFallback;
  return null;
}

async function main() {
  let payload = {};
  try {
    const raw = (await readStdin()).replace(/^\uFEFF/, '');
    if (raw) payload = JSON.parse(raw);
  } catch {
    emit('allow');
    return;
  }

  const reason = typeof payload.terminationReason === 'string' ? payload.terminationReason : 'NO_TOOL_CALL';
  if (ALLOWED_NON_NORMAL_REASONS.has(reason) || payload.continuationActive === true) {
    emit('allow');
    return;
  }

  const candidateDir =
    (typeof payload.cwd === 'string' && payload.cwd) ||
    (Array.isArray(payload.workspacePaths) && typeof payload.workspacePaths[0] === 'string' && payload.workspacePaths[0]) ||
    '';

  if (!candidateDir) {
    emit('allow');
    return;
  }

  const targetDir = resolve(candidateDir);
  if (!existsSync(targetDir)) {
    emit('allow');
    return;
  }

  const normDir = targetDir.replace(/\\/g, '/').toLowerCase();
  if (/(^|\/)\.private(\/|$)/.test(normDir)) {
    emit('allow');
    return;
  }

  const changedFiles = getChangedFiles(targetDir);
  if (changedFiles.length === 0 && !process.env.AGY_STOP_CMD) {
    emit('allow');
    return;
  }

  const failures = [];
  const MAX_FILES_PER_LANG = 20;

  // 1. Fast Node.js syntax check using resolved absolute paths (immune to leading-dash flag injection)
  const jsFiles = changedFiles.filter((f) => ['.mjs', '.js', '.cjs'].includes(extname(f).toLowerCase())).slice(0, MAX_FILES_PER_LANG);
  for (const rel of jsFiles) {
    const abs = resolve(targetDir, rel);
    const err = checkExec(process.execPath, ['--check', abs], targetDir, 4000);
    if (err) failures.push(`[node --check ${rel}]\n${err}`);
  }

  // 2. Zero-bytecode Python AST syntax check + Ruff undefined-name check using absolute paths + `--`
  const pyFiles = changedFiles.filter((f) => extname(f).toLowerCase() === '.py').slice(0, MAX_FILES_PER_LANG);
  if (pyFiles.length > 0) {
    const pyBin = process.platform === 'win32' ? 'python' : 'python3';
    const ruffBin = resolveRuffBin();
    const absPyFiles = pyFiles.map((rel) => resolve(targetDir, rel));
    const astCheckCode =
      'import pathlib, sys; [compile(pathlib.Path(p).read_bytes(), p, "exec") for p in sys.argv[1:]]';
    const astErr = checkExec(pyBin, ['-B', '-c', astCheckCode, ...absPyFiles], targetDir, 5000);
    if (astErr) {
      failures.push(`[python AST syntax check]\n${astErr}`);
    } else if (ruffBin) {
      const ruffErr = checkExec(
        ruffBin,
        ['check', '--no-cache', '--select', 'E9,F63,F7,F82', '--quiet', '--', ...absPyFiles],
        targetDir,
        5000
      );
      if (ruffErr) failures.push(`[ruff check]\n${ruffErr}`);
    }
  }

  // 3. Fast JSON validation on modified .json files
  const jsonFiles = changedFiles.filter((f) => extname(f).toLowerCase() === '.json').slice(0, MAX_FILES_PER_LANG);
  for (const rel of jsonFiles) {
    try {
      JSON.parse(readFileSync(resolve(targetDir, rel), 'utf8').replace(/^\uFEFF/, ''));
    } catch (err) {
      failures.push(`[JSON.parse ${rel}]\n${err.message}`);
    }
  }

  // 4. Secret Leak Gate across modified/untracked text & env-template files (filtered before slicing)
  const textExts = new Set([
    '.js',
    '.mjs',
    '.cjs',
    '.jsx',
    '.ts',
    '.tsx',
    '.mts',
    '.cts',
    '.py',
    '.json',
    '.md',
    '.yaml',
    '.yml',
    '.toml',
    '.sol',
    '.rs',
    '.ps1',
    '.sh',
    '.html',
  ]);
  const secretCandidates = changedFiles
    .filter((rel) => {
      const base = basename(rel).toLowerCase();
      const isUntrackedEnv = base === '.env' || (base.startsWith('.env.') && !TRACKED_ENV_TEMPLATES.test(base));
      if (isUntrackedEnv) return false;
      return TRACKED_ENV_TEMPLATES.test(base) || textExts.has(extname(rel).toLowerCase());
    })
    .slice(0, 200);
  for (const rel of secretCandidates) {
    try {
      const content = readFileSync(resolve(targetDir, rel), 'utf8');
      for (const pat of SECRET_LEAK_PATTERNS) {
        if (pat.re.test(content)) {
          failures.push(`[Secret Leak Gate: ${rel}]\nDetected ${pat.label}. Redact to placeholder (<YOUR_API_KEY>) or move to untracked .env before finishing.`);
          break;
        }
      }
    } catch {
      // Ignore unreadable or binary files
    }
  }

  // 5. Optional typecheck if package.json defines `typecheck` and opt-in env is enabled
  if (process.env.AGY_STOP_RUN_TYPECHECK === '1' && existsSync(join(targetDir, 'package.json'))) {
    try {
      const pkg = JSON.parse(readFileSync(join(targetDir, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
      if (pkg?.scripts?.typecheck) {
        const hasBunLock = existsSync(join(targetDir, 'bun.lock')) || existsSync(join(targetDir, 'bun.lockb'));
        const hasPnpmLock = existsSync(join(targetDir, 'pnpm-lock.yaml'));
        const hasYarnLock = existsSync(join(targetDir, 'yarn.lock'));
        const bunExe = join(homedir(), '.bun', 'bin', process.platform === 'win32' ? 'bun.exe' : 'bun');
        let err = null;
        if (hasBunLock && existsSync(bunExe)) {
          err = checkExec(bunExe, ['run', 'typecheck'], targetDir, 15000);
        } else if (hasBunLock) {
          err = checkPackageManagerExec('bun', ['run', 'typecheck'], targetDir, 15000);
        } else if (hasPnpmLock) {
          err = checkPackageManagerExec('pnpm', ['run', 'typecheck'], targetDir, 15000);
        } else if (hasYarnLock) {
          err = checkPackageManagerExec('yarn', ['run', 'typecheck'], targetDir, 15000);
        } else {
          err = checkPackageManagerExec('npm', ['run', '--silent', 'typecheck'], targetDir, 15000);
        }
        if (err) failures.push(`[typecheck]\n${err}`);
      }
    } catch {
      // Malformed package.json already caught by step 3 if modified.
    }
  }

  // 6. Optional custom verification command via AGY_STOP_CMD
  if (process.env.AGY_STOP_CMD) {
    try {
      execSync(process.env.AGY_STOP_CMD, {
        cwd: targetDir,
        encoding: 'utf8',
        timeout: 15000,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      const msg = (err?.stderr || err?.stdout || err?.message || 'AGY_STOP_CMD failed').toString().trim();
      failures.push(`[AGY_STOP_CMD: ${process.env.AGY_STOP_CMD}]\n${msg.slice(0, 600)}`);
    }
  }

  if (failures.length > 0) {
    emit(
      'continue',
      `Stop verification gate detected ${failures.length} issue(s) in workspace changes:\n\n${failures.join('\n\n')}\n\nFix these errors and verify before ending your turn.`
    );
    return;
  }

  emit('allow');
}

main().catch(() => {
  emit('allow');
});
