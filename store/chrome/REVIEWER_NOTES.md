# Chrome Web Store Privacy Practices & Reviewer Notes

Copy and paste the sections below into the **Privacy practices** tab (and any **Testing instructions** / **Review notes** fields) on the Chrome Web Store Developer Dashboard.

---

## 1. Single Purpose Description

```text
Intercept clicked tel: links and accessible call triggers on web pages and send the normalized phone number locally to the user's Google Messages / Google Fi Web Calls tab, pre-filling the dialer input without auto-dialing.
```

---

## 2. Permission Justifications

### Host Permission (`<all_urls>`) + Content Scripts
```text
Required to attach capture-phase click listeners across any website users visit so standard tel: links, Shadow DOM tel: links, and accessible click-to-call elements (such as Google Search business phone triggers outside messages.google.com) are intercepted before the browser invokes an external OS dialer prompt. Only link href values or call-trigger attributes (aria-label containing "call" + >=7 digits, data-phone-number, data-tel, interactive data-number, d3ph) on clicked nodes are inspected locally; unrelated page text, inputs, cookies, and browsing activity are never read or transmitted.
```

### `world: "MAIN"` Script Justification (`content-main.js` / `shared/main-hook.js`)
```text
Installs a minimal, strictly scoped local hook for detached <a href="tel:">.click(), window.open("tel:..."), and <iframe src="tel:..."> so script-initiated tel: triggers can notify the isolated content script via a local CustomEvent. Non-tel URLs, page variables, cookies, and network traffic are completely untouched.
```

### `tabs` Permission
```text
Required to query open https://messages.google.com/fiwebcalls* and https://messages.google.com/web/calls* tabs (leaving active SMS /messages threads untouched), bring the target calls tab and window to focus, wait for initial load when opening a new calls tab, and pass the dialed number locally to the dialer content script.
```

### `scripting` Permission
```text
Required to inject the tel: interceptor into already-open http/https tabs upon extension installation or permission updates (so users do not need to reload existing tabs) and to inject content-dialer.js into an already-open Google Fi tab if the content script is not yet active.
```

---

## 3. Remote Code & Data Usage Declarations

- **Are you using remote code?**
  Select **No, I am not using remote code.** All JavaScript, HTML, and CSS live inside `dist/fi-web-dialer-chromium-v1.0.3.zip` as readable, unminified ES6+ source files matching the public repository (`https://github.com/trinaryouroboros/fi-web-dialer`).
- **Data Usage Checkboxes:**
  Leave **all** user-data collection boxes **unchecked** — Fi Web Dialer collects, stores, logs, sells, and transmits zero user data (`storage` permission is not requested).
- **Privacy Policy URL:**
  `https://github.com/trinaryouroboros/fi-web-dialer/blob/main/PRIVACY.md`
- **Certifications:** Check the User Data Policy / compliance certification boxes.

---

## 4. Testing Instructions for Reviewers

```text
1. Link & Call Trigger Interception (no Google Fi account required):
   - Open any http/https tab, or run this in the DevTools Console on any page:
     document.body.insertAdjacentHTML('beforeend', '<a href="tel:+1-555-867-5309">Test Fi Call</a>');
   - Confirm Site access is "On all sites" (click the Fi Web Dialer toolbar icon to see the green "Active" banner).
   - Click the link: Fi Web Dialer prevents the browser "Pick an app" OS dialog and opens https://messages.google.com/fiwebcalls in a new tab (or focuses an existing Fi calls tab).
   - On Google Search business listings, clicking accessible call triggers such as <span aria-label="Call Phone Number (631) 669-1055"> is also intercepted cleanly without opening the OS dialog.

2. Dialer Input Pre-fill (requires an active Google Fi account signed in at https://messages.google.com/fiwebcalls):
   - On messages.google.com/fiwebcalls/calls, shared/dialer-dom.js clicks "Make a call" if the dialpad is collapsed, waits via MutationObserver for the phone input ("Type a name or phone number" / input[type="tel"], piercing open Shadow DOM if present), populates the number via native HTMLInputElement.prototype setter, and dispatches composed input + change events.
   - By design, the extension never auto-clicks Call.

3. Build & Automated Tests:
   - Source repo: https://github.com/trinaryouroboros/fi-web-dialer
   - Running `npm test` runs unit tests plus real headless Chrome/Edge CDP E2E tests (`tests/chromium-e2e.test.mjs`).
```
