#!/usr/bin/env node
/**
 * Antigravity SessionStart Hook — Workspace Git & Customization Context Loader
 *
 * Reads the SessionStart camelCase JSON payload from stdin, inspects the target
 * workspace (`payload.cwd` or `payload.workspacePaths[0]`) for git branch,
 * dirty status, recent commits, and local `.agents/` customizations, and emits
 * a valid `injectSteps` response on stdout.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
  }
  return Buffer.concat(chunks).toString('utf8').trim();
}

function runGit(args, cwd) {
  try {
    const out = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      timeout: 3500,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return out.trim();
  } catch {
    return null;
  }
}

function detectWorkspaceCustomizations(workspaceDir) {
  const found = [];
  for (const name of ['AGENTS.md', 'GEMINI.md']) {
    if (existsSync(join(workspaceDir, name))) {
      found.push(name);
    }
  }
  for (const dotDir of ['.agents', '.agent']) {
    const base = join(workspaceDir, dotDir);
    if (!existsSync(base)) continue;
    if (existsSync(join(base, 'hooks.json'))) found.push(`${dotDir}/hooks.json`);
    for (const sub of ['rules', 'skills', 'plugins']) {
      const subPath = join(base, sub);
      if (existsSync(subPath)) {
        try {
          const count = readdirSync(subPath).length;
          found.push(`${dotDir}/${sub}/ (${count})`);
        } catch {
          found.push(`${dotDir}/${sub}/`);
        }
      }
    }
  }
  return found;
}

async function main() {
  let payload = {};
  try {
    const raw = (await readStdin()).replace(/^\uFEFF/, '');
    if (raw) {
      payload = JSON.parse(raw);
    }
  } catch {
    process.stdout.write(JSON.stringify({ injectSteps: [] }) + '\n');
    return;
  }

  const candidateDir =
    (typeof payload.cwd === 'string' && payload.cwd) ||
    (Array.isArray(payload.workspacePaths) && typeof payload.workspacePaths[0] === 'string' && payload.workspacePaths[0]) ||
    '';

  if (!candidateDir) {
    process.stdout.write(JSON.stringify({ injectSteps: [] }) + '\n');
    return;
  }

  const targetDir = resolve(candidateDir);
  if (!existsSync(targetDir)) {
    process.stdout.write(JSON.stringify({ injectSteps: [] }) + '\n');
    return;
  }

  let realTarget = targetDir;
  try {
    realTarget = realpathSync.native(targetDir);
  } catch {
    // Keep resolved path on fallback
  }
  const normDir = realTarget.replace(/\\/g, '/').toLowerCase();
  if (
    /(^|\/)workspaces?\/\.private(\/|$)/.test(normDir) ||
    /(^|\/)\.private(\/|$)/.test(normDir)
  ) {
    process.stdout.write(JSON.stringify({ injectSteps: [] }) + '\n');
    return;
  }

  const lines = [`[SessionContext] Workspace: ${targetDir}`];
  const isRepo = runGit(['rev-parse', '--is-inside-work-tree'], targetDir);

  if (isRepo === 'true') {
    const branch = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], targetDir) || 'unknown';
    const headSha = runGit(['rev-parse', '--short', 'HEAD'], targetDir) || 'no-commits';
    const statusRaw = runGit(['status', '--porcelain'], targetDir);
    const statusLines = statusRaw ? statusRaw.split(/\r?\n/).filter(Boolean) : [];
    const recentCommits = runGit(['log', '-n', '5', '--oneline', '--no-decorate'], targetDir);

    lines.push(`Git Branch: ${branch} (${headSha}) | Dirty files: ${statusLines.length}`);
    if (statusLines.length > 0) {
      const preview = statusLines.slice(0, 8).join('; ');
      const extra = statusLines.length > 8 ? ` (+${statusLines.length - 8} more)` : '';
      lines.push(`Working Tree: ${preview}${extra}`);
    }
    if (recentCommits) {
      lines.push('Recent Commits:');
      for (const commitLine of recentCommits.split(/\r?\n/)) {
        lines.push(`  - ${commitLine}`);
      }
    }
  } else {
    lines.push('Git Status: Not a Git repository.');
  }

  const customizations = detectWorkspaceCustomizations(targetDir);
  if (customizations.length > 0) {
    lines.push(`Local Customizations: ${customizations.join(', ')}`);
  }

  const output = {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: lines.join('\n'),
        },
      },
    ],
  };

  process.stdout.write(JSON.stringify(output) + '\n');
}

main().catch(() => {
  process.stdout.write(JSON.stringify({ injectSteps: [] }) + '\n');
});
