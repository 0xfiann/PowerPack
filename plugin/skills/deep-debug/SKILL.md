---
name: deep-debug
description: Auto-activate whenever fixing non-trivial bugs, errors, crashes, stack traces, failing or flaky tests, hangs, race conditions, or wrong outputs so root causes are proven before patching.
---

# Deep Debug & Verified Root-Cause Workflow

Use this workflow on crashes, failing/flaky tests, hangs, race conditions, wrong outputs, or performance regressions so every fix targets the **violated invariant** rather than masking symptoms.

## Execution Steps

### 1. Isolate Multi-File Root-Cause Investigation
- For cross-file, intermittent, or non-obvious bugs (unless Direct Override is active), launch `invoke_subagent(TypeName="debugger")` with exact error logs, reproduction command, and suspect module paths.
- For localized single-file bugs, execute `Triage -> Repro -> Causal Chain` directly with native tools before editing a single line.

### 2. Prove the Causal Chain Before Editing
Verify all three anchors with `read_file` / live repro evidence (`[filename](file:///C:/path/to/file#L10-L25)`):
1. **Trigger**: Exact input, payload, or async event ordering that enters the failing path.
2. **Fault Site**: Exact line where the data/state invariant breaks (not merely the top crash frame).
3. **Blast Radius**: All callers/consumers (`rg` symbol references) affected by changing that contract.

### 3. Surgical Fix + Regression Verification
1. Add or update a focused regression test reproducing the failure (*Red*) whenever a test harness exists.
2. Apply the minimal English code fix via `edit_file` (zero escape-drift).
3. Run targeted + module checks until 100% green (*Green*):
   - JS/TS: `bun test <path>` / `node --check <path>`
   - Python: `uv run pytest <path> -q` + `ruff check --select E9,F63,F7,F82 <path>`
   - Solidity/Rust/Go: `forge test --match-test <name>` / `cargo test` / `go test -race ./...`
4. Stop immediately and pivot routes if the same fix hypothesis fails **2 times consecutively** (`SOUL.md` 2-Strike Stop Rule).
