---
name: browser-extension-dev
description: Auto-activate when creating, modifying, debugging, or testing Chrome/Brave browser extensions (Manifest V3 / MV3, manifest.json, popup UI, sidepanel, content scripts, or background service workers). Enforces fixed identical outer popup dimensions across all tabs and live verification via chrome-devtools --categoryExtensions tools.
---

# Browser Extension Development & Verification (MV3 — Chrome / Brave)

Follow this playbook whenever building, refactoring, or debugging Chromium/Brave Manifest V3 extensions so popup geometry stays rock-solid and runtime behavior is proven in a live browser.

## 1. Manifest V3 (`manifest.json`) & Service Worker Standards
1. Declare `"manifest_version": 3`, request minimal `permissions` / `host_permissions`, and ensure icon assets (`16`, `48`, `128`) are valid PNG binaries with exact pixel dimensions.
2. **Strict MV3 CSP**: Never use `eval()`, `new Function()`, or inline `<script>` / `onclick="..."` handlers in extension HTML (`popup.html`, `sidepanel.html`, `options.html`).
3. **Stateless Background Service Worker**: MV3 service workers terminate when idle. Never rely on in-memory globals for critical state; persist state in `chrome.storage.local` or `chrome.storage.session`.
4. **100% English Codebase**: Write all extension filenames, code, comments, and manifest metadata in English per `SOUL.md` (unless Indonesian end-user UI copy is explicitly requested).

## 2. Popup UI Contract: Fixed & Identical Outer Dimensions Across All Tabs
Every extension popup MUST lock deterministic, identical outer `width` and `height` across all tabs, views, empty states, loading spinners, and error banners:

```css
html,
body {
  margin: 0;
  padding: 0;
  width: 420px;   /* choose one fixed width, e.g. 400-440px */
  height: 560px;  /* MUST remain identical across every tab and state */
  overflow: hidden;
  box-sizing: border-box;
}

.popup-shell {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
}

.popup-content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-gutter: stable;
}
```

- Never mutate `html`/`body` `width` or `height` when switching tabs or toggling detail drawers.
- Verify via `document.documentElement.getBoundingClientRect()` across every tab/state and confirm `0px` outer delta before finishing.

## 3. Live Verification via `chrome-devtools` (`--categoryExtensions`)
1. **Static Sanity**: Run `node --check` on all `.js`/`.mjs` files and `JSON.parse` on `manifest.json` (plus declarativeNetRequest JSON rules).
2. **Load & Inspect Unpacked Extension in Brave**:
   - `install_extension({ path: "<absolute_extension_dir>" })` -> capture returned extension `id`.
   - `list_extensions({})` -> confirm name, version, ID, and enabled state.
   - Use `reload_extension({ id })` after edits and `uninstall_extension({ id })` during cleanup when temporary.
3. **Trigger Popup & Verify Bounding Box**:
   - `trigger_extension_action({ id })` -> inspect the popup page via `evaluate_script` (`pageId`) / `take_screenshot` to confirm identical `width` x `height` across tabs and zero horizontal overflow.
4. **Audit Service Worker & Console**:
   - Inspect service worker storage/runtime directly via `evaluate_script({ serviceWorkerId: "<sw_id>", function: "async () => await chrome.storage.local.get(null)" })` (omit `pageId` and `args` when passing `serviceWorkerId`).
   - Check `list_console_messages({ serviceWorkerId: "<sw_id>" })` to verify zero uncaught errors.
