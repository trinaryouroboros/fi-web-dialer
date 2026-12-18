# Notes for AMO Reviewers

Copy and paste the section below into the **Notes for Reviewers** field on `addons.mozilla.org`.

---

Thank you for reviewing Fi Web Dialer!

## 1. Source Code & Build Transparency
- Every `.js` file inside the submitted archive is unminified, human-readable ES6+ vanilla JavaScript (no transpiler, bundler, or obfuscation is used).
- The public repository (`https://github.com/trinaryouroboros/fi-web-dialer`) holds browser-agnostic modules in `src/shared/`, Firefox entrypoints in `src/targets/firefox/`, and a simple file-copy packager in `scripts/build.mjs` that copies those exact files into `dist/firefox/`.

## 2. Permission & Script Justification
- `<all_urls>` (`host_permissions` & `content_scripts`): Required to intercept user clicks on `tel:` links and accessible click-to-call triggers (such as Google Search `<span aria-label="Call Phone Number ...">` / `[data-dtype="d3ph"]` / `[data-phone-number]` outside `messages.google.com`, ignoring editable inputs and non-dial actions) across any website via capture-phase listeners (`shared/interceptor.js` + `shared/phone.js`) before Firefox triggers an OS protocol dialog.
- `world: "MAIN"` (`shared/main-hook.js` + `content-main.js`): Minimal, strictly scoped hook for `HTMLAnchorElement.prototype.click` (only when `!this.isConnected` and `href` starts with `tel:`), `window.open` (only when URL starts with `tel:`), and `HTMLIFrameElement.prototype.src` setter (only when value starts with `tel:`). Many modern sites/frameworks invoke `tel:` programmatically via detached anchor `.click()` or `window.open()` after analytics pings; this hook simply dispatches a cancelable `fi-web-dialer:tel-request` CustomEvent to the isolated content script, which normalizes the phone number and forwards `DIAL_NUMBER` to `background.js`. No page secrets, cookies, or non-`tel:` traffic are read or modified.
- `tabs`: Queries open `messages.google.com/fiwebcalls*` and `messages.google.com/web/calls*` tabs (leaving active `/messages` SMS threads untouched), brings the target tab/window to the foreground, waits for load completion, and opens `https://messages.google.com/fiwebcalls` if no calls tab is open.
- `scripting`: Injects the content scripts into already-open `http`/`https` tabs when `<all_urls>` permission is enabled so users do not have to reload open tabs, and injects `content-dialer.js` if an existing Google Fi tab was open prior to installation.
- `protocol_handlers` (`tel` -> `dial.html?tel=%s`): Registers Fi Web Dialer as an optional Firefox `tel` handler so sites using `window.location.href = "tel:..."` redirects can also be routed to Fi Web Calls if the user selects **Use Fi Web Dialer** in Firefox Settings -> General -> Applications.

## 3. How to Test
1. **Link Interception (no Google Fi login needed):**
   - Open any webpage containing a `tel:` link (or run `document.body.insertAdjacentHTML('beforeend', '<a href="tel:+1-555-867-5309">Test Call</a>')` in the DevTools Console).
   - Ensure `<all_urls>` host access is enabled (click the Fi Web Dialer toolbar button to verify the green "Active" status).
   - Click the `tel:` link: the extension prevents the external OS dialer prompt and opens `https://messages.google.com/fiwebcalls` in a new tab (or focuses an existing one).
2. **Dialer Input Pre-fill (requires an active Google Fi account signed in at `https://messages.google.com/fiwebcalls`):**
   - On `https://messages.google.com/fiwebcalls/calls`, `shared/dialer-dom.js` clicks the **Make a call** button (if the dialer input is not already mounted), waits via `MutationObserver` for the phone input (`Type a name or phone number` / `input[type="tel"]`, piercing open Shadow DOM if present), sets the value using the native `HTMLInputElement.prototype` setter, and dispatches composed `input` + `change` events.
   - By design, the extension never auto-clicks Call—the user decides whether to place the call.
3. **Automated Tests in Repository:**
   - Running `npm test` executes unit tests and a real headless Firefox Marionette integration test (`tests/firefox-e2e.test.mjs`) verifying temporary add-on installation, light/Shadow DOM + programmatic `tel:` interception, and Shadow DOM `Make a call` -> input injection.
