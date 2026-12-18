# Changelog

All notable changes to **Fi Web Dialer** are documented in this file.

## [1.0.3] - 2026-12-17

### Added
- Community and contribution standards: `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `.github/PULL_REQUEST_TEMPLATE.md`, `.github/ISSUE_TEMPLATE/{bug_report,feature_request}.md`, and GitHub Actions CI workflow (`.github/workflows/ci.yml`).
- Chrome Web Store & Microsoft Edge Add-ons store packages and documentation (`store/chrome/LISTING.md`, `store/chrome/REVIEWER_NOTES.md`, `store/edge/SUBMISSION.md`).
- `1400×560` Marquee / Large promotional tile (`store/chrome/assets/promo-marquee-1400x560.png`) in opaque 24-bit RGB `PNG24` format alongside `440×280` small promo tile, `128×128` Chrome store icon, and `300×300` Edge store logo.
- Automated version-parity, documentation, and store PNG IHDR validation tests in `tests/build-manifest.test.mjs`.

### Changed
- Converted all store screenshots (`1280×800`) and promotional tiles in `store/chrome/assets/` and `store/amo/assets/` to opaque 24-bit RGB `PNG24` (`colorType=2`, zero alpha/`tRNS`) via ImageMagick for Chrome Web Store and Microsoft Edge Partner Center compatibility.
- Expanded `PRIVACY.md`, `store/amo/LISTING.md`, and `store/amo/REVIEWER_NOTES.md` to cover Chromium browsers and Google Search accessible phone triggers.
- Ignored runtime `.github/context-mode/` session files in `.gitignore`.

## [1.0.2] - 2026-12-17

### Added
- Full **Chromium Manifest V3** extension target (`src/targets/chromium/`) for Google Chrome, Microsoft Edge, and Brave (`minimum_chrome_version: "111"`, service worker via `importScripts`, unified `addAsyncMessageListener` in `src/shared/webext.js`).
- Support for Google Search accessible click-to-call triggers (`<span aria-label="Call Phone Number ...">`, `data-phone-number`, `data-tel`, interactive `data-number`, and `d3ph`) in `src/shared/phone.js` while excluding editable inputs, non-dial actions, and `messages.google.com`.
- Shared popup UI controller (`src/shared/popup-controller.js`) and tightened `src/shared/popup.css` spacing.
- Headless Chrome/Edge CDP end-to-end test suite (`tests/chromium-e2e.test.mjs`) supporting Chrome 137+ `Extensions.loadUnpacked`.

## [1.0.1] - 2026-12-17

### Fixed
- Prevented clicking the Google Account profile link in the header banner when finding the **Calls** navigation target; ignored Material icon ligature text inside **Make a call** and retried during Angular hydration (`src/shared/dialer-dom.js`).
- Preserved the user's original browser tab via `tabs.goBack()` when invoked via Firefox `protocol_handlers` with existing tab history (`src/shared/dial-page.js`, `src/shared/tab-routing.js`).

## [1.0.0] - 2026-12-14

### Added
- Initial **Mozilla Firefox (Manifest V3)** release of Fi Web Dialer with light/Shadow DOM `tel:` capture-phase interception, `world: "MAIN"` programmatic `tel:` hooks, Firefox `tel:` `protocol_handlers` fallback, toolbar popup setup guide, AMO listing metadata, and Firefox Marionette E2E test suite.
