# Chrome Web Store Listing & Submission Guide

Use this guide when submitting **Fi Web Dialer** (`dist/fi-web-dialer-chromium-v1.0.2.zip`) on the Chrome Web Store Developer Dashboard (`https://chrome.google.com/webstore/devconsole`). Publishing to the Chrome Web Store supports **Google Chrome**, **Brave**, **Vivaldi**, **Opera**, and **Microsoft Edge**.

---

## 1. Developer Account Prerequisites

1. Ensure **2-Step Verification (2FA)** is enabled on your Google Account (mandatory for Chrome Web Store publishing).
2. Sign in to the Chrome Web Store Developer Dashboard and pay the **one-time \$5.00** registration fee.
3. Open the **Account** tab:
   - Add and verify a **contact email address**.
   - Declare **Trader vs. Non-Trader** status (select **Non-Trader** if publishing this free, open-source MIT extension as an individual developer outside commercial trade; EU users will see a standard non-trader notice).

---

## 2. Package Upload

1. Generate the clean Chromium package:
   ```bash
   npm test
   npm run package:chromium
   ```
2. Click **+ New Item** and upload `dist/fi-web-dialer-chromium-v1.0.2.zip`.

---

## 3. Store Listing Tab

### Product Details
- **Extension Name (from manifest):** `Fi Web Dialer`
- **Summary (from manifest, 87 / 132 chars):**
  `Intercepts tel: links and opens them in your Google Messages / Google Fi web calls tab.`
- **Category:** `Tools` (or `Productivity` / `Communication`)
- **Language:** `English`

### Description
*(Copy and paste verbatim — tailored for Chromium browsers)*

```text
Click any phone number (tel:) link or Google Search call button on the web and send it straight to your Google Fi / Google Messages Web Calls tab (messages.google.com/fiwebcalls) instead of launching an external desktop app.

Key Features:
• Instant tel: interception: Catches standard tel: links, Shadow DOM links, Google Search call buttons, and script-triggered tel: calls (detached a.click(), window.open("tel:..."), iframe.src).
• Preserves active SMS chats: Reuses and focuses an open /fiwebcalls/calls or /web/calls tab without disturbing active text message drafts, or opens a dedicated calls tab when needed.
• Prepares the dialer safely: Automatically clicks "Make a call" if needed and fills the phone number into the dialer input field—never places a call automatically without your confirmation.
• Zero data collection: Runs 100% locally in your browser with no analytics, tracking, or external servers.

Quick Setup:
1. Sign in to Google Fi at https://messages.google.com/fiwebcalls.
2. Click the Fi Web Dialer toolbar icon to confirm Site access is set to "On all sites".
3. Click any supported tel: link or Google Search business phone number—Fi Web Dialer opens your calls tab and prepares the number.

Note on script redirects:
Because Chromium extensions cannot register browser-wide OS tel: protocol handlers, a site that navigates directly via window.location = "tel:..." outside a DOM click may still show your browser's app picker.

Disclaimer:
Fi Web Dialer is an independent, open-source utility licensed under the MIT License and is not affiliated with, endorsed by, or sponsored by Google LLC or Google Fi.
```

### Graphic Assets (`store/chrome/assets/`)
All screenshots and promo tiles below are exported as **24-bit RGB PNG (no alpha/transparency)** with square corners as required by the Chrome Web Store:

- **Store Icon (`128×128` RGBA PNG with transparency):**
  `store/chrome/assets/chrome-icon-128.png` *(96×96 artwork centered with 16px transparent margin per Chrome Web Store icon guidelines)*
- **Small Promo Tile (`440×280` 24-bit PNG, no alpha):**
  `store/chrome/assets/promo-small-440x280.png`
- **Marquee Promo Tile (`1400×560` 24-bit PNG, no alpha, optional for homepage featuring):**
  `store/chrome/assets/promo-marquee-1400x560.png`
- **Screenshots (`1280×800` 24-bit PNG, no alpha — 3 of 5 allowed):**
  1. `store/chrome/assets/screenshot-1-popup.png` — Chromium toolbar popup status, Quick Setup, and Troubleshooting.
  2. `store/chrome/assets/screenshot-2-tel-interception.png` — Intercepting `tel:` links and Google Search phone triggers without OS prompts.
  3. `store/chrome/assets/screenshot-3-dialer-prefill.png` — Automatically clicks **Make a call** and enters the number safely without auto-dialing.

### Chrome Web Store Particulars & Policy Limits
- **Extension Name limit:** `<= 75` chars (`Fi Web Dialer` = `13` chars).
- **Manifest Summary limit:** `<= 132` chars (`manifest.json` `description` = `87` chars; avoid buzzwords like "best" or keyword stuffing).
- **Store Description limit:** `<= 16,000` chars.
- **Image Format Rule:** Store Icon **must** have transparency (`RGBA`, `colorType=6`); **Screenshots**, **Small Promo Tile**, and **Marquee Promo Tile** **must** be opaque 24-bit PNG (`PNG24`, `colorType=2`, no alpha) or JPEG with square corners. Run `magick input.png -background "#0b1220" -alpha remove -alpha off -strip PNG24:output.png` if replacing assets.
- **Minimum Chrome Version:** `"111"` in `manifest.json` ensures `"world": "MAIN"` content scripts are natively supported.

### Additional Fields
- **Official URL / Website:** `https://github.com/trinaryouroboros/fi-web-dialer`
- **Support URL:** `https://github.com/trinaryouroboros/fi-web-dialer/issues`
- **Mature content:** Unchecked

---

## 4. Privacy Practices & Distribution

1. Fill out every field on the **Privacy practices** tab using the exact text in [REVIEWER_NOTES.md](REVIEWER_NOTES.md).
2. Set **Privacy policy URL** to:
   `https://github.com/trinaryouroboros/fi-web-dialer/blob/main/PRIVACY.md`
3. Under **Distribution**:
   - **Visibility:** `Public` (or `Unlisted` if sharing a private link first).
   - **Distribution:** `All regions`.
4. Click **Save draft**, confirm zero red validation badges, and click **Submit for review** (you may optionally use partial rollout `%` on future updates).
   - Because `<all_urls>` + `scripting` + `world: "MAIN"` are declared in `manifest.json`, expect manual review (typically a few days to ~1 week).
   - **Common Review Rejection Triggers Already Mitigated:** Over-broad permissions without specific justification, outdated/Firefox-only privacy policy wording, RGBA screenshots, or unbundled remote code.
