---
trigger: glob
globs: "**/popup*.html, **/popup*.css, **/popup*.tsx, **/manifest.json"
---

# UI Popup & Extension Window Consistency Rules

1. **Fixed Consistent Window Dimensions Across Menu Tabs**:
   - Lock deterministic outer dimensions on the popup root shell (`html`, `body`, and root container—e.g. `width: 400px; min-width: 400px; max-width: 400px; height: 560px; box-sizing: border-box;`) so switching between menu tabs **never** resizes, shifts, or jitters the popup window.
   - Do **not** size the popup root with `width: fit-content`, `min-width: max-content`, or per-tab auto-growing dimensions. Every tab must fit inside the exact same outer frame.
2. **Stable Header & Scrollbar Layout**:
   - Structure the popup shell as a fixed-height column (`display: flex; flex-direction: column; overflow: hidden;`) with a persistent non-scrolling header/tab bar and a dedicated scroll viewport (`flex: 1 1 auto; overflow-y: auto; overflow-x: hidden; scrollbar-gutter: stable;`) so vertical scrollbars on content-heavy tabs never cause horizontal layout shift relative to shorter tabs.
3. **Manifest & MV3 Security Hygiene**:
   - Keep `manifest.json` valid JSON with minimal `permissions` / `host_permissions`, accurate `action.default_popup` paths, and strict MV3 CSP (no inline `<script>` tags or `eval`).
4. **Visual & Bounding-Box Verification**:
   - After editing popup markup, styles, or tab components, verify across **all** menu tabs (via `chrome-devtools` MCP with `--categoryExtensions`) that `document.documentElement.getBoundingClientRect()` width/height remain identical across tabs and zero console errors occur.
