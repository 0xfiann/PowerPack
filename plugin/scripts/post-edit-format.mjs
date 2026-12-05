#!/usr/bin/env node
/**
 * Antigravity PostToolUse Hook — Deterministic Auto-Formatter (PowerPack v4.2)
 *
 * Fires after successful `write_file` or `edit_file` calls (resolving relative
 * `toolCall.args.Path` against `payload.cwd`) to format modified workspace files:
 *   - Python (`.py`): `ruff format --no-cache --quiet -- <absPath>` (<30ms, zero cache pollution)
 *   - JS/TS/Web/JSON (`.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.css`, `.json`, `.jsonc`):
 *     workspace-local `biome` or `prettier` in `<workspace>/node_modules/.bin/`
 *   - Markdown (`.md`): workspace-local `prettier` in `<workspace>/node_modules/.bin/`
 *
 * Uses `windowsVerbatimArguments: true` when invoking `.cmd` shims via `cmd.exe`
 * so workspaces with spaces in their directory path never fail quote parsing.
 *
 * Emits `{}` on stdout per the PostToolUse hook contract.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, extname, join, resolve } from 'node:path';

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
  }
  return Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '').trim();
}

function done() {
  process.stdout.write('{}\n');
}

function getBaseDir(payload) {
  if (typeof payload?.cwd === 'string' && payload.cwd.trim()) {
    return payload.cwd.trim();
  }
  if (
    Array.isArray(payload?.workspacePaths) &&
    typeof payload.workspacePaths[0] === 'string' &&
    payload.workspacePaths[0].trim()
  ) {
    return payload.workspacePaths[0].trim();
  }
  return process.cwd();
}

function quoteWinCmdArg(arg) {
  return `"${String(arg).replace(/"/g, '""')}"`;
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

function findLocalNodeFormatter(startDir, prettierOnly = false) {
  let cur = resolve(startDir);
  for (let depth = 0; depth < 6; depth++) {
    const binDir = join(cur, 'node_modules', '.bin');
    if (!prettierOnly) {
      const biomeBin = join(binDir, process.platform === 'win32' ? 'biome.cmd' : 'biome');
      if (existsSync(biomeBin)) {
        return { kind: 'biome', bin: biomeBin, cwd: cur };
      }
    }
    const prettierBin = join(binDir, process.platform === 'win32' ? 'prettier.cmd' : 'prettier');
    if (existsSync(prettierBin)) {
      return { kind: 'prettier', bin: prettierBin, cwd: cur };
    }
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

async function main() {
  let payload = {};
  try {
    const raw = await readStdin();
    if (raw) payload = JSON.parse(raw);
  } catch {
    done();
    return;
  }

  // Skip if the underlying write/edit tool failed
  if (payload.error) {
    done();
    return;
  }

  const rawPath = payload?.toolCall?.args?.Path ?? payload?.toolCall?.args?.TargetFile;
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    done();
    return;
  }

  const baseDir = getBaseDir(payload);
  const resolved = resolve(baseDir, rawPath.trim());
  if (!existsSync(resolved)) {
    done();
    return;
  }

  let absPath = resolved;
  try {
    absPath = realpathSync.native(resolved);
  } catch {
    // Keep resolved path
  }

  try {
    const st = statSync(absPath);
    if (!st.isFile() || st.size > 512 * 1024) {
      done();
      return;
    }
  } catch {
    done();
    return;
  }

  const norm = absPath.replace(/\\/g, '/').toLowerCase();
  const homeNorm = homedir().replace(/\\/g, '/').toLowerCase();

  // Never auto-format off-limits paths or global ~/.gemini/config customization files
  if (
    /(^|\/)workspaces?\/\.private(\/|$)/.test(norm) ||
    /(^|\/)\.private(\/|$)/.test(norm) ||
    norm.startsWith(`${homeNorm}/.gemini/config/`) ||
    norm.startsWith(`${homeNorm}/.gemini/antigravity/builtin/`) ||
    norm.includes('/node_modules/') ||
    norm.includes('/vendor/') ||
    norm.includes('/.git/')
  ) {
    done();
    return;
  }

  const ext = extname(absPath).toLowerCase();

  if (ext === '.py') {
    const ruffBin = resolveRuffBin();
    if (ruffBin) {
      try {
        execFileSync(ruffBin, ['format', '--no-cache', '--quiet', '--', absPath], {
          cwd: dirname(absPath),
          timeout: 4000,
          windowsHide: true,
          stdio: ['ignore', 'ignore', 'ignore'],
        });
      } catch {
        // Ignore transient formatting failures on mid-refactor syntax
      }
    }
    done();
    return;
  }

  const biomeOrPrettierExts = new Set([
    '.ts',
    '.tsx',
    '.mts',
    '.cts',
    '.js',
    '.jsx',
    '.mjs',
    '.cjs',
    '.css',
    '.json',
    '.jsonc',
  ]);
  const prettierOnlyExts = new Set(['.md']);

  if (biomeOrPrettierExts.has(ext) || prettierOnlyExts.has(ext)) {
    const formatter = findLocalNodeFormatter(dirname(absPath), prettierOnlyExts.has(ext));
    if (formatter) {
      try {
        const subArgs =
          formatter.kind === 'biome'
            ? ['format', '--write', '--', absPath]
            : ['--write', '--', absPath];
        if (process.platform === 'win32') {
          const cmdLine = `${quoteWinCmdArg(formatter.bin)} ${subArgs.map(quoteWinCmdArg).join(' ')}`;
          execFileSync(
            process.env.ComSpec || 'cmd.exe',
            ['/d', '/s', '/c', `"${cmdLine}"`],
            {
              cwd: formatter.cwd,
              timeout: 6000,
              windowsHide: true,
              windowsVerbatimArguments: true,
              stdio: ['ignore', 'ignore', 'ignore'],
            }
          );
        } else {
          execFileSync(formatter.bin, subArgs, {
            cwd: formatter.cwd,
            timeout: 6000,
            stdio: ['ignore', 'ignore', 'ignore'],
          });
        }
      } catch {
        // Ignore transient formatting errors
      }
    }
  }

  done();
}

main().catch(() => {
  done();
});
