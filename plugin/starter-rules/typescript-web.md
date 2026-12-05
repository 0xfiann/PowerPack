---
trigger: glob
globs: "**/*.ts, **/*.tsx, **/*.mts"
---

# TypeScript & Web Engineering Rules

1. **Strict Type Safety**: Avoid `any`. Narrow untrusted inputs (`unknown`) with explicit type guards or the repository's existing schema validator (e.g., Zod), and handle all rejected Promises explicitly.
2. **Respect Repository Lockfiles**: Match the project's existing package manager (`bun.lock`/`bun.lockb`, `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`). Use `bun` / `bunx` for greenfield scripts or when no other lockfile constrains the repo.
3. **Verify External APIs Before Coding**: When working with fast-moving frameworks or browser/extension APIs (Next.js, React, Hono, Vite, Tailwind, Chrome MV3), resolve current signatures with `context7` (`resolve-library-id` -> `query-docs`) instead of guessing from memory.
4. **Windows-Safe Node & Subprocess Code**: Use `node:path` (`join`, `resolve`) instead of hardcoded `/` splits, strip optional UTF-8 BOM (`^\uFEFF`) when parsing external JSON/stdin, and never call `.cmd` shims (`npm.cmd`, `npx.cmd`) directly via `execFileSync` on Windows—route through `process.env.ComSpec || 'cmd.exe'` with `['/d', '/s', '/c', ...]`.
5. **Pre-Completion Verification**: Run the repo's typecheck (`bunx tsc --noEmit` or `npm run typecheck`) and `node --check` on `.mjs`/`.mts` edits; for localhost/web UI changes, inspect console, network, and layout via `chrome-devtools` MCP before finishing.
