# Mozilla Add-ons (AMO) Store Listing Copy

Use the fields below when submitting **Fi Web Dialer** at `https://addons.mozilla.org/developers/`.

## Basic Information

- **Add-on Name:** `Fi Web Dialer`
- **Add-on URL Slug:** `fi-web-dialer`
- **Summary** *(119 / 250 characters)*:
  `Intercepts tel: links and sends phone numbers straight to your Google Fi / Google Messages web calls tab, ready to call.`
- **Categories:** `Tabs`, `Other` (or `Communication` / `Productivity` if available)
- **License:** `MIT License`
- **Homepage:** `https://github.com/trinaryouroboros/fi-web-dialer`
- **Support Website:** `https://github.com/trinaryouroboros/fi-web-dialer/issues`

## Description

Click any `tel:` phone number link on the web and send it straight to your Google Fi / Google Messages Web Calls tab (`messages.google.com/fiwebcalls`) instead of launching an external desktop app.

**Key Features**
- **Instant `tel:` interception:** Catches standard `tel:` links, Shadow DOM links, Google Search call buttons (`Call Phone Number ...`), and script-triggered `tel:` calls (`detached a.click()`, `window.open("tel:...")`, `iframe.src`).
- **Preserves active SMS chats:** Reuses and focuses an open `/fiwebcalls/calls` or `/web/calls` tab without clobbering active text message drafts; opens a new calls tab when needed.
- **Prepares the dialer safely:** Automatically clicks **Make a call** if needed and fills the phone number into the dialer input field—never auto-dials without your confirmation.
- **Built-in Firefox protocol handler fallback:** Registers **Fi Web Dialer** (`tel`) so script redirects (such as Google Search results) can also route straight to Fi Web Calls.
- **Zero data collection:** Runs 100% locally in your browser with no telemetry, tracking, or external servers.

**Quick Setup**
1. Sign in to Google Fi at `https://messages.google.com/fiwebcalls`.
2. In Firefox **Settings -> General -> Applications**, set `tel` to **Use Fi Web Dialer** (handles sites that trigger `tel:` via `window.location` redirects).

**Disclaimer**
Fi Web Dialer is an independent, open-source utility licensed under the MIT License and is not affiliated with, endorsed by, or sponsored by Google LLC or Google Fi.

## Privacy Policy

- **Hosted URL (after pushing to GitHub):**
  `https://github.com/trinaryouroboros/fi-web-dialer/blob/main/PRIVACY.md`
- **Inline text:** Copy directly from [../../PRIVACY.md](../../PRIVACY.md).

## Upload & Assets

- **Package Archive:** `dist/fi-web-dialer-firefox-v1.0.2.zip` (generated via `npm run package:firefox`)
- **Requires separate source code upload?** **No** — all files inside the `.zip` are unminified, readable ES6+ vanilla JavaScript.
- **Store Icon (`128x128` or `512x512`):** `store/amo/assets/amo-icon-128.png` (or `store/amo/assets/amo-icon-512.png`)
- **Screenshots (`1280x800`):**
  1. `store/amo/assets/screenshot-1-popup.png` — Toolbar popup status, quick setup, and troubleshooting guide.
  2. `store/amo/assets/screenshot-2-tel-interception.png` — Clicking a `tel:` link intercepts it and opens/focuses Fi Web Calls.
  3. `store/amo/assets/screenshot-3-dialer-prefill.png` — Automatically clicks **Make a call** and enters the formatted number without auto-dialing.
