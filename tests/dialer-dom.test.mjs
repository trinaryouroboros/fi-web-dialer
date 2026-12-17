import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { MockDocument, MockMutationObserver } from "./helpers/mock-dom.mjs";

const require = createRequire(import.meta.url);
const {
  querySelectorDeep,
  findDialerInput,
  findMakeCallButton,
  findCallsNavButton,
  waitForDialerInput,
  setFrameworkInputValue,
  installDialerMessageHandler
} = require("../src/shared/dialer-dom.js");

test("findDialerInput traverses nested open Shadow DOM and skips hidden or disabled inputs", () => {
  const doc = new MockDocument();

  // Hidden / disabled decoys
  const hiddenTel = doc.createElement("input", { type: "tel", hidden: true });
  const disabledTel = doc.createElement("input", { type: "tel", disabled: true });
  const hiddenStyleTel = doc.createElement("input", { type: "tel" });
  hiddenStyleTel.style.display = "none";
  doc.body.appendChild(hiddenTel);
  doc.body.appendChild(disabledTel);
  doc.body.appendChild(hiddenStyleTel);

  // Nested Shadow DOM dialpad
  const appHost = doc.createElement("mw-app");
  const appShadow = appHost.attachShadow({ mode: "open" });
  const dialpadHost = doc.createElement("mws-web-calls-dialpad");
  const dialpadShadow = dialpadHost.attachShadow({ mode: "open" });
  const realInput = doc.createElement("input", {
    type: "tel",
    "aria-label": "Enter a name or phone number"
  });
  dialpadShadow.appendChild(realInput);
  appShadow.appendChild(dialpadHost);
  doc.body.appendChild(appHost);

  assert.equal(querySelectorDeep('input[type="tel"]', doc), realInput);
  assert.equal(findDialerInput(doc), realInput);
});

test("findDialerInput matches aria-label and placeholder fallback selectors", () => {
  const doc = new MockDocument();
  const host = doc.createElement("mws-dialer");
  const shadow = host.attachShadow({ mode: "open" });
  const input = doc.createElement("input", {
    type: "text",
    placeholder: "Type a phone number"
  });
  shadow.appendChild(input);
  doc.body.appendChild(host);

  assert.equal(findDialerInput(doc), input);
});

test("setFrameworkInputValue uses native HTMLInputElement prototype setter and dispatches composed events", () => {
  const doc = new MockDocument();
  const input = doc.createElement("input", { type: "tel" });

  // Simulate framework/component shadowing instance setter (like Angular/Lit or custom wrappers)
  let instanceOverrideCalls = 0;
  Object.defineProperty(input, "value", {
    configurable: true,
    get() {
      return this._nativeValue;
    },
    set(v) {
      instanceOverrideCalls += 1;
      this._nativeValue = v;
    }
  });

  const events = [];
  input.addEventListener("input", (e) => events.push({ type: e.type, bubbles: e.bubbles, composed: e.composed, data: e.data }));
  input.addEventListener("change", (e) => events.push({ type: e.type, bubbles: e.bubbles, composed: e.composed }));

  setFrameworkInputValue(input, "+15558675309");

  assert.equal(input.focused, true);
  assert.equal(input.value, "+15558675309");
  assert.equal(input.nativeSetterCalls, 1);
  assert.equal(instanceOverrideCalls, 0);
  assert.deepEqual(events, [
    { type: "input", bubbles: true, composed: true, data: "+15558675309" },
    { type: "change", bubbles: true, composed: true }
  ]);
});

test("waitForDialerInput resolves when dialer mounts inside a newly attached ShadowRoot", async () => {
  MockMutationObserver.instances.length = 0;
  const doc = new MockDocument();

  const waitPromise = waitForDialerInput({
    document: doc,
    timeoutMs: 2000,
    pollIntervalMs: 0,
    MutationObserver: MockMutationObserver
  });

  assert.equal(MockMutationObserver.instances.length, 1);
  const observer = MockMutationObserver.instances[0];

  const host = doc.createElement("mws-web-calls-dialpad");
  const shadow = host.attachShadow({ mode: "open" });
  const input = doc.createElement("input", { type: "tel" });
  shadow.appendChild(input);
  doc.body.appendChild(host);

  observer.trigger([{ type: "childList" }]);

  const found = await waitPromise;
  assert.equal(found, input);
  assert.equal(observer.disconnected, true);
});

test("waitForDialerInput rejects cleanly on timeout when dialer never appears", async () => {
  const doc = new MockDocument();
  await assert.rejects(
    () =>
      waitForDialerInput({
        document: doc,
        timeoutMs: 30,
        pollIntervalMs: 10,
        MutationObserver: MockMutationObserver
      }),
    /did not appear before timeout/
  );
});

test("installDialerMessageHandler handles CHECK_DIALER_ACTIVE, POPULATE_DIALER, and superseding", async () => {
  const doc = new MockDocument();
  const listeners = new Set();
  const runtime = {
    onMessage: {
      addListener: (fn) => listeners.add(fn),
      removeListener: (fn) => listeners.delete(fn)
    }
  };
  const warnings = [];

  const handle = installDialerMessageHandler({
    document: doc,
    runtime,
    timeoutMs: 1000,
    pollIntervalMs: 15,
    logger: { warn: (...args) => warnings.push(args) }
  });
  // Idempotent duplicate install
  installDialerMessageHandler({ document: doc, runtime });
  assert.equal(listeners.size, 1);

  const [onMessage] = listeners;
  assert.deepEqual(await onMessage({ type: "CHECK_DIALER_ACTIVE" }), { active: false });

  // First dial request begins waiting, then second dial request supersedes it
  const firstPromise = onMessage({ type: "POPULATE_DIALER", phoneNumber: "5551110000" });
  const secondPromise = onMessage({ type: "POPULATE_DIALER", phoneNumber: "+15559998888" });

  const input = doc.createElement("input", { type: "tel" });
  doc.body.appendChild(input);

  const [res1, res2] = await Promise.all([firstPromise, secondPromise]);
  assert.equal(res1.ok, false);
  assert.match(res1.reason, /superseded|aborted/i);
  assert.deepEqual(res2, { ok: true });
  assert.equal(input.value, "+15559998888");
  assert.deepEqual(await onMessage({ type: "CHECK_DIALER_ACTIVE" }), { active: true });
  assert.equal(warnings.length, 1);

  handle.uninstall();
  assert.equal(listeners.size, 0);
});

test("findMakeCallButton and waitForDialerInput click Make a call before populating Google Fi input", async () => {
  MockMutationObserver.instances.length = 0;
  const doc = new MockDocument();

  const shell = doc.createElement("mws-calls-page");
  const shadow = shell.attachShadow({ mode: "open" });
  const makeCallBtn = doc.createElement("button", { textContent: "  Make a call  " });
  shadow.appendChild(makeCallBtn);
  doc.body.appendChild(shell);

  assert.equal(findDialerInput(doc), null);
  assert.equal(findMakeCallButton(doc), makeCallBtn);

  makeCallBtn.addEventListener("click", () => {
    setTimeout(() => {
      const dialpad = doc.createElement("mws-dialer-input");
      const dialShadow = dialpad.attachShadow({ mode: "open" });
      const input = doc.createElement("input", {
        type: "text",
        placeholder: "Type a name or phone number"
      });
      dialShadow.appendChild(input);
      shadow.appendChild(dialpad);
    }, 10);
  });

  const listeners = new Set();
  const runtime = {
    onMessage: {
      addListener: (fn) => listeners.add(fn),
      removeListener: (fn) => listeners.delete(fn)
    }
  };
  const handle = installDialerMessageHandler({
    document: doc,
    runtime,
    timeoutMs: 2000,
    pollIntervalMs: 15
  });

  const [onMessage] = listeners;
  assert.deepEqual(await onMessage({ type: "CHECK_DIALER_ACTIVE" }), { active: true });

  const res = await onMessage({ type: "POPULATE_DIALER", phoneNumber: "+18553216784" });
  assert.deepEqual(res, { ok: true });
  assert.equal(makeCallBtn.clicked, 1);
  assert.equal(findDialerInput(doc).value, "+18553216784");

  handle.uninstall();
});

test("never clicks Google Account profile icon and ignores Material icon text inside Make a call", async () => {
  const doc = new MockDocument();
  doc.location = {
    href: "https://messages.google.com/fiwebcalls/calls",
    origin: "https://messages.google.com",
    pathname: "/fiwebcalls/calls"
  };

  // Top-right Google Account header link whose continue URL ends in /fiwebcalls/calls
  const banner = doc.createElement("div", { role: "banner" });
  const profileLink = doc.createElement("a", {
    href: "https://accounts.google.com/SignOutOptions?hl=en&continue=https://messages.google.com/fiwebcalls/calls",
    "aria-label": "Google Account: Test User"
  });
  banner.appendChild(profileLink);
  doc.body.appendChild(banner);

  // Even an account link outside banner with accounts.google.com must be ignored
  const externalLink = doc.createElement("a", {
    href: "https://accounts.google.com/SignOutOptions?continue=https://messages.google.com/fiwebcalls/calls"
  });
  doc.body.appendChild(externalLink);

  // Make a call button with Material icon ligature text + label span
  const makeCallBtn = doc.createElement("button");
  const icon = doc.createElement("mat-icon", { "aria-hidden": "true", textContent: "call" });
  const label = doc.createElement("span", { textContent: "Make a call" });
  makeCallBtn.appendChild(icon);
  makeCallBtn.appendChild(label);
  doc.body.appendChild(makeCallBtn);

  assert.equal(findCallsNavButton(doc), null);
  assert.equal(findMakeCallButton(doc), makeCallBtn);

  // Simulate hydration delay: first click is ignored, retry click opens dialer input
  let clickCount = 0;
  makeCallBtn.addEventListener("click", () => {
    clickCount += 1;
    if (clickCount === 2) {
      const input = doc.createElement("input", {
        type: "text",
        placeholder: "Type a name or phone number"
      });
      doc.body.appendChild(input);
    }
  });

  const found = await waitForDialerInput({
    document: doc,
    timeoutMs: 1000,
    pollIntervalMs: 15,
    makeCallRetryMs: 30,
    maxMakeCallAttempts: 3,
    MutationObserver: MockMutationObserver
  });

  assert.equal(profileLink.clicked, 0);
  assert.equal(externalLink.clicked, 0);
  assert.equal(makeCallBtn.clicked, 2);
  assert.equal(found.getAttribute("placeholder"), "Type a name or phone number");
});
