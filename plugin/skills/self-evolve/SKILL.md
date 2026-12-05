---
name: self-evolve
description: Auto-activate when the user asks to learn from past mistakes, mine session transcripts, audit repeated agent errors, persist new habits/rules, or upgrade Antigravity's own skills and rules.
---

# Closed-Loop Self-Evolution & Transcript Mining Workflow (v4.0)

Use this workflow to extract real tool-failure patterns and user corrections from session transcripts and persist durable guardrails without violating the 3-Tier Memory Architecture budget.

## Execution Steps

### 1. Mine Real Failures & User Corrections
Call MCP `powerpack-ops` (`mine_session_learnings` with `{ "days": 14, "limit": 30 }`) or run the root-cause miner directly:
```bash
python3 -B ~/.gemini/config/plugins/powerpack/scripts/transcript-self-learner.py --days 14 --limit 30 --json
```
*(On Windows PowerShell: `python -B "$env:USERPROFILE\.gemini\config\plugins\powerpack\scripts\transcript-self-learner.py" --days 14 --limit 30 --json`)*

### 2. Verify 3-Tier Memory Budget Before Editing Rules
Inspect the live combined rule budget (`SOUL.md + AGENTS.md <= 12,000` bytes; `24,000` bytes per-file system cap; `20,000` tokens aggregate):
- Call `check_system_arsenal` on MCP `powerpack-ops`, or inspect file lengths in `~/.gemini/config/plugins/powerpack/rules/`.
- Route every learned rule strictly to its proper tier (all files MUST be written in **100% English** per `SOUL.md`):
  1. **Tier 1 — Global Always-On (`rules/SOUL.md` & `rules/AGENTS.md`, `<= 12,000` bytes combined)**: Universal persona/hygiene laws (`SOUL.md`, `trigger: always_on`) and 1-2 line global capability routes (`AGENTS.md`, no frontmatter).
  2. **Tier 2 — Scoped Workspace Rules (`<workspace>/.agents/rules/<topic>.md`)**: Language/framework rules using `trigger: glob` or `trigger: model_decision`.
  3. **Tier 3 — Progressive Runbooks (`skills/<skill-name>/SKILL.md`)**: Multi-step workflows (`>15` lines) so only `name` + `description` occupy baseline context.

### 3. Apply, Verify & Recommend `/learn`
- Apply updates in clean English, run `verify_workspace_health` via `powerpack-ops`, and verify Language Server discovery via `GetAllPlugins` when modifying plugin rules.
- Recommend `/learn` when the user wants a fast interactive patch extracted from an active session correction.
