---
name: code-simplification-and-owasp
description: Auto-activate during and immediately after feature implementation, refactoring, API/auth/input handling, or complexity cleanup—enforcing Anti-Rationalization gates, Chesterton's Fence, the Rule of 500, and write-time OWASP Top 10 + supply-chain security hardening.
---

# Code Simplification, Anti-Rationalization & Write-Time OWASP Hardening

Apply these discipline gates **while writing and refactoring code** (cheaper and safer than catching bloat or vulnerabilities after the fact). All disk output MUST remain 100% English per `SOUL.md`.

## 1. Anti-Rationalization Gate (Zero Shortcut Excuses)
Whenever tempted to skip a check, test, or boundary validation, stop and apply the mandatory rebuttal:

| Common Agent Rationalization | Mandatory Senior-Engineer Rebuttal |
| :--- | :--- |
| "This is just a small script/helper, so tests aren't needed" | Small untested scripts become load-bearing fast. Add at least happy-path, boundary, and failure checks. |
| "I'll add `@ts-ignore` / `eslint-disable` / `# noqa` just to unblock the build" | Suppressing diagnostics hides broken invariants. Fix the underlying type/lint defect; never silence checks without explicit user approval. |
| "This endpoint/CLI only runs internally, so input validation can wait" | Internal callers pass malformed or attacker-tainted data. Validate every external/untrusted boundary at ingress. |
| "This unfamiliar branch/guard looks redundant—I'll delete it while cleaning up" | Violates **Chesterton's Fence**. Prove why it existed (`git log -S`, `serena` `find_referencing_symbols`, `rg`) before removing it. |
| "The file is already 600 lines; adding 80 more is fine" | Violates the **Rule of 500**. Extract cohesive responsibilities rather than compounding monoliths. |

## 2. Code Simplification (*Chesterton's Fence* & *Rule of 500*)
Run a focused simplification pass once tests are green:
1. **Chesterton's Fence**: Never delete or rewrite non-obvious guards, retry loops, platform workarounds, or edge-case checks until tracing callers and git history to confirm what invariant they protect.
2. **The Rule of 500**:
   - Treat `~500` lines per source file (and `~50` lines / `<=3` nesting levels per function) as a structural split threshold.
   - Separate pure domain logic from I/O, CLI parsing, HTTP transport, and persistence so core logic tests cleanly without mocks.
3. **Ruthless De-Bloat (Preserve Behavior 100%)**:
   - Prefer early returns (`guard clauses`) over nested `if/else` pyramids.
   - Delete speculative abstractions, single-implementation interfaces, dead flags, and pass-through wrappers (YAGNI).
   - Re-run tests and `verify_workspace_health` immediately after simplifying to prove zero behavioral drift.

## 3. Write-Time OWASP Top 10 & Supply-Chain Hardening
Harden code at the moment it is written whenever handling untrusted inputs, auth/sessions, files, subprocesses, network calls, or dependencies:
1. **Three-Tier Trust Boundary**:
   - **Tier 1 (Untrusted Ingress)**: HTTP params/headers/body, webhooks, WS frames, CLI args, scraped HTML/JSON, and external RPC/LLM responses -> parse and narrow immediately with strict schemas (Zod, Pydantic, explicit bounds/type guards).
   - **Tier 2 (Domain Core)**: Operate strictly on validated, typed structures with explicit invariants.
   - **Tier 3 (Privileged Sinks)**: Enforce sink-specific defenses below before execution.
2. **OWASP Top 10 Sink Defenses**:
   - **Injection (SQL / Command / Shell)**: Use parameterized queries/prepared statements exclusively. Invoke subprocesses via argument arrays (`execFile` / `spawn` / `subprocess.run([...])` with `shell=False`); on Windows `.cmd` shims, quote arguments safely with `windowsVerbatimArguments: true` and never interpolate raw user strings into PowerShell/`cmd.exe`.
   - **Broken Access Control (IDOR) & Auth/Sessions**: Verify object/tenant ownership on every read/mutation; set `HttpOnly`, `Secure`, and `SameSite=Lax|Strict` on session cookies; compare secrets/HMACs with `crypto.timingSafeEqual` / `hmac.compare_digest`; never use `Math.random()` for tokens/nonces (`crypto.randomBytes` / `secrets`).
   - **SSRF & Path Traversal**: Validate user-supplied URLs against protocol (`https:`) and host/IP allowlists (block `127.0.0.0/8`, `169.254.169.254`, RFC1918/link-local); canonicalize file paths (`realpath` / `path.resolve`) and assert containment inside the intended base directory.
   - **XSS & Client Security**: Never feed untrusted data into `innerHTML`, `dangerouslySetInnerHTML`, `document.write`, or `eval`; enforce strict CSP.
3. **Dependency & Supply-Chain Hygiene**:
   - Prefer Node/Bun/Python standard libraries over micro-dependencies.
   - Verify exact package names before installing (zero hallucinated/typosquatted packages), respect committed lockfiles, and flag unexpected `preinstall`/`postinstall` lifecycle scripts.
