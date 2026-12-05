<div align="center">

# PowerPack `v4.2`

**A deterministic, cross-platform Autonomous Engineering OS for Google Antigravity — App, CLI (`agy`), and IDE (Windows · macOS · Linux).**

4-layer local Node guardrails that make `Turbo` / `auto` mode genuinely safe · Read-only Serena LSP · Global MCP topology under the 64-character ceiling · Model-pinned subagents (`Flash` / `Pro`) · 11 progressive skills · Live `PowerPack Cockpit` telemetry.

[![Version](https://img.shields.io/badge/version-4.2.0-38bdf8?style=flat-square)](plugin/plugin.json)
[![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-22c55e?style=flat-square)](#quick-start)
[![Surfaces](https://img.shields.io/badge/Antigravity-App%20%7C%20CLI%20(agy)%20%7C%20IDE-0ea5e9?style=flat-square)](#surface-compatibility)
[![Hooks](https://img.shields.io/badge/hooks-4--Layer%20Deterministic-a855f7?style=flat-square)](#4-layer-deterministic-hook-pipeline)
[![Rules Budget](https://img.shields.io/badge/always--on%20budget-%3C%3D%2012%20KB-4ade80?style=flat-square)](#3-tier-memory-budget--token-discipline)
[![License: MIT](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](LICENSE)

<br />

<img src="assets/architecture-motion.gif" alt="Zero-Slash Autonomous Routing and Multi-Model Orchestration" width="100%" />

</div>

---

## Why This Exists

Out of the box, running **Google Antigravity 2.0 Desktop App** at high speed forces an ugly trade-off: stay in **Request Review** and click approve fifty times per feature, or switch to **Turbo** and risk accidental `.git/hooks` mutations, leaked secrets, blanket `git add .`, or silently dropped MCP tools.

**PowerPack v4.2** fixes the Desktop App's real runtime bottlenecks and wraps `Turbo` mode in **zero-token, local `node.exe` deterministic hooks**:

| Problem in Stock Antigravity 2.0 | How PowerPack v4.2 Fixes It |
| :--- | :--- |
| **Silent 64-char MCP tool drops** (`mcp_<plugin>_<server>_<tool>` > 64 chars drops tools like `performance_analyze_insight`) | Moves `chrome-devtools`, `serena`, and `playwright` to global `~/.gemini/config/mcp_config.json` (max `47` chars — **38/38** DevTools active). |
| **External LSP write tools bypass hooks** (Serena's `replace_symbol_body` edits files outside `PreToolUse`/`PostToolUse`) | Locks Serena to read-only LSP (`--context antigravity --mode planning` + 13 `excluded_tools`), routing all edits through native `write_file`/`edit_file`. |
| **`Turbo` mode has no hard local brake** (risks `.git/` RCE, shared `~/.agents` wipes, gateway kills, `git add .`, or raw secrets) | Enforces a hybrid `PreToolUse` shield (`safety-guard.mjs`) + conversational-first `SOUL.md` — hard-blocks system/shared-agent damage and `force_ask`s only irreversible data-loss ops. |
| **Spaced Windows paths break `.cmd` formatters** (`cmd.exe /c` quote-stripping silently kills Biome/Prettier) | Uses `windowsVerbatimArguments: true` in `post-edit-format.mjs` and `stop-verification-gate.mjs` + `payload.cwd` relative path resolution. |
| **Windows 10 `core.symlinks=true` breaks worktrees** when Developer Mode is OFF (`EPERM`) | `install.ps1 -TuneGit` applies NTFS acceleration (`fscache`, `preloadindex`, `fsmonitor`, `manyFiles`) with Win10-safe `core.symlinks=false`. |
| **Always-on prompt bloat** from dozens of overlapping skills and unchecked rules | Strict **3-tier memory budget** (`SOUL.md + AGENTS.md <= 12 KB`), 11 progressive on-demand skills, and `Flash`/`Pro` subagent model pinning. |

---

## 4-Layer Deterministic Hook Pipeline

Every hook runs locally via `node.exe` (**0 LLM tokens consumed** unless a real syntax or secret failure requires self-correction).

<p align="center">
  <img src="assets/hooks-pipeline.gif" alt="4-Layer Deterministic Hook Lifecycle" width="100%" />
</p>

| Layer | Hook Event | Script | Deterministic Responsibility |
| :--- | :--- | :--- | :--- |
| **1. Boot** | `SessionStart` | [`session-context-loader.mjs`](plugin/scripts/session-context-loader.mjs) | Injects active Git branch, HEAD SHA, dirty file summary, recent commits, auto-detected stack & skill tracks (Web UI, Web3/DeFi, MV3 Extension, Bun/Python/Rust/Go), and local `.agents/` customizations on turn 0. |
| **2. Shield** | `PreToolUse` | [`safety-guard.mjs`](plugin/scripts/safety-guard.mjs) | Hybrid cross-platform guard paired with conversational-first `SOUL.md`: hard-**`deny`**s `.git/`, `node_modules/`, `vendor/`, `.private/`, `AGY_OFFLIMITS_PATHS`, raw PEM/hex/PAT/API keys, `git add .`/`-A`/`-u`, Serena write tools, host gateway/service kills (`hermes gateway`, `s6-svc`, `antigravity`, `language_server`), mass move/delete of shared cross-agent roots (`~/.agents`, `~/.agents/skills`, `~/.gemini/config`, `~/.claude`, `~/.codex`, `~/.cursor`, `~/.hermes`), and OS/credential/vital-root wipes (`Windows`/`Program Files`, `/etc`/`/usr`/`/System`/`/Library`, `.ssh/.aws/.gnupg/.hermes/credentials`, `Desktop`/`Documents`/`Downloads`/`Workspaces`, `dd of=/dev/*`, `mkfs`, `chmod -R 777 /`). Blocks Unix `export`/heredoc on Windows PowerShell only. Reserves **`force_ask`** strictly as a last-resort net for irreversible ops: non-disposable file/folder deletions, global agent config moves, credential-store writes, `reg delete`/`sc delete`, `git reset --hard`, `git push --force`, and SQL `DROP`/`TRUNCATE`. |
| **3. Polish** | `PostToolUse` | [`post-edit-format.mjs`](plugin/scripts/post-edit-format.mjs) | Formats modified workspace files in-place (`ruff format --no-cache` for `.py`; workspace-local `biome`/`prettier` for `.ts/.tsx/.js/.jsx/.css/.json/.md`) with `windowsVerbatimArguments: true` for spaced Windows paths. |
| **4. Gate** | `Stop` | [`stop-verification-gate.mjs`](plugin/scripts/stop-verification-gate.mjs) | Blocks premature turn completion (`decision: "continue"`) if changed files fail `node --check`, zero-bytecode Python AST compile + `ruff check --select E9,F63,F7,F82`, `JSON.parse`, Secret Leak Gate, or opt-in `AGY_STOP_RUN_TYPECHECK=1` (`bun`/`pnpm`/`yarn`/`npm`). |

---

## Global MCP Topology & PowerPack Cockpit Telemetry

<p align="center">
  <img src="assets/mcp-stack-motion.gif" alt="64-Char MCP Ceiling Fix, Read-Only Serena LSP, and PowerPack Cockpit v4.2" width="100%" />
</p>

### How the Control Plane Connects Everything

```mermaid
flowchart LR
    U["Natural Language Prompt"] --> R["AGENTS.md Router + SOUL.md<br/>(<= 12 KB Always-On)"]
    R --> M["Global MCP Stack (<= 64 chars)<br/>serena RO · chrome-devtools · playwright · context7"]
    R --> A["5 Model-Pinned Subagents<br/>repo-researcher (Flash) · reviewers (Pro)"]
    R --> S["11 Progressive Skills<br/>spec-and-plan · tdd · owasp · web3 · debug"]
    M --> N["Native write_file / edit_file"]
    N --> H["4-Layer Local node.exe Hooks<br/>SessionStart -> Safety Guard -> Formatter -> Stop Gate"]
    H --> C["PowerPack Cockpit Sidecar + powerpack-ops MCP<br/>Live Arsenal, Budget & Self-Learning Telemetry"]
```

---

## Capabilities Included

### 5 Model-Pinned Read-Only Subagents ([`plugin/agents/`](plugin/agents))
| Subagent | Pinned Model | Role |
| :--- | :--- | :--- |
| **`repo-researcher`** | `flash` | High-speed codebase scout returning `<400`-word exact `file:line` maps without bloating main context. |
| **`code-reviewer`** | `pro` | Adversarial diff/PR auditor hunting logic bugs, race conditions, precision errors, and missing tests. |
| **`security-auditor`** | `pro` | Offensive threat auditor for AuthN/AuthZ, OWASP Top 10 sinks, SSRF, Web3/DeFi invariants, and secret exposure. |
| **`architect`** | `inherit` | Rapid codebase topology mapper, dependency blast-radius analyst, and lightweight system designer. |
| **`debugger`** | `inherit` | Competing-hypotheses root-cause investigator (`Trigger -> Propagation -> Fault Site`) before patching. |

### 11 Progressive Domain Skills ([`plugin/skills/`](plugin/skills))
- **Engineering Workflow**: `spec-and-plan` (Socratic design + Red-Green-Refactor plans + PowerShell worktrees) · `tdd-feature` · `code-simplification-and-owasp` (Anti-Rationalization gates, Chesterton's Fence, Rule of 500, OWASP Top 10) · `pr-review` · `deep-debug` · `codebase-map` · `parallel-orchestrator` · `self-evolve`
- **Specialized Domains**: `web3-defi-engineering` · `api-network-recon` · `browser-extension-dev`

### 5-Tool `powerpack-ops` MCP Server + `PowerPack Cockpit` Sidecar
- `check_system_arsenal` — audits 12 fast CLIs, Python SDK, rules byte budget, 4 hooks, ecosystem MCPs, skills, and subagents.
- `mine_session_learnings` — scans recent Antigravity transcripts for repeated tool failures and user corrections.
- `scaffold_workspace_agents` — installs 4 starter rules (`typescript-web.md`, `python-fast.md`, `ui-popup-consistency.md`, `verification-and-e2e.md`) into any project's `.agents/rules/`.
- `scaffold_project_doc` — auto-detects stack (`Foundry`, `Bun`/`Node`, `uv`/`Python`, `Cargo`) and generates a `<60`-line root `AGENTS.md`.
- `verify_workspace_health` — runs deterministic syntax/AST/Ruff/JSON verification on modified files.

---

## Surface Compatibility

PowerPack installs into Antigravity's shared global customization root (`~/.gemini/config/`), so it works across Desktop App, CLI (`agy`), and IDE extensions:

| Component | Antigravity App | Antigravity CLI (`agy`) | Antigravity IDE / Extensions |
| :--- | :---: | :---: | :---: |
| **Always-On Rules (`SOUL.md` + `AGENTS.md`)** | Full | Full | Full |
| **4-Layer Deterministic Hooks (`hooks.json`)** | Full | Full | Full |
| **5 Model-Pinned Subagents & 11 Progressive Skills** | Full | Full *(+ `/<skill>` slash invoke)* | Full |
| **Global MCP Stack (`serena`, `chrome-devtools`, `playwright`)** | Full | Full | Full |
| **`powerpack-ops` 5-Tool MCP Server** | Full *(+ SEP-1865 UI)* | Full *(CLI text output)* | Full |
| **`PowerPack Cockpit` Sidecar Panel** | Full *(Aux Pane)* | Skipped safely *(use `check_system_arsenal`)* | Skipped safely |

---

## Quick Start

### Prerequisites

**Required (Zero-Dependency Core — works immediately out of the box):**
- **Google Antigravity** (Desktop App, `agy` CLI, or IDE Extension on Windows 10/11, macOS, or Linux)
- **Node.js 20+** (`node` on `PATH`) — powers all 4 hooks, `powerpack-ops` MCP, and `PowerPack Cockpit` with **zero `npm install`**

**Optional Full-Power Stack** *(gracefully skipped if omitted — PowerPack falls back cleanly to built-in tools & `search_web`)*:
- **Live Library Docs (`Context7`)**: Install **Context7** in 1 click from **Antigravity Marketplace** (`Customizations -> Marketplace -> Context7`).
- **Global MCP Servers** *(installer auto-detects installed binaries and merges them without overwriting your existing MCPs)*:
  ```bash
  uv tool install serena-agent
  npm install -g chrome-devtools-mcp @playwright/mcp
  ```
- **Fast Native CLIs** (`rg`, `fd`, `ast-grep`, `jq`, `uv`, `ruff`, `bun`):
  - **macOS**: `brew install ripgrep fd ast-grep jq uv ruff oven-sh/bun/bun`
  - **Windows**: `winget install BurntSushi.ripgrep.MSVC sharkdp.fd ast-grep.ast-grep jqlang.jq astral-sh.uv astral-sh.ruff Oven-sh.Bun`
  - **Linux**: install via `apt`/`pacman`/`cargo` + `curl -LsSf https://astral.sh/uv/install.sh | sh`

### Install in 1 Command

#### macOS / Linux (`bash` / `zsh`)
```bash
git clone https://github.com/0xfiann/PowerPack.git
cd PowerPack

# Full install: plugin + pinned node hooks + global MCP templates + Git tuning
./install.sh --install-global-mcp --tune-git
```

#### Windows (`PowerShell`)
```powershell
git clone https://github.com/0xfiann/PowerPack.git
cd PowerPack

# Full install: plugin + pinned node.exe hooks + global MCP templates + Win10 Git NTFS tuning
.\install.ps1 -InstallGlobalMcp -TuneGit
```

> **Preview without changing files:** Pass `--dry-run` (macOS/Linux) or `-DryRun` (Windows).  
> Existing configs (`mcp_config.json`, `serena_config.yml`, `SOUL.md`) are automatically backed up to `*.bak` before writing.

### Post-Install (30 Seconds)
1. **Restart Antigravity** (Desktop App, IDE, or launch a fresh `agy` CLI session).
2. **Enable Fast Autonomous Mode** (`safety-guard.mjs` enforces hard boundaries automatically on every surface):
   - **Desktop App**: Switch Permission Preset to **`Turbo`** (bottom chat permissions picker or **Settings -> General -> Global Permissions -> Permission Preset -> Turbo**).
   - **Antigravity CLI (`agy`)**: Press `Shift+Tab` to toggle **`auto`** mode, or launch with `--mode=auto` (or set `"toolPermission": "always-proceed"` in `~/.gemini/antigravity-cli/settings.json`).
3. **Personalize your operator persona** in `~/.gemini/config/plugins/powerpack/rules/SOUL.md` (`%USERPROFILE%\.gemini\config\plugins\powerpack\rules\SOUL.md` on Windows).
4. *(Optional)* Set custom protected folders that the agent must never read or mutate:
   - **macOS / Linux**: `export AGY_OFFLIMITS_PATHS="PrivateVault,SecretsBackup"`
   - **Windows PowerShell**: `[Environment]::SetEnvironmentVariable("AGY_OFFLIMITS_PATHS", "PrivateVault,SecretsBackup", "User")`

---

## 3-Tier Memory Budget & Token Discipline

| Tier | Where It Lives | Token Impact |
| :--- | :--- | :--- |
| **Tier 1 · Always-On** | `rules/SOUL.md` + `rules/AGENTS.md` | Combined **`<= 12,000` bytes** (~3K prompt-cached tokens). |
| **Tier 2 · Progressive** | `skills/*/SKILL.md` + `.agents/rules/*.md` | `0` body tokens until matched by intent or file glob. |
| **Tier 3 · Isolated** | `repo-researcher` (`flash`) & `auditors` (`pro`) | Heavy reads stay in isolated contexts; **Direct Override** (*"do it directly"* / *"no subagents"*) forces single-turn native execution whenever you want minimal token spend. |

---

## Repository Structure

```text
PowerPack/
├── install.sh                     # Automated macOS / Linux installer with backup & path expansion
├── install.ps1                    # Automated Windows installer with backup & path expansion
├── plugin/                        # Self-contained powerpack v4.2 plugin
│   ├── plugin.json                # Plugin manifest
│   ├── hooks.json                 # 4-layer lifecycle hooks
│   ├── mcp_config.json            # powerpack-ops MCP server definition
│   ├── rules/                     # Always-on SOUL.md + AGENTS.md (<= 12 KB) + Web3/MV3 glob rules
│   ├── scripts/                   # 4 hook scripts + transcript learner + parallel workflow
│   ├── agents/                    # 5 model-pinned specialists (Flash / Pro / Inherit)
│   ├── skills/                    # 11 progressive engineering & domain playbooks
│   ├── starter-rules/             # 4 workspace .agents/rules/ templates
│   ├── mcp/                       # powerpack-ops-server.mjs (SEP-1865 MCP App)
│   └── sidecars/cockpit/          # PowerPack Cockpit v4.2 Auxiliary Side Pane
├── templates/                     # Sanitized global Desktop App configs
│   ├── mcp_config.example.json    # Global chrome-devtools + read-only serena + playwright
│   └── serena_config.example.yml  # Read-only Serena LSP config (no secrets)
└── assets/                        # Animated motion architecture diagrams
```

---

## Privacy & Security

This public repository contains **zero hardcoded user paths, personal vaults, credentials, or auth secrets**:
- Home directories resolve dynamically via `os.homedir()` / `%USERPROFILE%`.
- Private folder boundaries are configurable via `AGY_OFFLIMITS_PATHS` (in addition to `.private/` by default).
- Every script is verified with `node --check`, JSON schema validation, and secret-pattern scanning before release.

---

## License

[MIT](LICENSE) © 2026 [0xfiann](https://github.com/0xfiann)
