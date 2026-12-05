---
trigger: glob
globs: "**/manifest.json"
---

# MV3 Browser Extension Gate

When creating, editing, or debugging a Chrome/Brave Manifest V3 extension:
1. **Load `browser-extension-dev`**: Read `browser-extension-dev` before changing `manifest.json`, popup/sidepanel UI, content scripts, or background service workers.
2. **Fixed Popup Dimensions**: Keep identical fixed outer `width` and `height` across all popup tabs/states to prevent jarring window resizing or clipping.
3. **MV3 Service Worker Discipline**: Never rely on in-memory globals across service worker sleep cycles; persist state in `chrome.storage` and guard message listeners cleanly.
4. **Live Verification**: Load and test the unpacked extension via `chrome-devtools` (`--categoryExtensions`) and check console/service-worker errors before reporting done.
