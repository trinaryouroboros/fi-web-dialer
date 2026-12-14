# Privacy Policy — Fi Web Dialer

**Effective Date:** December 14, 2026  
**Project Repository:** https://github.com/trinaryouroboros/fi-web-dialer

## Overview

Fi Web Dialer is an open-source browser extension that routes clicked `tel:` phone links into your local Google Messages / Google Fi Web Calls browser tab (`https://messages.google.com/fiwebcalls`).

## Data Collection & Transmission

Fi Web Dialer **does not collect, store, log, sell, or transmit** any personal, technical, browsing, or interaction data to the developer or any third party.

- **No analytics or telemetry:** The extension contains zero tracking scripts, crash reporters, or remote beacons.
- **No external servers:** All extension code runs 100% locally inside your browser.
- **Local-only phone number handling:** When you click a `tel:` link, the normalized phone number is passed strictly in memory inside your local browser session (`runtime.sendMessage` / `tabs.sendMessage` or the local extension page `dial.html?tel=...`) directly to your own `https://messages.google.com/fiwebcalls` tab. The extension never persists phone numbers to disk (`storage`) or sends them anywhere else, and never places calls automatically without your confirmation.

## Permissions Used

- **`<all_urls>` (host permissions & content scripts):** Required solely to listen for clicks on `tel:` links across arbitrary websites and normalize the number before Firefox launches an external OS application.
- **`tabs`:** Required to locate an existing Google Fi Web Calls tab (without disturbing open SMS conversations), bring it into focus, or open `https://messages.google.com/fiwebcalls`.
- **`scripting`:** Required to inject the link interceptor into already-open tabs after installation and inject the dialer helper into an existing Google Fi tab if needed.

## Third-Party Services

When the extension opens or populates `https://messages.google.com/fiwebcalls`, your interaction with that website is governed by Google's Privacy Policy and Google Fi Terms of Service. Fi Web Dialer is an independent open-source project and is not affiliated with Google LLC.

## Contact

Questions or privacy concerns can be reported via GitHub Issues:  
https://github.com/trinaryouroboros/fi-web-dialer/issues
