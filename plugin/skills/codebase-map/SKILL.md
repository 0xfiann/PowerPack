---
name: codebase-map
description: Auto-activate when exploring an unfamiliar repository, mapping project architecture, analyzing blast radius before refactoring, or explaining a codebase's structure and runtime flow.
---

# Rapid Codebase Mapping Workflow

Use this workflow when opening an unfamiliar repository, analyzing blast radius prior to cross-module refactoring, or answering architectural queries without polluting the main context window.

## Fast Execution Steps

### 1. Instant Topology Scan (`fd` + Manifests)
Never read dozens of files blindly. Capture the structural skeleton in one command:
```powershell
fd --max-depth 3 --exclude node_modules --exclude .git --exclude dist --exclude build --exclude .venv --exclude target
```
Then read only primary manifests (`package.json`, `pyproject.toml`, `foundry.toml`, `Cargo.toml`, `go.mod`, `README.md`, and local `AGENTS.md` / `GEMINI.md`).

### 2. Entry Points & Structural AST Search (`rg` + `ast-grep`)
- Locate server/CLI/contract/bot entry points with `rg`:
  ```powershell
  rg -n "(createServer|Hono|Elysia|FastAPI|Express|NextConfig|def main|fn main|contract )" -g "!*.lock"
  ```
- Use `ast-grep` (never `sg` on Windows) when matching AST declarations/call-sites without string/comment noise.

### 3. Delegate Deep Exploration to `architect`
On medium-to-large repositories (`>40` source files or monorepos) — unless Direct Override is active — delegate full traversal to `invoke_subagent(TypeName="architect")` so intermediate reads stay isolated from main context.

### 4. Structured Architecture Output
Deliver a high-density map citing `[filename](file:///C:/path/to/file#L10-L25)`:
1. **Core Stack & Commands** (runtime, package manager, build/test/lint commands).
2. **Module Ownership Map** (entry points, domain core, storage/RPC layer, configs).
3. **End-to-End Data Flow** (`Ingress -> Validation/Core -> State/External IO`).
4. **Bottlenecks, Risks & Blast-Radius Notes** to watch before editing.
