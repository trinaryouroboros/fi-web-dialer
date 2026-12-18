# Contributing to Fi Web Dialer

Thank you for contributing to **Fi Web Dialer**! This repository builds **Mozilla Firefox** and **Chromium-family (Chrome, Microsoft Edge, Brave)** Manifest V3 extensions from a single shared codebase with zero runtime dependencies.

## 1. Architecture & Directory Layout

- `src/shared/` — Browser-agnostic vanilla ES6+ modules (`webext.js`, `phone.js`, `interceptor.js`, `main-hook.js`, `dial-page.js`, `popup-controller.js`, `popup.css`, `tab-routing.js`, `dialer-dom.js`).
- `src/targets/<target>/` — Thin browser-specific entrypoints, manifests, and HTML pages:
  - `src/targets/firefox/` — Firefox MV3 (`background.scripts`, `protocol_handlers` -> `dial.html`, `browser_specific_settings.gecko`).
  - `src/targets/chromium/` — Chrome, Edge, and Brave MV3 (`background.service_worker` via `importScripts`, `minimum_chrome_version: "111"` for `world: "MAIN"`).
- `src/assets/` — Source master icon and pre-sized extension PNGs (`16`, `32`, `48`, `96`, `128`).
- `scripts/` — Dependency-free Node build, validation, and `.zip` packaging scripts (`build.mjs`, `package.mjs`, `lib/targets.mjs`).
- `tests/` — Node unit tests, manifest/package/store-asset validation tests, and headless E2E tests (Firefox Marionette + Chromium CDP).
- `store/` — Store listing copy, reviewer justifications, and verified graphic assets for AMO (`store/amo/`), Chrome Web Store (`store/chrome/`), and Microsoft Edge Add-ons (`store/edge/`).
- `.github/` — Issue/PR contribution checklists (`.github/PULL_REQUEST_TEMPLATE.md`, `.github/ISSUE_TEMPLATE/`) and CI workflow (`.github/workflows/ci.yml`).

## 2. Engineering & Review Constraints

All changes must preserve compatibility with **Mozilla Add-ons (AMO)**, **Chrome Web Store**, and **Microsoft Edge Add-ons** review policies:

1. **No bundlers, minifiers, transpilers, or external runtime dependencies:** Keep every `.js`, `.html`, and `.css` file plain, readable ES6+ vanilla JavaScript/HTML/CSS. This allows reviewers to audit built archives directly without separate source submissions.
2. **No remote code, telemetry, or persistent storage:**
   - Never fetch external scripts, use `eval` / `new Function`, or add analytics.
   - Never store phone numbers or browsing data to `chrome.storage` / `browser.storage`.
   - Keep user-privacy guarantees in sync with [PRIVACY.md](PRIVACY.md).
3. **Never auto-dial:** `src/shared/dialer-dom.js` clicks **Make a call** and fills the dialer input only—it must **never** click the final **Call** button automatically.
4. **Shared module UMD pattern:** Wrap modules in `src/shared/` using the IIFE pattern that attaches exports to `globalScope.FiWebDialer` (for browser scripts / `importScripts`) and exports via `module.exports` when defined (for Node unit tests).
5. **Unified WebExtension async messaging:** Use `getWebExtApi()` and `addAsyncMessageListener()` in `src/shared/webext.js` so `browser.*` Promises (Firefox) and `chrome.*` callbacks / `return true` + `sendResponse` (Chromium) behave identically.
6. **Capture-phase & Shadow DOM safety:** Respect modifier keys (`ctrlKey`, `metaKey`, `shiftKey`, `altKey`), non-primary mouse buttons, `event.defaultPrevented`, editable elements (`input`, `textarea`, `select`, `contenteditable="true"`), and ignore `messages.google.com` inside clickable span detection.

## 3. Local Development Workflow

Requires **Node.js** (tested on Node 24). No `npm install` is needed.

```bash
# Build dist/chromium and dist/firefox and validate manifests/assets
npm run build

# Build a single target
npm run build:firefox
npm run build:chromium

# Run all unit tests + real Firefox and Chromium/Edge E2E tests
npm test

# Run fast Node unit & manifest/packaging tests only
npm run test:unit

# Run browser E2E tests only
npm run test:e2e

# Package release ZIPs into dist/
npm run package:all
```

### Browser E2E Test Environment
- **Firefox E2E (`tests/firefox-e2e.test.mjs`):** Launches Firefox headless with Marionette (`about:config` flags disabled for XPInstall in CI/test profile).
- **Chromium E2E (`tests/chromium-e2e.test.mjs`):** Auto-detects Chrome, Edge, or Brave (override with `CHROMIUM_BIN=/path/to/browser`). Loads `dist/chromium/` via `--enable-unsafe-extension-debugging` + CDP `Extensions.loadUnpacked` (supporting Chrome 137+ as well as Edge/Brave). If no Chromium binary is found, the Chromium E2E test skips cleanly.

### Manual Browser Testing
- **Chrome / Edge / Brave:** Open `chrome://extensions`, `edge://extensions`, or `brave://extensions` -> enable **Developer mode** -> **Load unpacked** -> select `dist/chromium`. After code changes, rebuild (`npm run build:chromium`), click **Reload** (`↻`) on the extension card, and refresh test tabs.
- **Firefox:** Open `about:debugging#/runtime/this-firefox` -> **Load Temporary Add-on...** -> select `dist/firefox/manifest.json`. Check that `<all_urls>` site access is enabled (no `!` badge on the toolbar icon).

## 4. Adding a New Browser Target

1. Create `src/targets/<target_name>/` with a `manifest.json` and thin target entrypoints importing from `shared/*`.
2. Add any target-specific validation rules in `scripts/lib/targets.mjs` (`validateBuiltTarget`).
3. `scripts/build.mjs` and `scripts/package.mjs` automatically discover directories under `src/targets/` via `discoverTargets()`.
4. Add or update unit assertions in `tests/build-manifest.test.mjs`.

## 5. Release & Store Update Checklist

1. Bump `"version"` in `package.json` and every `src/targets/*/manifest.json`.
2. Update `CHANGELOG.md`, `README.md`, `PRIVACY.md` (if permissions or scope changed), and `store/` notes/assets if needed.
   - If updating screenshots or promotional tiles in `store/chrome/assets/` or `store/amo/assets/`, ensure screenshots and tiles are stripped to **24-bit opaque PNG (`colorType=2`, no alpha)** with ImageMagick:
     ```bash
     magick input.png -background "#0b1220" -alpha remove -alpha off -strip PNG24:output.png
     ```
3. Run the full verification suite (`npm test` validates versions, community docs, and PNG24 store asset dimensions/color types):
   ```bash
   npm test
   npm run validate
   npm run package:all
   npx --yes web-ext lint -s dist/fi-web-dialer-firefox-v<version>.zip
   ```
4. Complete the checklist in `.github/PULL_REQUEST_TEMPLATE.md` and test manually in Firefox (`dist/firefox`) and Chrome/Edge/Brave (`dist/chromium`).
5. Tag and push (`git tag -a v<version> -m "Release v<version>" && git push origin main v<version>`), attach the `.zip` packages to a GitHub Release, and upload to AMO, Chrome Web Store, and Microsoft Partner Center.
