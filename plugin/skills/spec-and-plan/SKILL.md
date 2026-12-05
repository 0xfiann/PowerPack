---
name: spec-and-plan
description: Auto-activate before implementing ambiguous requirements, greenfield architectures, multi-step refactors (>=3 files), or isolated branch work—enforcing Socratic design specs, bite-sized Red-Green-Refactor execution plans, and Windows PowerShell git worktree isolation.
---

# Spec-First Brainstorming, Task Planning & Worktree Isolation

Use this playbook before writing production code whenever requirements leave open design choices, touch `>=3` files, or alter system architecture. Comply strictly with `SOUL.md` (clean English files on disk, Direct Override, and zero unsolicited `git commit`/`git push`).

## 1. Look First, Then Clarify Scope
1. **Read Before Asking**: Inspect manifests, entry points, `SessionStart` git status, and referenced files via `repo-researcher` (`model: flash`), `serena` LSP (`activate_project` -> `get_symbols_overview` / `find_symbol`), or `fd`/`rg` first. Never ask what the repository already answers.
2. **Fast Path vs. Design Gate**:
   - **Fully Specified Small Task**: State any key technical call in one crisp line and execute directly via `tdd-feature`.
   - **Ambiguous or Architectural Task**: Clarify the single highest-impact unsettled requirement (one focused question at a time, or `ask_question` when structured choices help), then present **2–3 concrete approaches** comparing latency, complexity, failure modes, and blast radius—leading with one clear recommendation.

## 2. Concise English Design Spec
Once the approach is aligned, capture a compact 100%-English spec (in an artifact via `write_file` with `ArtifactMetadata: { Summary, UserFacing, RequestFeedback }`, or in `docs/specs/YYYY-MM-DD-<topic>.md` only when repo docs are requested):
- **Intent & Why**: Problem statement and target outcome.
- **Goals, Non-Goals & Anti-Goals**: Explicit scope boundaries and failure conditions even if tests pass.
- **Selected Architecture & Interfaces**: Data flow, state ownership, error boundaries, and schema/type contracts.

## 3. Bite-Sized Red-Green-Refactor Implementation Plan
Decompose approved specs into atomic, ordered tasks (`2–5` minutes each) with **non-overlapping file ownership**:
1. **Exact Paths**: List every file to create or modify (`path/to/file.ts`, `tests/file.test.ts`).
2. **Verification-First Steps per Task**:
   - **RED**: Exact command to run the new failing test (`bun test <file>`, `uv run pytest <file> -q`, `cargo test`, `go test`) and expected failure reason.
   - **GREEN**: Minimal clean implementation (`write_file` / `edit_file`) satisfying the contract.
   - **VERIFY**: Targeted test + syntax/typecheck/lint command confirming clean output.
3. **Execution Routing**:
   - `<4` coupled files or Direct Override active: Execute sequentially inline.
   - `>=4` independent modules: Fan out via `parallel-orchestrator` (`run_workflow` with `workspace="share"` or `/swarm` *Author + Verifier*).

## 4. Windows 10 PowerShell `git worktree` Isolation
When isolating feature/refactor branches without disturbing the active working tree:
```powershell
$wtRoot = Join-Path (Split-Path (git rev-parse --show-toplevel) -Parent) "worktrees"
New-Item -ItemType Directory -Force -Path $wtRoot | Out-Null
git worktree add "$wtRoot\<feature-slug>" -b "feat/<feature-slug>"
```
- Verify `.gitignore` / untracked sibling placement, copy required local `.env` templates safely (never commit secrets), and run the **baseline test suite** inside the new worktree before editing so pre-existing failures are never confused with regressions.
- Never run `git commit`, `git push`, or `git worktree remove --force` without explicit user instruction (`SOUL.md` Section 6).

## 5. Anti-Rationalization Red Flags

| Shortcut Excuse | Engineering Reality |
| :--- | :--- |
| "Requirements are mostly clear; I'll design while coding" | Ambiguity discovered mid-edit causes 3x rework turns. Lock the 2–3 approach trade-offs upfront. |
| "A mental checklist is enough for 5 files" | Context compaction drops mental steps. Write explicit file paths and verification commands first. |
| "Baseline tests probably pass in the new worktree" | Untested baselines make every downstream failure ambiguous. Verify clean baseline before line one. |
