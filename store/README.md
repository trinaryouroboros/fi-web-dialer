# Store Submission Assets

Browser-specific store listing copy, reviewer justifications, and marketing screenshots live under `store/<store>/`:

- `store/amo/` — Mozilla Add-ons (`addons.mozilla.org`) listing copy, reviewer notes, store icons, and screenshots for Firefox (`dist/fi-web-dialer-firefox-v<version>.zip`).
- `store/chrome/` — Chrome Web Store (`chrome.google.com/webstore/devconsole`) listing copy, privacy/permission justifications, `128×128` icon, `440×280` small promo tile, and opaque 24-bit `1280×800` screenshots (covers Chrome, Brave, Vivaldi, etc. via `dist/fi-web-dialer-chromium-v<version>.zip`).
- `store/edge/` — Microsoft Edge Add-ons (`partner.microsoft.com`) submission guide and `300×300` store logo (reusing `dist/fi-web-dialer-chromium-v<version>.zip` and `store/chrome/assets/screenshot-*.png`).
