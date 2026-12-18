# Privacy Policy — Fi Web Dialer

**Effective Date:** December 17, 2026  
**Project Repository:** https://github.com/trinaryouroboros/fi-web-dialer

## Overview

Fi Web Dialer is an open-source, Manifest V3 browser extension for Mozilla Firefox and Chromium-family browsers (Google Chrome, Microsoft Edge, Brave) that routes clicked `tel:` links and supported click-to-call triggers into your local Google Messages / Google Fi Web Calls browser tab (`https://messages.google.com/fiwebcalls`).

## Data Collection & Transmission

Fi Web Dialer **does not collect, store, log, sell, or transmit** any personal, technical, browsing, or interaction data to the developer or any third party.

- **No analytics or telemetry:** The extension contains zero tracking scripts, crash reporters, or remote beacons.
- **No external servers or remote code:** All extension code is bundled locally inside the extension package and runs 100% locally inside your browser.
- **Local-only phone number handling:** When you click a `tel:` link or call trigger, the normalized phone number is passed strictly in memory within your local browser session (`runtime.sendMessage` / `tabs.sendMessage`, or Firefox's local extension page `dial.html?tel=%s`) directly to your own `https://messages.google.com/fiwebcalls` tab. The extension never persists phone numbers to disk (`storage`), never reads browsing history, and never places calls automatically without your confirmation.

## Permissions & Scripts Used

- **`<all_urls>` (host permissions & `content_scripts`):** Required solely to listen in the capture phase for clicks on `tel:` links, Shadow DOM links, and accessible click-to-call triggers (such as Google Search business phone buttons outside `messages.google.com`, excluding editable inputs and non-dial actions) before your browser launches an external OS dialer prompt. Unrelated page text, form values, cookies, and browsing activity are ignored and never collected.
- **`world: "MAIN"` local script (`shared/main-hook.js`):** A strictly scoped local hook for detached `<a href="tel:">.click()`, `window.open("tel:...")`, and `<iframe src="tel:...">` so script-initiated `tel:` calls dispatch an in-page `CustomEvent` to the extension's isolated interceptor. Non-`tel:` traffic is left untouched.
- **`tabs`:** Required to locate an existing Google Fi Web Calls tab (`/fiwebcalls` or `/web/calls`) without disturbing active SMS message threads, bring that window/tab into focus, or open `https://messages.google.com/fiwebcalls`.
- **`scripting`:** Required to inject the link interceptor into already-open `http`/`https` tabs after installation or permission grant (avoiding manual tab reloads) and inject the dialer helper into an existing Google Fi tab if needed.

## Third-Party Services

When the extension opens or populates `https://messages.google.com/fiwebcalls`, your interaction with that website is governed by Google's Privacy Policy and Google Fi Terms of Service. Fi Web Dialer is an independent open-source project licensed under the MIT License and is not affiliated with, endorsed by, or sponsored by Google LLC.

## Contact

Questions or privacy concerns can be reported via GitHub Issues:  
https://github.com/trinaryouroboros/fi-web-dialer/issues
