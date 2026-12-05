---
name: parallel-orchestrator
description: Auto-activate whenever a task spans 4 or more independent files/modules, batch migrations, multi-folder audits, or multi-role parallel engineering using run_workflow or native /swarm.
---

# Parallel Multi-Agent Orchestrator (`run_workflow` & `/swarm`)

Use this skill when a task touches **>=4 independent files or modules** AND the user has **not** invoked `SOUL.md` Direct Override (*"do it directly"*, *"no subagents"*).

## 1. Choose the Right Orchestration Engine

| Task Shape | `run_workflow` (Deterministic Python) | Native `/swarm` (Shared Board) |
| :--- | :--- | :--- |
| Uniform per-file/per-module fan-out with strict JSON Schema output | **YES** (`parallel()` + schema `finish`) | Overkill (board message overhead) |
| Multi-role iterative collaboration (*Author <-> Verifier <-> Synthesizer*) | Less suited | **YES** (`swarm` + `monitor`) |

## 2. Fast `run_workflow` Execution (`parallel-fanout-workflow.py`)
Read `~/.gemini/antigravity/builtin/skills/run-workflow/SKILL.md` when authoring custom scripts, or invoke the installed global fan-out engine via this 6-line loader:

```python
import pathlib, types
mod = types.ModuleType("parallel_fanout_workflow")
for k in ("log","phase","agent","parallel","pipeline","trajectory","call_tool","ToolError","args","WORKSPACES","CONVERSATION_ID","STEP_INDEX"):
    if k in globals(): setattr(mod, k, globals()[k])
src = (pathlib.Path.home() / ".gemini/config/plugins/extreme-powerpack/scripts/parallel-fanout-workflow.py").read_text(encoding="utf-8")
exec(compile(src, "parallel-fanout-workflow.py", "exec"), mod.__dict__)
result = await mod.execute_workflow()
```
Pass `Args={"goal": "<specific engineering objective>", "max_targets": 6}`.
- Every parallel writer MUST use `workspace="share"` (or `"branch"` on git repos) with non-overlapping file ownership.

## 3. Production `/swarm` Protocol
Read `~/.gemini/antigravity/builtin/skills/native_swarm/SKILL.md` and enforce:
1. **Isolated Authors**: Give each concurrent writer `workspace: "share"`; merge/land work before calling `kill` (`kill` permanently deletes the worker's worktree).
2. **Adversarial Read-Only Verifier**: Assign 1 Verifier (`workspace: "inherit"`) per 2-4 Authors; Verifiers never edit Author files directly.
3. **Zero-Token Sleep & Clean Shutdown**: Add `monitor` when appropriate and close completed swarms with `[done] <summary>` (no `@` mentions) so idle workers sleep at zero token cost.
4. **Quota Fallback**: On `429` / `RESOURCE_EXHAUSTED`, never `kill` + `add`; wait for `waiting` state and switch via `swarm{action: "model", name: "<worker>", model: "<target>"}`.
