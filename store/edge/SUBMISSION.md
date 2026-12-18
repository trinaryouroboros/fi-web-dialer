# Microsoft Edge Add-ons Submission Guide (Partner Center)

Edge users can install extensions directly from the Chrome Web Store, or you can publish **Fi Web Dialer** natively on **Microsoft Edge Add-ons** using Microsoft Partner Center (`https://partner.microsoft.com/`). Publishing to Microsoft Edge Add-ons is **free**.

---

## 1. Account Setup

1. Go to `https://partner.microsoft.com/` and sign in with a **Microsoft Account (MSA)** or linked **GitHub** account.
2. Enroll in the **Microsoft Edge** program (no registration fee).

---

## 2. Package Upload

1. Build and test cleanly:
   ```bash
   npm test
   npm run package:chromium
   ```
2. In Partner Center -> **Microsoft Edge** -> click **Create new extension**.
3. Upload the Chromium MV3 archive: `dist/fi-web-dialer-chromium-v1.0.2.zip`.
   - Partner Center validates `manifest.json` automatically upon upload.

---

## 3. Properties, Availability & Store Details

- **Visibility:** `Public` (searchable on Microsoft Edge Add-ons).
- **Markets:** All markets / regions.
- **Category:** `Productivity` or `Social & Communication`.
- **Short & Detailed Descriptions:** Reuse the exact text from [../chrome/LISTING.md](../chrome/LISTING.md).
- **Privacy Policy URL:** `https://github.com/trinaryouroboros/fi-web-dialer/blob/main/PRIVACY.md`
- **Support / Website URLs:**
  - Website: `https://github.com/trinaryouroboros/fi-web-dialer`
  - Support: `https://github.com/trinaryouroboros/fi-web-dialer/issues`

---

## 4. Store Assets

- **Store Logo (`300×300` PNG recommended, `128×128` minimum):**
  `store/edge/assets/edge-logo-300.png` *(clean 1:1 PNG generated from `src/assets/icon-master.png`)*
- **Screenshots (`1280×800`, up to 6):**
  Reuse `store/chrome/assets/screenshot-1-popup.png`, `screenshot-2-tel-interception.png`, and `screenshot-3-dialer-prefill.png`.
- **Promotional Tiles (`440×280`, optional):**
  Reuse `store/chrome/assets/promo-small-440x280.png`.

---

## 5. Privacy Info, Permissions & Certification Testing Notes

- **Remote code:** Declare **No** (all JS/HTML/CSS files are bundled locally and unminified).
- **Data collection:** Declare **No data collected** (matches [PRIVACY.md](../../PRIVACY.md)).
- **Permission justifications (`<all_urls>`, `world: "MAIN"`, `tabs`, `scripting`):**
  Copy directly from [../chrome/REVIEWER_NOTES.md](../chrome/REVIEWER_NOTES.md).
- **Notes for Certification:**
  Copy Section 4 (**Testing Instructions for Reviewers**) from [../chrome/REVIEWER_NOTES.md](../chrome/REVIEWER_NOTES.md), noting Edge's `edge://extensions` Details page has **Site access -> On all sites**.

Click **Submit for publish** once all sections turn green.
