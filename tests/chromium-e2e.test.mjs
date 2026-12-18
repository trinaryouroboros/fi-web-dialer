import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { buildTarget, DEFAULT_REPO_ROOT } from "../scripts/build.mjs";

function findChromiumBinary() {
  const candidates = [
    process.env.CHROMIUM_BIN,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge"
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  for (const cmd of ["google-chrome", "chromium", "msedge", "brave"]) {
    const probe = spawnSync(process.platform === "win32" ? "where" : "which", [cmd], {
      encoding: "utf8"
    });
    if (probe.status === 0 && probe.stdout.trim()) {
      return probe.stdout.trim().split(/\r?\n/)[0];
    }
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

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();

    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          reject(new Error(`CDP ${msg.error.message || JSON.stringify(msg.error)}`));
        } else {
          resolve(msg.result);
        }
      }
    });
  }

  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", (err) => reject(err?.error || new Error("CDP WebSocket error")), {
        once: true
      });
    });
    return new CdpClient(ws);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    this.ws.close();
  }
}

async function fetchTargets(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`);
  return res.json();
}

async function fetchVersion(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/version`);
  return res.json();
}

async function waitForExtensionAndPage(port, proc, extensionPath, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let loadedExtensionId = null;
  let loadAttempted = false;

  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`Chromium exited early with code ${proc.exitCode}`);
    }
    try {
      if (!loadAttempted) {
        const versionInfo = await fetchVersion(port);
        if (versionInfo?.webSocketDebuggerUrl) {
          loadAttempted = true;
          const browserCdp = await CdpClient.connect(versionInfo.webSocketDebuggerUrl);
          try {
            const loaded = await browserCdp.send("Extensions.loadUnpacked", { path: extensionPath });
            loadedExtensionId = loaded?.id || null;
          } catch {
            // Older Chromium binaries without Extensions.loadUnpacked rely on --load-extension
          } finally {
            browserCdp.close();
          }
        }
      }

      const targets = await fetchTargets(port);
      const sw = targets.find((t) => {
        if (t.type !== "service_worker") return false;
        const url = String(t.url || "");
        if (loadedExtensionId) {
          return url === `chrome-extension://${loadedExtensionId}/background.js`;
        }
        return (
          url.startsWith("chrome-extension://") &&
          url.endsWith("/background.js") &&
          !url.startsWith("chrome-extension://admccjkmockfdflocgggjfgdacdodkdf/")
        );
      });
      const page = targets.find(
        (t) =>
          t.type === "page" &&
          !/^(chrome|edge):\/\//i.test(String(t.url || "")) &&
          Boolean(t.webSocketDebuggerUrl)
      );
      if (sw && page) {
        return { targets, page };
      }
    } catch {
      // Wait for CDP HTTP port to open
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("Timed out waiting for Chromium CDP & extension service worker");
}

async function waitForFiCallsTab(port, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const targets = await fetchTargets(port);
    const fiTab = targets.find(
      (t) =>
        t.type === "page" &&
        /^https:\/\/messages\.google\.com\/fiwebcalls/.test(t.url || "")
    );
    if (fiTab) {
      return fiTab;
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error("Timed out waiting for Chromium extension to open fiwebcalls tab");
}

async function closeTarget(port, targetId) {
  await fetch(`http://127.0.0.1:${port}/json/close/${targetId}`).catch(() => {});
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const targets = await fetchTargets(port);
    if (!targets.some((t) => t.id === targetId)) return;
    await new Promise((r) => setTimeout(r, 80));
  }
}

function startFixtureServer() {
  const pageHtml = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Chromium Tel Fixture</title></head>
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
<head><meta charset="utf-8"><title>Chromium Dialer Fixture</title></head>
<body>
  <div id="app"></div>
  <script>
    setTimeout(() => {
      const app = document.getElementById("app");
      const outer = document.createElement("mws-web-calls");
      const outerShadow = outer.attachShadow({ mode: "open" });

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
        }, 100);
      });
    }, 80);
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

test("Chromium E2E: loads unpacked MV3 extension, intercepts tel links, and drives Shadow DOM dialer", async (t) => {
  const chromiumBin = findChromiumBinary();
  if (!chromiumBin) {
    t.skip("No Chromium/Chrome/Edge/Brave binary found on host");
    return;
  }

  const built = buildTarget("chromium", DEFAULT_REPO_ROOT);
  const { server, baseUrl } = await startFixtureServer();
  const port = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "fi-dialer-cr-e2e-"));

  const proc = spawn(
    chromiumBin,
    [
      "--headless=new",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      "--enable-unsafe-extension-debugging",
      `--load-extension=${built.distDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "about:blank"
    ],
    { stdio: "ignore" }
  );

  let cdp = null;
  try {
    const { page } = await waitForExtensionAndPage(port, proc, built.distDir);
    cdp = await CdpClient.connect(page.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    const navDone = async (url) => {
      await cdp.send("Page.navigate", { url });
      for (let i = 0; i < 40; i += 1) {
        const res = await cdp.send("Runtime.evaluate", {
          expression: `({ ready: document.readyState, href: location.href })`,
          returnByValue: true
        });
        if (res.result.value?.ready === "complete" && res.result.value?.href === url) return;
        await new Promise((r) => setTimeout(r, 100));
      }
    };

    await navDone(`${baseUrl}/page.html`);
    await new Promise((r) => setTimeout(r, 250));

    // Ctrl+Click must NOT be prevented
    const ctrlRes = await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const link = document.getElementById("call-link");
        const ev = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ctrlKey: true });
        return !link.dispatchEvent(ev);
      })()`,
      returnByValue: true
    });
    assert.equal(ctrlRes.result.value, false);

    // 1. Real trusted mouse click on nested span inside light DOM tel link
    const boxRes = await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const r = document.querySelector("#call-link span").getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`,
      returnByValue: true
    });
    const { x, y } = boxRes.result.value;
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });

    const lightFiTab = await waitForFiCallsTab(port);
    assert.match(lightFiTab.url, /^https:\/\/messages\.google\.com\/fiwebcalls/);
    await closeTarget(port, lightFiTab.id);

    // 2. Shadow DOM tel link click
    await cdp.send("Runtime.evaluate", {
      expression: `document.getElementById("shadow-host").shadowRoot.getElementById("shadow-call").click();`
    });
    const shadowFiTab = await waitForFiCallsTab(port);
    assert.match(shadowFiTab.url, /^https:\/\/messages\.google\.com\/fiwebcalls/);
    await closeTarget(port, shadowFiTab.id);

    // 3. Programmatic detached a.click()
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const a = document.createElement("a");
        a.href = "tel:+15554443333";
        a.click();
      })()`
    });
    const detachedFiTab = await waitForFiCallsTab(port);
    assert.match(detachedFiTab.url, /^https:\/\/messages\.google\.com\/fiwebcalls/);
    await closeTarget(port, detachedFiTab.id);

    // 4. Programmatic window.open("tel:...")
    await cdp.send("Runtime.evaluate", {
      expression: `window.open("tel:+1-555-222-3333");`
    });
    const openFiTab = await waitForFiCallsTab(port);
    assert.match(openFiTab.url, /^https:\/\/messages\.google\.com\/fiwebcalls/);
    await closeTarget(port, openFiTab.id);

    // 5. Programmatic <iframe src="tel:...">
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const f = document.createElement("iframe");
        f.src = "tel:5558889999";
      })()`
    });
    const iframeFiTab = await waitForFiCallsTab(port);
    assert.match(iframeFiTab.url, /^https:\/\/messages\.google\.com\/fiwebcalls/);
    await closeTarget(port, iframeFiTab.id);

    // 5b. Google Search-style <span aria-label="Call Phone Number (631) 669-1055">
    await cdp.send("Runtime.evaluate", {
      expression: `document.getElementById("gsearch-span").click();`
    });
    const gsearchFiTab = await waitForFiCallsTab(port);
    assert.match(gsearchFiTab.url, /^https:\/\/messages\.google\.com\/fiwebcalls/);
    const gsearchFallbackRes = await cdp.send("Runtime.evaluate", {
      expression: `window.__gsearchFallbackRan`,
      returnByValue: true
    });
    assert.equal(gsearchFallbackRes.result.value, 0);
    await closeTarget(port, gsearchFiTab.id);

    // 6. Test shared dialer-dom.js in Blink/V8 Shadow DOM (profile decoy ignored, Make a call clicked)
    const dialerDomSource = fs.readFileSync(
      path.join(DEFAULT_REPO_ROOT, "src", "shared", "dialer-dom.js"),
      "utf8"
    );
    await navDone(`${baseUrl}/dialer-mock.html`);
    const dialerEval = await cdp.send("Runtime.evaluate", {
      expression: `(async () => {
        ${dialerDomSource}
        const inputEl = await globalThis.FiWebDialer.waitForDialerInput({ document, timeoutMs: 5000 });
        globalThis.FiWebDialer.setFrameworkInputValue(inputEl, "+15558675309");
        const outer = document.querySelector("mws-web-calls");
        const dialpad = outer.shadowRoot.querySelector("mws-web-calls-dialpad");
        const btn = dialpad.shadowRoot.getElementById("call-btn");
        return {
          ok: true,
          inputValue: inputEl.value,
          buttonDisabled: btn.disabled,
          profileClicked: window.__profileClicked,
          events: window.__dialerEvents
        };
      })()`,
      awaitPromise: true,
      returnByValue: true
    });

    const dVal = dialerEval.result.value;
    assert.equal(dVal.ok, true);
    assert.equal(dVal.profileClicked, 0);
    assert.equal(dVal.inputValue, "+15558675309");
    assert.equal(dVal.buttonDisabled, false);
    assert.equal(dVal.events[0].type, "input");
    assert.equal(dVal.events[0].bubbles, true);
    assert.equal(dVal.events[0].composed, true);
    assert.equal(dVal.events[0].isInputEvent, true);
    assert.equal(dVal.events[1].type, "change");
  } finally {
    if (cdp) cdp.close();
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
      fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch {
      // Ignore transient Windows file-handle lock on cleanup
    }
  }
});
