---
name: api-network-recon
description: Auto-activate when inspecting browser network traffic, reverse-engineering undocumented REST/GraphQL/WebSocket APIs, extracting clean HTTP clients, or building fast scraping and data-extraction pipelines.
---

# Least-Cost API Recon & Network Client Synthesis Playbook

Enforces `SOUL.md` Section 5 (**Least-Cost Recon & 2-Strike Stop Rule**): always prefer direct, fast HTTP/GraphQL/WebSocket clients over heavy headless browser loops whenever a structured endpoint exists.

## 1. Escalation Ladder (Lowest Cost First)
1. **Tier 1 — Direct Public/Documented Endpoints**: Test clean JSON/GraphQL/RSS/sitemap endpoints directly via `curl`, Python `httpx` (`http2=True`), or Bun `fetch` in a single consolidated script.
2. **Tier 2 — Static Bundle & Route Discovery**: Inspect HTML `__NEXT_DATA__`, SSR hydration state, OpenAPI specs, or JS bundle route definitions (`rg` over fetched bundle chunks) to locate underlying REST/GraphQL endpoints and persisted query hashes.
3. **Tier 3 — Live DevTools Network Capture (`chrome-devtools` MCP)**:
   - Open or select the target page in Brave via `navigate_page` / `select_page`.
   - Call `list_network_requests` (filter `xhr` / `fetch` / `websocket` traffic) and `get_network_request` (`reqid`) to inspect exact method, URL, query params, request JSON/GraphQL payload, required headers, and response schema.
   - Strip tracking bloat headers; isolate the **minimal reproducible header set** (`Accept`, `Content-Type`, `Origin`/`Referer`, CSRF/session headers) and synthesize a standalone Python (`httpx`) or TypeScript (`bun`) client.
4. **Tier 4 — Interactive Browser Automation**: Use the `browser` subagent or `chrome-devtools` DOM actions **only** when multi-step client-side crypto signing, stateful UI workflows, or interactive user gates genuinely require a live browser.

## 2. Strict Hygiene, Safety & 2-Strike Stop Discipline
- **Platform Boundaries**: Never solve, compute, click through, or bypass CAPTCHAs, anti-bot challenges, or access-control gates. If an endpoint is gated by a CAPTCHA or login wall, stop and report the exact blocker cleanly (or let the user complete login/verification directly in the visible browser).
- **Zero Secret Leakage on Disk**: Never hardcode captured `Cookie`, `Authorization`, `Bearer`, `x-csrf-token`, or session JWTs into source code, `.md` docs, or HAR dumps committed to a repo. Load auth material strictly from `.env` / untracked local config using placeholders (`<SESSION_COOKIE>`, `${API_BEARER_TOKEN}`).
- **2-Strike Stop Rule**: If an endpoint/method fails twice consecutively (`401`/`403`/`429`/schema mismatch), stop repeating the identical call immediately and pivot to another tier or ask one crisp technical question.
- **Consolidated Batch Scripts**: Write pagination, rate-limit backoff (`Retry-After` + jitter), and checkpointing (`jsonl` / SQLite WAL) into one clean English script — never run 30 sequential REPL micro-turns.
