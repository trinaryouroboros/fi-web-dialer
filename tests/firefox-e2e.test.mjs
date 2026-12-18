import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { buildTarget, DEFAULT_REPO_ROOT } from "../scripts/build.mjs";

function findFirefoxBinary() {
  const candidates = [
    process.env.FIREFOX_BIN,
    "C:\\Program Files\\Mozilla Firefox\\firefox.exe",
    "C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe",
    "/Applications/Firefox.app/Contents/MacOS/firefox",
    "/usr/bin/firefox"
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  const probe = spawnSync(process.platform === "win32" ? "where" : "which", ["firefox"], {
    encoding: "utf8"
  });
  if (probe.status === 0 && probe.stdout.trim()) {
    return probe.stdout.trim().split(/\r?\n/)[0];
  }
  return null;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

class MarionetteClient {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.nextMsgId = 1;
    this.waiters = [];

    socket.on("data", (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.#drainFrames();
    });
    socket.on("error", (err) => {
      while (this.waiters.length) {
        this.waiters.shift().reject(err);
      }
    });
    socket.on("close", () => {
      while (this.waiters.length) {
        this.waiters.shift().reject(new Error("Marionette socket closed"));
      }
    });
  }

  #drainFrames() {
    while (true) {
      const colonIdx = this.buffer.indexOf(0x3a); // ':'
      if (colonIdx === -1) return;
      const len = Number.parseInt(this.buffer.subarray(0, colonIdx).toString("ascii"), 10);
      const bodyStart = colonIdx + 1;
      if (this.buffer.length < bodyStart + len) return;

      const jsonStr = this.buffer.subarray(bodyStart, bodyStart + len).toString("utf8");
      this.buffer = this.buffer.subarray(bodyStart + len);
      const msg = JSON.parse(jsonStr);
      if (this.waiters.length > 0) {
        this.waiters.shift().resolve(msg);
      }
    }
  }

  #nextMessage() {
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
  }

  static async connect(port, proc) {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      if (proc.exitCode !== null) {
        throw new Error(`Firefox exited early with code ${proc.exitCode}`);
      }
      try {
        const socket = await new Promise((resolve, reject) => {
          const s = net.createConnection({ host: "127.0.0.1", port }, () => resolve(s));
          s.on("error", reject);
        });
        const client = new MarionetteClient(socket);
        await client.#nextMessage(); // server hello
        return client;
      } catch {
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    throw new Error("Timed out connecting to Firefox Marionette");
  }

  async command(name, params = {}) {
    const id = this.nextMsgId++;
    const payload = Buffer.from(JSON.stringify([0, id, name, params]), "utf8");
    const frame = Buffer.concat([Buffer.from(`${payload.length}:`, "ascii"), payload]);
    this.socket.write(frame);

    while (true) {
      const resp = await this.#nextMessage();
      if (Array.isArray(resp) && resp[0] === 1 && resp[1] === id) {
        if (resp[2]) {
          throw new Error(`Marionette error for ${name}: ${JSON.stringify(resp[2])}`);
        }
        return resp[3];
      }
    }
  }

  close() {
    this.socket.destroy();
  }
}

async function waitForHandleCount(client, expectedCount, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const handles = await client.command("WebDriver:GetWindowHandles");
    if (handles.length >= expectedCount) {
      return handles;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${expectedCount} window handles`);
}

async function waitForCurrentUrlMatch(client, regex, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let lastUrl = "";
  while (Date.now() < deadline) {
    const res = await client.command("WebDriver:GetCurrentURL");
    lastUrl = res.value || "";
    if (regex.test(lastUrl)) {
      return lastUrl;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for URL matching ${regex}; last URL was "${lastUrl}"`);
}

function startFixtureServer() {
  const pageHtml = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Tel Link Fixture</title></head>
<body>
  <a id="call-link" href="tel:+1-555-867-5309"><span>Call Support</span></a>
  <span id="gsearch-span" role="button" tabindex="0" aria-label="Call Phone Number (631) 669-1055">(631) 669-1055</span>
  <div id="shadow-host"></div>
  <script>
    window.__gsearchFallbackRan = 0;
    document.getElementById("gsearch-span").addEventListener("click", () => {
      window.__gsearchFallbackRan += 1;
    });
    const host = document.getElementById("shadow-host");
    const shadow = host.attachShadow({ mode: "open" });
    const a = document.createElement("a");
    a.id = "shadow-call";
    a.href = "tel:5551234567;ext=42";
    a.textContent = "Shadow Call";
    shadow.appendChild(a);
  </script>
</body>
</html>`;

  const dialerMockHtml = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Dialer Shadow DOM Fixture</title></head>
<body>
  <div id="app"></div>
  <script>
    setTimeout(() => {
      const app = document.getElementById("app");
      const outer = document.createElement("mws-web-calls");
      const outerShadow = outer.attachShadow({ mode: "open" });

      // Decoy top-right Google Account link whose continue param ends in /fiwebcalls/calls
      const banner = document.createElement("div");
      banner.setAttribute("role", "banner");
      const profileLink = document.createElement("a");
      profileLink.id = "profile-link";
      profileLink.href = "https://accounts.google.com/SignOutOptions?hl=en&continue=https://messages.google.com/fiwebcalls/calls";
      profileLink.setAttribute("aria-label", "Google Account: Test User");
      profileLink.textContent = "T";
      window.__profileClicked = 0;
      profileLink.addEventListener("click", (e) => {
        e.preventDefault();
        window.__profileClicked += 1;
      });
      banner.appendChild(profileLink);
      app.appendChild(banner);

      // Match real Google Fi /fiwebcalls/calls flow: initially shows "Make a call" button with icon
      const makeCallBtn = document.createElement("button");
      makeCallBtn.id = "make-call";
      const matIcon = document.createElement("mat-icon");
      matIcon.setAttribute("aria-hidden", "true");
      matIcon.textContent = "call";
      const btnText = document.createElement("span");
      btnText.textContent = "Make a call";
      makeCallBtn.appendChild(matIcon);
      makeCallBtn.appendChild(btnText);
      outerShadow.appendChild(makeCallBtn);
      app.appendChild(outer);

      makeCallBtn.addEventListener("click", () => {
        setTimeout(() => {
          const dialpad = document.createElement("mws-web-calls-dialpad");
          const innerShadow = dialpad.attachShadow({ mode: "open" });

          const input = document.createElement("input");
          input.type = "text";
          input.placeholder = "Type a name or phone number";

          const btn = document.createElement("button");
          btn.id = "call-btn";
          btn.disabled = true;
          btn.textContent = "Call";

          window.__dialerEvents = [];
          input.addEventListener("input", (e) => {
            window.__dialerEvents.push({
              type: e.type,
              bubbles: e.bubbles,
              composed: e.composed,
              isInputEvent: e instanceof InputEvent,
              value: input.value
            });
            btn.disabled = !input.value.trim();
          });
          input.addEventListener("change", (e) => {
            window.__dialerEvents.push({
              type: e.type,
              bubbles: e.bubbles,
              composed: e.composed,
              value: input.value
            });
          });

          innerShadow.appendChild(input);
          innerShadow.appendChild(btn);
          outerShadow.appendChild(dialpad);
        }, 120);
      });
    }, 100);
  </script>
</body>
</html>`;

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.url === "/page.html") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(pageHtml);
      } else if (req.url === "/dialer-mock.html") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(dialerMockHtml);
      } else {
        res.writeHead(404);
        res.end("Not found");
      }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test("Firefox E2E: installs extension, intercepts light/shadow tel links, and drives Shadow DOM dialer", async (t) => {
  const firefoxBin = findFirefoxBinary();
  if (!firefoxBin) {
    t.skip("Mozilla Firefox binary not found on host");
    return;
  }

  const built = buildTarget("firefox", DEFAULT_REPO_ROOT);
  const { server, baseUrl } = await startFixtureServer();
  const port = await getFreePort();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "fi-dialer-ff-e2e-"));
  fs.writeFileSync(
    path.join(profileDir, "user.js"),
    `user_pref("marionette.port", ${port});\nuser_pref("marionette.enabled", true);\n`
  );

  const proc = spawn(
    firefoxBin,
    ["-headless", "-no-remote", "-profile", profileDir, "--marionette"],
    { stdio: "ignore" }
  );

  let client = null;
  try {
    client = await MarionetteClient.connect(port, proc);
    await client.command("WebDriver:NewSession", { pageLoadStrategy: "eager" });

    // 1. Install built Firefox MV3 extension as a temporary add-on
    const installRes = await client.command("Addon:Install", {
      path: built.distDir,
      temporary: true
    });
    assert.equal(installRes.value, "fi-web-dialer@trinaryouroboros.dev");

    // 2. Test tel: click interception on light DOM + Shadow DOM
    await client.command("WebDriver:Navigate", { url: `${baseUrl}/page.html` });
    const [originalHandle] = await client.command("WebDriver:GetWindowHandles");

    // Verify modified click (Ctrl+Click) is NOT prevented by interceptor
    const ctrlPrevented = await client.command("WebDriver:ExecuteScript", {
      script: `
        const link = document.getElementById("call-link");
        const ev = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ctrlKey: true });
        return !link.dispatchEvent(ev);
      `,
      args: []
    });
    assert.equal(ctrlPrevented.value, false);

    // Click nested span inside light-DOM <a href="tel:+1-555-867-5309">
    const spanEl = await client.command("WebDriver:FindElement", {
      using: "css selector",
      value: "#call-link span"
    });
    await client.command("WebDriver:ElementClick", { id: spanEl.value["element-6066-11e4-a52e-4f735466cecf"] });

    const handlesAfterLight = await waitForHandleCount(client, 2);
    const newHandleLight = handlesAfterLight.find((h) => h !== originalHandle);
    assert.ok(newHandleLight, "Expected background script to open a new fiwebcalls tab");

    await client.command("WebDriver:SwitchToWindow", { handle: newHandleLight });
    const lightTabUrl = await waitForCurrentUrlMatch(client, /^https:\/\/messages\.google\.com\/fiwebcalls/);
    assert.match(lightTabUrl, /^https:\/\/messages\.google\.com\/fiwebcalls/);

    await client.command("WebDriver:CloseWindow");
    await client.command("WebDriver:SwitchToWindow", { handle: originalHandle });

    // Click Shadow DOM <a href="tel:5551234567;ext=42">
    await client.command("WebDriver:ExecuteScript", {
      script: `
        const host = document.getElementById("shadow-host");
        const link = host.shadowRoot.getElementById("shadow-call");
        link.click();
      `,
      args: []
    });

    const handlesAfterShadow = await waitForHandleCount(client, 2);
    const newHandleShadow = handlesAfterShadow.find((h) => h !== originalHandle);
    assert.ok(newHandleShadow, "Expected Shadow DOM tel link click to open fiwebcalls tab");

    await client.command("WebDriver:SwitchToWindow", { handle: newHandleShadow });
    const shadowTabUrl = await waitForCurrentUrlMatch(client, /^https:\/\/messages\.google\.com\/fiwebcalls/);
    assert.match(shadowTabUrl, /^https:\/\/messages\.google\.com\/fiwebcalls/);

    await client.command("WebDriver:CloseWindow");
    await client.command("WebDriver:SwitchToWindow", { handle: originalHandle });

    // Programmatic detached a.click() (used by Google Search / jsaction frameworks)
    await client.command("WebDriver:ExecuteScript", {
      script: `
        const a = document.createElement("a");
        a.href = "tel:+15554443333";
        a.click();
      `,
      args: []
    });
    const handlesAfterDetached = await waitForHandleCount(client, 2);
    const newHandleDetached = handlesAfterDetached.find((h) => h !== originalHandle);
    assert.ok(newHandleDetached, "Expected detached a.click() tel link to open fiwebcalls tab");
    await client.command("WebDriver:SwitchToWindow", { handle: newHandleDetached });
    const detachedUrl = await waitForCurrentUrlMatch(client, /^https:\/\/messages\.google\.com\/fiwebcalls/);
    assert.match(detachedUrl, /^https:\/\/messages\.google\.com\/fiwebcalls/);
    await client.command("WebDriver:CloseWindow");
    await client.command("WebDriver:SwitchToWindow", { handle: originalHandle });

    // Programmatic window.open("tel:...")
    await client.command("WebDriver:ExecuteScript", {
      script: `window.open("tel:+1-555-222-3333");`,
      args: []
    });
    const handlesAfterOpen = await waitForHandleCount(client, 2);
    const newHandleOpen = handlesAfterOpen.find((h) => h !== originalHandle);
    assert.ok(newHandleOpen, "Expected window.open(tel:) to open fiwebcalls tab");
    await client.command("WebDriver:SwitchToWindow", { handle: newHandleOpen });
    const openUrl = await waitForCurrentUrlMatch(client, /^https:\/\/messages\.google\.com\/fiwebcalls/);
    assert.match(openUrl, /^https:\/\/messages\.google\.com\/fiwebcalls/);
    await client.command("WebDriver:CloseWindow");
    await client.command("WebDriver:SwitchToWindow", { handle: originalHandle });

    // Programmatic <iframe src="tel:...">
    await client.command("WebDriver:ExecuteScript", {
      script: `
        const iframe = document.createElement("iframe");
        iframe.src = "tel:5558889999";
      `,
      args: []
    });
    const handlesAfterIframe = await waitForHandleCount(client, 2);
    const newHandleIframe = handlesAfterIframe.find((h) => h !== originalHandle);
    assert.ok(newHandleIframe, "Expected iframe.src = tel: to open fiwebcalls tab");
    await client.command("WebDriver:SwitchToWindow", { handle: newHandleIframe });
    const iframeUrl = await waitForCurrentUrlMatch(client, /^https:\/\/messages\.google\.com\/fiwebcalls/);
    assert.match(iframeUrl, /^https:\/\/messages\.google\.com\/fiwebcalls/);
    await client.command("WebDriver:CloseWindow");
    await client.command("WebDriver:SwitchToWindow", { handle: originalHandle });

    // Google Search-style <span aria-label="Call Phone Number (631) 669-1055">
    await client.command("WebDriver:ExecuteScript", {
      script: `document.getElementById("gsearch-span").click();`,
      args: []
    });
    const handlesAfterGsearch = await waitForHandleCount(client, 2);
    const newHandleGsearch = handlesAfterGsearch.find((h) => h !== originalHandle);
    assert.ok(newHandleGsearch, "Expected Google Search Call Phone Number span click to open fiwebcalls tab");
    const fallbackRan = await client.command("WebDriver:ExecuteScript", {
      script: `return window.__gsearchFallbackRan;`,
      args: []
    });
    assert.equal(fallbackRan.value, 0);
    await client.command("WebDriver:SwitchToWindow", { handle: newHandleGsearch });
    const gsearchUrl = await waitForCurrentUrlMatch(client, /^https:\/\/messages\.google\.com\/fiwebcalls/);
    assert.match(gsearchUrl, /^https:\/\/messages\.google\.com\/fiwebcalls/);
    await client.command("WebDriver:CloseWindow");
    await client.command("WebDriver:SwitchToWindow", { handle: originalHandle });

    // 3. Test real Gecko Shadow DOM + MutationObserver + native setter via shared dialer-dom.js
    const dialerDomSource = fs.readFileSync(
      path.join(DEFAULT_REPO_ROOT, "src", "shared", "dialer-dom.js"),
      "utf8"
    );
    await client.command("WebDriver:Navigate", { url: `${baseUrl}/dialer-mock.html` });
    const dialerResult = await client.command("WebDriver:ExecuteAsyncScript", {
      script: `
        const resolve = arguments[arguments.length - 1];
        ${dialerDomSource}
        globalThis.FiWebDialer.waitForDialerInput({ document, timeoutMs: 5000 })
          .then((inputEl) => {
            globalThis.FiWebDialer.setFrameworkInputValue(inputEl, "+15558675309");
            const outer = document.querySelector("mws-web-calls");
            const dialpad = outer.shadowRoot.querySelector("mws-web-calls-dialpad");
            const btn = dialpad.shadowRoot.getElementById("call-btn");
            resolve({
              ok: true,
              inputValue: inputEl.value,
              buttonDisabled: btn.disabled,
              profileClicked: window.__profileClicked,
              events: window.__dialerEvents
            });
          })
          .catch((err) => resolve({ ok: false, error: err.message }));
      `,
      args: []
    });

    assert.equal(dialerResult.value.ok, true, dialerResult.value.error);
    assert.equal(dialerResult.value.profileClicked, 0);
    assert.equal(dialerResult.value.inputValue, "+15558675309");
    assert.equal(dialerResult.value.buttonDisabled, false);
    assert.equal(dialerResult.value.events[0].type, "input");
    assert.equal(dialerResult.value.events[0].bubbles, true);
    assert.equal(dialerResult.value.events[0].composed, true);
    assert.equal(dialerResult.value.events[0].isInputEvent, true);
    assert.equal(dialerResult.value.events[1].type, "change");

    await client.command("WebDriver:DeleteSession");
  } finally {
    if (client) client.close();
    if (proc.exitCode === null) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 3000);
        proc.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
        proc.kill();
      });
    }
    await new Promise((r) => server.close(r));
    try {
      fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch {
      // Ignore transient Windows file-handle lock on temp profile cleanup
    }
  }
});
