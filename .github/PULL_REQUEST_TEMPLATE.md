## Summary

<!-- Describe what this PR changes and why. Link any related issue (`Fixes #...`). -->

## Target Browsers Tested

- [ ] Google Chrome (unpacked `dist/chromium`)
- [ ] Microsoft Edge (unpacked `dist/chromium`)
- [ ] Brave (unpacked `dist/chromium`)
- [ ] Mozilla Firefox (`dist/firefox` temporary add-on)

## Contribution Checklist

- [ ] **No bundlers, minifiers, or runtime dependencies:** All code remains plain, readable ES6+ vanilla JS/HTML/CSS matching AMO, Chrome Web Store, and Edge review policies.
- [ ] **No remote code, telemetry, or persistent storage:** Zero external fetches, `eval`, analytics, or `storage` writes added.
- [ ] **Safe call preparation:** Extension never auto-clicks **Call**; editable inputs and `messages.google.com` UI triggers remain excluded from `tel:` interception.
- [ ] **Shared module pattern preserved:** Browser-agnostic modules under `src/shared/` keep the `FiWebDialer` IIFE + `module.exports` pattern and `addAsyncMessageListener` / `getWebExtApi`.
- [ ] **Automated verification passing:**
  - `npm test` (unit tests + manifest/store checks + headless E2E)
  - `npm run validate`
  - `npm run package:all`
  - `npx --yes web-ext lint -s dist/fi-web-dialer-firefox-v*.zip`
- [ ] **Docs & store assets synced:** Updated [PRIVACY.md](../PRIVACY.md), [README.md](../README.md), and `store/` notes/PNG24 assets if permissions, setup steps, or version numbers changed.
