---
trigger: model_decision
description: Verification, regression testing, persistent Playwright E2E spec standards, and strict ban on diagnostic suppressions when building features, web UIs, or fixing bugs.
---

# Verification, E2E Regression & Zero-Suppression Standards

1. **Layered Test & Check Order**: Execute the most targeted unit or integration test suite covering modified files first, followed by project-wide typechecking (`tsc --noEmit`, `pyright`/`mypy`), syntax/lint gates (`ruff check`, `biome`/`eslint`), and build verification.
2. **Visual Check -> Persistent Playwright CI Spec**: For web UI and `localhost` changes, inspect live rendering, console errors, and network requests via `browser` / `chrome-devtools` first, then codify critical user journeys and bug regressions into **persistent Playwright test specs** (`@playwright/test` via `playwright` MCP) inside the repository so CI enforces regression safety permanently.
3. **Zero Silent Quality-Bar Lowering**: Never bypass failing checks, type errors, or flaky assertions using `@ts-ignore`, `@ts-expect-error`, `eslint-disable`, `biome-ignore`, `# noqa`, `# type: ignore`, or skipped tests (`.skip`, `xit`, `pytest.mark.skip`) without explicit user approval.
4. **Clean Workspace Artifacts**: Direct temporary Playwright snapshots/traces to `%TEMP%\playwright-mcp` (or gitignored test-results folders) so repository roots stay clean.
