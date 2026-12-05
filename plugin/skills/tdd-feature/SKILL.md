---
name: tdd-feature
description: Auto-activate when building new features, API endpoints, scripts, parsers, CLI tools, or refactoring business logic using fast Red-Green-Refactor verification.
---

# High-Speed Contract-First & TDD Feature Workflow

Use this workflow when building new features, API endpoints, trading/bot modules, parsers, CLI tools, or refactoring core business logic.

## Execution Cycle

### 1. Scaffold & Contract Check
- **New Project Trigger (`SOUL.md` Section 6)**: If creating a brand-new project folder + first source file and no `AGENTS.md` exists, generate a concise (`<60` lines) English `AGENTS.md` first (via MCP `powerpack-ops` `scaffold_project_doc` or `write_file`).
- **External SDK/Framework Check**: Query MCP `context7` (`resolve-library-id` -> `query-docs`) before writing version-sensitive library calls.
- Define at least 3 verification cases upfront:
  1. **Happy Path**: Primary specification behavior.
  2. **Boundary Cases**: Empty/`null`/`undefined`, zero/max/negative numbers, `BigInt`/decimal boundaries, Unicode, Windows `\` paths.
  3. **Failure / Invariant Path**: Deterministic error handling on malformed input, network timeout, or upstream rejection.

### 2. RED — Executable Failing Check First
- Add focused tests matching the repo's runner (`bun:test`, `vitest`, `uv run pytest`, `forge test`, `cargo test`, `go test`) and confirm they fail for the expected behavioral reason.

### 3. GREEN — Leanest Native Implementation (100% English on Disk)
- Write clean, zero-bloat English code (identifiers, comments, docstrings, logs, errors). Prefer fast standard runtime primitives (`bun`, `node:fs`/`fetch`, Python `3.13` stdlib/`httpx`) over unnecessary dependencies.
- Run tests until green in milliseconds.

### 4. REFACTOR & DETERMINISTIC GATE
- Tighten types, remove duplication, and run `verify_workspace_health` (or `node --check` / `ruff check --select E9,F63,F7,F82` / `bun test`) before completing the turn.
