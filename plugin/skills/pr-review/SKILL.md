---
name: pr-review
description: Auto-activate when reviewing code, checking git diffs/PRs, or validating significant multi-file or security-sensitive edits before completion.
---

# Parallel PR & Security Diff Audit Workflow

Use this workflow when reviewing code/PRs or validating sensitive edits (`>=3` files, auth, wallets, DeFi/payments, trading execution, or infra) before declaring work complete.

## Execution Steps

### 1. Gather Compact Diff Context
Inspect working-tree or branch scope cleanly via `run_command`:
- Local edits: `git status --short` and `git diff --stat` (plus `git diff --cached --stat`).
- Branch comparison: `git diff main...HEAD --stat`.

### 2. Parallel Dual-Specialist Fan-Out
Unless the user explicitly invoked Direct Override (*"do it directly"*, *"no subagents"*):
- **1-15 modified files**: Launch **both subagents in parallel in a single turn**:
  1. `invoke_subagent(TypeName="code-reviewer")` — logic bugs, broken invariants, concurrency/nonce races, precision bugs, Windows pitfalls, 100% English File Contract compliance, and missing tests.
  2. `invoke_subagent(TypeName="security-auditor")` — AuthN/AuthZ, injection sinks, SSRF/path traversal, Web3/DeFi/trading exploit vectors, and secret exposure.
- **>15 modified files**: Fan out domain-sharded reviews via `run_workflow` (`parallel()`).

### 3. Verify & Deduplicate Findings
- Read referenced lines directly with `read_file` to discard false positives before reporting or patching.
- Rank confirmed issues strictly by real-world impact: `CRITICAL -> HIGH -> MEDIUM -> NIT`.

### 4. Output Contract
- **Verdict**: `READY TO SHIP` | `MINOR FIXES NEEDED` | `BLOCKED (Critical/High Issues)`
- **Ranked Findings**: Clickable `[filename](file:///C:/path/to/file#L10-L20)` links, concrete failure/exploit mechanics, and minimal drop-in English fixes.
