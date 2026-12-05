# Contributing to Antigravity Extreme Powerpack

Contributions that harden hooks, add domain skills, improve Windows/macOS/Linux parity, or reduce context overhead are welcome.

## Design Invariants (Required for All PRs)
1. **3-Tier Memory Budget**: Combined `plugin/rules/SOUL.md` + `plugin/rules/AGENTS.md` must remain **`<= 12,000` bytes**. Move specialized procedures into `plugin/skills/<name>/SKILL.md` instead of bloating always-on rules.
2. **64-Character MCP Tool Ceiling**: Every MCP tool name (`mcp_<server>_<tool>` or `mcp_<plugin>_<server>_<tool>`) must stay **`<= 64` characters** (`^[a-zA-Z0-9_-]{1,64}$`).
3. **Read-Only External LSPs**: File edits must always flow through Antigravity's native `write_file` / `edit_file` tools so `PreToolUse`, `PostToolUse`, and `Stop` hooks cannot be bypassed.
4. **Zero Hardcoded User Paths or Secrets**: Use `os.homedir()`, `process.env.USERPROFILE`, or `{{PLACEHOLDER}}` templates resolved by `install.ps1`.
5. **Deterministic Verification**:
   - Run `node --check` on every `.mjs` file.
   - Validate all `.json` files with `JSON.parse`.
   - Keep zero `.pyc`, `__pycache__`, or `.ruff_cache` artifacts in the tree.
