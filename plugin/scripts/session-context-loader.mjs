#!/usr/bin/env node
/**
 * Antigravity SessionStart Hook — Workspace Git, Stack & Customization Context Loader
 *
 * Reads the SessionStart camelCase JSON payload from stdin, inspects the target
 * workspace (`payload.cwd` or `payload.workspacePaths[0]`) for git branch,
 * dirty status, recent commits, project stack / auto-activated skill tracks,
 * and local `.agents/` customizations, and emits a valid `injectSteps` response.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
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

function readJsonSafe(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function hasAnyFile(dir, names) {
  return names.some((n) => existsSync(join(dir, n)));
}

function detectWorkspaceStack(workspaceDir) {
  const stacks = [];
  const tracks = new Set();

  const pkg = readJsonSafe(join(workspaceDir, 'package.json'));
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  const depNames = Object.keys(deps);

  // Web3 / DeFi detection
  const hasFoundry = existsSync(join(workspaceDir, 'foundry.toml'));
  const hasHardhat = hasAnyFile(workspaceDir, [
    'hardhat.config.ts',
    'hardhat.config.js',
    'hardhat.config.cjs',
    'hardhat.config.mjs',
  ]);
  const hasAnchor = existsSync(join(workspaceDir, 'Anchor.toml'));
  const hasWeb3Deps = depNames.some((d) =>
    /^(?:viem|ethers|wagmi|@solana\/web3\.js|@coral-xyz\/anchor)$/.test(d)
  );
  if (hasFoundry || hasHardhat || hasAnchor || hasWeb3Deps) {
    const label = [
      hasFoundry ? 'Foundry' : '',
      hasHardhat ? 'Hardhat' : '',
      hasAnchor ? 'Anchor' : '',
      !hasFoundry && !hasHardhat && !hasAnchor && hasWeb3Deps ? 'Web3/DeFi' : '',
    ]
      .filter(Boolean)
      .join('+');
    stacks.push(label);
    tracks.add('web3-defi-engineering + security-auditor');
  }

  // MV3 browser extension detection
  const manifestCandidates = [
    join(workspaceDir, 'manifest.json'),
    join(workspaceDir, 'public', 'manifest.json'),
    join(workspaceDir, 'src', 'manifest.json'),
  ];
  for (const mp of manifestCandidates) {
    if (!existsSync(mp)) continue;
    const m = readJsonSafe(mp);
    if (m && (m.manifest_version === 3 || m.manifest_version === 2)) {
      stacks.push(`Chrome/Brave MV${m.manifest_version} Extension`);
      tracks.add('browser-extension-dev + chrome-devtools');
      break;
    }
  }

  // Web UI detection
  const hasUiConfig = hasAnyFile(workspaceDir, [
    'next.config.ts',
    'next.config.mjs',
    'next.config.js',
    'vite.config.ts',
    'vite.config.js',
    'astro.config.mjs',
    'astro.config.ts',
    'nuxt.config.ts',
    'svelte.config.js',
    'tailwind.config.ts',
    'tailwind.config.js',
  ]);
  const hasUiDeps = depNames.some((d) =>
    /^(?:next|react|vue|svelte|astro|tailwindcss|@tailwindcss\/vite)$/.test(d)
  );
  if (hasUiConfig || hasUiDeps) {
    const uiName = deps.next
      ? 'Next.js'
      : deps.astro
        ? 'Astro'
        : deps.vue
          ? 'Vue'
          : deps.svelte
            ? 'Svelte'
            : deps.react
              ? 'React'
              : 'Web UI';
    stacks.push(deps.tailwindcss || deps['@tailwindcss/vite'] ? `${uiName}+Tailwind` : uiName);
    tracks.add('antislop-connector (if installed) + browser/chrome-devtools');
  }

  // Language / package manager fast CLIs
  if (existsSync(join(workspaceDir, 'bun.lock')) || existsSync(join(workspaceDir, 'bun.lockb'))) {
    stacks.push('Bun');
  } else if (existsSync(join(workspaceDir, 'pnpm-lock.yaml'))) {
    stacks.push('pnpm');
  } else if (pkg) {
    stacks.push('Node.js');
  }
  if (existsSync(join(workspaceDir, 'pyproject.toml')) || existsSync(join(workspaceDir, 'requirements.txt'))) {
    stacks.push('Python (uv/ruff)');
  }
  if (existsSync(join(workspaceDir, 'Cargo.toml'))) {
    stacks.push('Rust');
  }
  if (existsSync(join(workspaceDir, 'go.mod'))) {
    stacks.push('Go');
  }

  // Architecture / Spec docs detection
  if (
    existsSync(join(workspaceDir, 'docs', 'adr')) ||
    existsSync(join(workspaceDir, 'specs')) ||
    existsSync(join(workspaceDir, 'GLOSSARY.md'))
  ) {
    tracks.add('spec-studio-connector (if installed)');
  }

  return { stacks, tracks: [...tracks] };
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

  const { stacks, tracks } = detectWorkspaceStack(targetDir);
  if (stacks.length > 0) {
    lines.push(`Detected Stack: ${stacks.join(', ')}`);
  }
  if (tracks.length > 0) {
    lines.push(`Auto-Activated Tracks: ${tracks.join(' | ')}`);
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
