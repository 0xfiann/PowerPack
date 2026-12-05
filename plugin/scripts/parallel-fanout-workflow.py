#!/usr/bin/env python3
"""
Antigravity Dynamic Workflow Engine (`run_workflow`) — Parallel Fan-Out & Synthesis
Installed globally under:
  ~/.gemini/config/plugins/extreme-powerpack/scripts/parallel-fanout-workflow.py
"""

from __future__ import annotations

import json
import sys
from typing import Any

DISCOVERY_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "targets": {
            "type": "array",
            "items": {"type": "string"},
            "description": "Relative file paths or module scopes to audit/refactor in parallel.",
        },
        "risk_notes": {"type": "string"},
    },
    "required": ["targets", "risk_notes"],
    "additionalProperties": False,
}

WORKER_PATCH_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "target": {"type": "string"},
        "status": {"type": "string", "enum": ["patched", "clean", "blocked"]},
        "summary": {"type": "string"},
        "checks_passed": {"type": "boolean"},
    },
    "required": ["target", "status", "summary", "checks_passed"],
    "additionalProperties": False,
}

SYNTHESIS_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "overall_status": {"type": "string", "enum": ["ready", "needs_attention"]},
        "merged_targets": {"type": "array", "items": {"type": "string"}},
        "action_items": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["overall_status", "merged_targets", "action_items"],
    "additionalProperties": False,
}


async def execute_workflow() -> dict[str, Any]:
    """Main async workflow entry point using Antigravity `run_workflow` primitives."""
    g = globals()
    phase = g["phase"]
    log = g["log"]
    agent = g["agent"]
    parallel = g["parallel"]
    trajectory = g["trajectory"]
    wf_args = g.get("args") or {}
    workspaces = g.get("WORKSPACES") or ()
    primary_ws = workspaces[0] if workspaces else "."
    goal = wf_args.get(
        "goal",
        "Audit modified modules, apply isolated fixes, and summarize verification results.",
    )
    max_targets = int(wf_args.get("max_targets", 6))

    phase("1. Trajectory & Target Discovery")
    recent_cmds = await trajectory(tools=["run_command"], last=15)
    failed_cmds = [s for s in recent_cmds if s.status == "ERROR" and s.output]
    log(f"Workspace={primary_ws} | Prior failed run_command steps={len(failed_cmds)}")

    failure_hint = ""
    if failed_cmds:
        snippets = "\n".join(
            f"- step {s.index}: {s.output[:220]}" for s in failed_cmds[:3]
        )
        failure_hint = f"\nRecent command errors to factor in:\n{snippets}"

    discovery = await agent(
        prompt=(
            f"Discover up to {max_targets} independent files or modules in workspace `{primary_ws}` "
            f"relevant to this goal: {goal}.{failure_hint}\n"
            "Return strictly non-overlapping relative file paths in `targets`."
        ),
        schema=DISCOVERY_SCHEMA,
        role="Target Discovery",
        workspace="inherit",
        model="flash",
    )

    targets = list(discovery.get("targets", []))[:max_targets]
    log(
        f"Discovered {len(targets)} target(s): {targets} | Risk: {discovery.get('risk_notes', '')}"
    )

    if not targets:
        return {
            "overall_status": "ready",
            "merged_targets": [],
            "action_items": ["No targets matched the discovery scope."],
        }

    phase("2. Isolated Parallel Execution (workspace='share')")
    worker_results = await parallel(
        targets,
        lambda target: agent(
            prompt=(
                f"You own ONLY `{target}`.\n"
                f"Goal: {goal}\n"
                "Inspect the file, apply only minimal verified fixes if needed, run relevant "
                "syntax/unit checks inside your shared workspace, and report structured JSON via `finish`."
            ),
            schema=WORKER_PATCH_SCHEMA,
            role=f"Worker: {target}",
            workspace="share",
            model="inherit",
        ),
    )

    for res in worker_results:
        log(
            f"[{res['status']}] {res['target']} (checks={res['checks_passed']}): {res['summary']}"
        )

    phase("3. Sequential Gate & Final Synthesis")
    synthesizer = agent(
        prompt="You aggregate parallel worker outputs into an actionable final verification report.",
        role="Final Synthesizer",
        workspace="inherit",
        model="pro",
    )

    final_report = await synthesizer(
        prompt=(
            "Review all parallel worker outcomes below and produce the final release checklist:\n"
            f"{json.dumps(worker_results, indent=2)}"
        ),
        schema=SYNTHESIS_SCHEMA,
    )
    del synthesizer

    log(f"Synthesis complete: overall_status={final_report['overall_status']}")
    print(json.dumps(final_report, indent=2))
    return final_report


def main() -> int:
    if "agent" in globals() and "parallel" in globals():
        sys.stderr.write(
            "Detected run_workflow globals; invoke `await execute_workflow()` from an async runner.\n"
        )
        return 0

    dry_run_info = {
        "mode": "standalone-dry-run",
        "phases": [
            "1. Trajectory & Target Discovery (model='flash', workspace='inherit')",
            "2. Isolated Parallel Execution (parallel + workspace='share', model='inherit')",
            "3. Sequential Gate & Final Synthesis (stateful agent, model='pro')",
        ],
        "schemas": {
            "discovery": DISCOVERY_SCHEMA,
            "worker": WORKER_PATCH_SCHEMA,
            "synthesis": SYNTHESIS_SCHEMA,
        },
    }
    sys.stdout.write(json.dumps(dry_run_info, indent=2) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
