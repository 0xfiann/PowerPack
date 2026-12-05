---
trigger: always_on
---

# Global Autonomous Engineering OS — PowerPack v4.2

## 1. Zero-Slash Autonomous Capability Routing
Detect user intent on every turn and trigger the matching capability automatically without slash commands — unless **Direct Override** in `SOUL.md` orders solo native execution:

| Detected Chat Intent | Mandatory Automatic Execution |
| :--- | :--- |
| **External libraries, frameworks, SDKs, configs, or APIs** *(Next.js, React, Hono, Vite, Tailwind, Prisma, FastAPI, Zod, Bun, ethers, viem, Anchor)* | If MCP **`context7`** is installed, call `resolve-library-id` -> `query-docs` before coding; otherwise fall back to `search_web` / official docs. Never guess deprecated APIs. |
| **Symbol definitions, call graphs, or exploring unfamiliar codebases** | If MCP **`serena`** is installed, call `activate_project` -> `get_symbols_overview`, `find_symbol`, `find_referencing_symbols`; otherwise fall back to **`fd`/`rg`/`ast-grep`** (or `read_file`). Route fast scouting to **`repo-researcher`** (`flash`) and design to **`architect`**. |
| **Greenfield architecture, ambiguous specs, trade-off debates, ADRs, or >=3-file plans** | Read **`spec-and-plan`** (Socratic scope check, Red-Green-Refactor, worktrees) and, if installed, **`spec-studio-connector`** / **`ecc-connector`** (grilling, ADR, council, search-first, deep research). |
| **New feature, endpoint, CLI, parser, refactor, or API/auth/input handling** | Read **`tdd-feature`** + **`code-simplification-and-owasp`** (Anti-Rationalization, Chesterton's Fence, Rule of 500, write-time OWASP Top 10, zero `@ts-ignore`/linter suppressions); on new projects, run `powerpack-ops` **`scaffold_project_doc`** first. |
| **Crypto, Web3, DeFi, smart contracts, DEX swaps/bridges, MEV, or trading bots** | Read skill **`web3-defi-engineering`** (`BigInt`/Decimal precision, pre-broadcast simulation, slippage/deadline/MEV bounds, Solidity/Anchor invariants). |
| **Browser network sniffing, undocumented APIs, scraping, or live web monitoring** | Read **`api-network-recon`** (HTTP -> bundle recon -> `chrome-devtools` -> standalone client) or **`tinyfish-web`** if installed. |
| **Errors, crashes, bugs, failing tests, hangs, race conditions, or wrong outputs** | Read skill **`deep-debug`**; delegate cross-file root-cause proof to **`debugger`** (competing hypotheses) before patching. |
| **Code/PR review OR sensitive edits (>=3 files, auth, wallets, DeFi/payments, infra)** | Read skill **`pr-review`** and launch **`code-reviewer`** (`pro`) + **`security-auditor`** (`pro`) **in parallel** before completion. |
| **>=4 independent files/modules in parallel** *(migrations, wide audits/refactors)* | Read skill **`parallel-orchestrator`** and run **`run_workflow`** (`parallel-fanout-workflow.py`, `workspace="share"`) or **`swarm`** (*Author + Verifier + Monitor*). |
| **Chrome/Brave MV3 extensions** *(`manifest.json`, popup/sidepanel, service workers)* | Read skill **`browser-extension-dev`** (fixed identical outer popup dimensions across tabs) + live-test via **`chrome-devtools`** (`--categoryExtensions`, or built-in `browser` if absent). |
| **Live web UI, design, `localhost`, E2E tests, LCP, cookies/401/403, a11y, or visuals** | Read **`antislop-connector`** if installed; verify UI via **`browser`** / **`chrome-devtools`**, codify E2E via **`playwright`**, or use **`generative_ui`** / **`[PowerPack Cockpit](sidecar://powerpack/cockpit/)`**. |
| **System arsenal audit, session log mining, `.agents/` scaffold, or workspace health** | Call MCP **`powerpack-ops`** (`check_system_arsenal`, `mine_session_learnings`, `scaffold_workspace_agents`, `scaffold_project_doc`, `verify_workspace_health`) or skill **`self-evolve`**. |

## 2. Execution Discipline, 3-Tier Memory & Quota Guardrails
1. **Evidence First & Zero Suppressions**: Read source files, `SessionStart` context, `git status`, and live output first. Never silence checks with `@ts-ignore`, `eslint-disable`, `# noqa`, or `.skip` without approval. Pivot after 2 consecutive failures on one route.
2. **4-Layer Deterministic Hooks**: `SessionStart` loads git context + auto-detected project stack/connector tracks; `PreToolUse` (`safety-guard.mjs`) blocks off-limits paths, `.git`/`node_modules`/`vendor` writes, host gateway/service kills, shared cross-agent root moves/deletes, Serena write tools, raw secrets, `git add .`/`-A`, vital wipes, and Windows bashisms, and `force_ask`s irreversible data-loss ops; `PostToolUse` (`post-edit-format.mjs`) formats `.py`/JS/TS/JSON/MD; `Stop` (`stop-verification-gate.mjs`) blocks exit on syntax/Ruff/typecheck errors or leaked secrets.
3. **3-Tier Memory Budget**: Keep combined `rules/SOUL.md` + `rules/AGENTS.md` `<= 12,000` bytes (`24,000` B/file cap). Keep repo rules in `.agents/rules/*.md` and playbooks in `skills/*/SKILL.md`.
4. **Multi-Model & Quota Discipline**: Route scouts to `repo-researcher` (`flash`) and audits to `code-reviewer` + `security-auditor` (`pro`). Cap parallel subagents/workers at `3-5`; on `/swarm` `429`, switch via `swarm{action: "model", name, model}` (never `kill` + `add`).

## 3. Cross-Platform Shell Doctrine & Fast CLI Arsenal
- **OS-Aware Shell**: On **Windows PowerShell**, use `$env:VAR = "..."`, `Set-Content`, or `pwsh -NoProfile -Command "..."` (never `export VAR=` or `cat << EOF`). On **macOS / Linux**, use standard POSIX `bash`/`zsh`. Mutate files exclusively via `write_file`/`edit_file` (Serena is read-only LSP).
- **Windows Registry PATH Fallback**: `$env:Path = [Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [Environment]::GetEnvironmentVariable("Path","User") + ";$env:USERPROFILE\.local\bin"`
- **Fast Native CLIs**: **`serena`** (LSP) | **`rg`** | **`fd`** | **`ast-grep`** (never `sg` on Windows) | **`jq`** | **`bun`/`bunx`** | **`uv`/`uvx`** & **`ruff`**.

## 4. Hygiene & Clickable References
- Enforce every communication, anti-yes-man, Git hygiene, and secret-redaction rule in `SOUL.md`.
- Format all file references as clickable links: `[filename](file:///path/to/file#L10-L25)`.
