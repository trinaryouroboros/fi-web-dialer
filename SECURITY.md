# Security Policy — Fi Web Dialer

## Security & Privacy Architecture

**Fi Web Dialer** follows strict store review and least-privilege engineering rules across Mozilla Firefox, Google Chrome, Microsoft Edge, and Brave:

- **Zero remote code:** Every script, stylesheet, and HTML page runs 100% locally from the signed/verified extension package.
- **Zero telemetry or persistence:** No external servers are contacted by extension scripts, and `storage` permission is never requested or used.
- **Strictly scoped `tel:` handling:** `shared/main-hook.js` (`world: "MAIN"`) intercepts only `tel:` calls (`detached a.click()`, `window.open("tel:...")`, `iframe.src = "tel:..."`). `shared/phone.js` ignores editable fields (`input`, `textarea`, `select`, `contenteditable="true"`), non-dial actions, and `messages.google.com` buttons.
- **No auto-dialing:** `shared/dialer-dom.js` clicks **Make a call** and populates the dialer input without ever clicking the final **Call** button automatically.

## Reporting a Vulnerability

If you discover a security issue (for example, an unintended `world: "MAIN"` page interaction, phone-number parsing flaw, privilege escalation across origins, or dialer DOM injection issue):

1. **Please do not disclose unpatched vulnerabilities in public issues or store reviews.**
2. Use GitHub's private **Security Advisories** feature at:
   https://github.com/trinaryouroboros/fi-web-dialer/security/advisories/new
3. Include reproduction steps, browser/version affected (Firefox, Chrome, Edge, or Brave), extension version, and a minimal HTML snippet if applicable.

We aim to acknowledge reports within **72 hours** and ship verified fixes promptly across both Firefox and Chromium release channels.
