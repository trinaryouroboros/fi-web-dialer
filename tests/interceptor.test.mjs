import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { MockDocument, MockEvent } from "./helpers/mock-dom.mjs";

const require = createRequire(import.meta.url);
const { findTelAnchorFromEvent, sanitizePhoneNumber } = require("../src/shared/phone.js");
const { installTelInterceptor } = require("../src/shared/interceptor.js");
const { installMainWorldTelHooks, TEL_EVENT_NAME } = require("../src/shared/main-hook.js");
const { extractTelFromQuery, runDialPage } = require("../src/shared/dial-page.js");

test("installTelInterceptor catches primary tel clicks in capture phase and dispatches DIAL_NUMBER", async () => {
  const doc = new MockDocument();
  const sentMessages = [];
  const runtime = {
    async sendMessage(msg) {
      sentMessages.push(msg);
      return { ok: true };
    }
  };

  const handle = installTelInterceptor({
    document: doc,
    runtime,
    findTelAnchorFromEvent,
    sanitizePhoneNumber
  });

  const anchor = doc.createElement("a", { href: "tel:+1-555-234-5678;ext=42" });
  const icon = doc.createElement("span");
  anchor.appendChild(icon);
  doc.body.appendChild(anchor);

  const clickEvent = new MockEvent("click", { target: icon, button: 0 });
  doc.dispatchClick(clickEvent);

  assert.equal(clickEvent.defaultPrevented, true);
  assert.equal(clickEvent.propagationStopped, true);
  assert.deepEqual(sentMessages, [{ type: "DIAL_NUMBER", phoneNumber: "+15552345678" }]);

  handle.uninstall();
});

test("installTelInterceptor ignores modified clicks, non-primary buttons, and non-tel links", () => {
  const doc = new MockDocument();
  const sentMessages = [];
  const runtime = {
    async sendMessage(msg) {
      sentMessages.push(msg);
    }
  };

  const handle = installTelInterceptor({
    document: doc,
    runtime,
    findTelAnchorFromEvent,
    sanitizePhoneNumber
  });

  const telAnchor = doc.createElement("a", { href: "tel:5551234567" });
  const httpAnchor = doc.createElement("a", { href: "https://example.com" });
  const emptyTel = doc.createElement("a", { href: "tel:+" });
  doc.body.appendChild(telAnchor);
  doc.body.appendChild(httpAnchor);
  doc.body.appendChild(emptyTel);

  const events = [
    new MockEvent("click", { target: telAnchor, button: 1 }),
    new MockEvent("click", { target: telAnchor, button: 0, ctrlKey: true }),
    new MockEvent("click", { target: telAnchor, button: 0, metaKey: true }),
    new MockEvent("click", { target: telAnchor, button: 0, shiftKey: true }),
    new MockEvent("click", { target: telAnchor, button: 0, altKey: true }),
    new MockEvent("click", { target: httpAnchor, button: 0 }),
    new MockEvent("click", { target: emptyTel, button: 0 })
  ];

  for (const ev of events) {
    doc.dispatchClick(ev);
    assert.equal(ev.defaultPrevented, false);
  }
  assert.equal(sentMessages.length, 0);

  handle.uninstall();
});

test("installTelInterceptor is idempotent per document and logs sendMessage failures cleanly", async () => {
  const doc = new MockDocument();
  const logged = [];
  const runtime = {
    sendMessage() {
      return Promise.reject(new Error("Background asleep"));
    }
  };

  const h1 = installTelInterceptor({
    document: doc,
    runtime,
    findTelAnchorFromEvent,
    sanitizePhoneNumber,
    logger: { error: (...args) => logged.push(args) }
  });
  const h2 = installTelInterceptor({
    document: doc,
    runtime,
    findTelAnchorFromEvent,
    sanitizePhoneNumber,
    logger: { error: (...args) => logged.push(args) }
  });

  assert.equal(doc.listeners.capture.get("click").length, 1);

  const anchor = doc.createElement("a", { href: "tel:5550009999" });
  doc.body.appendChild(anchor);
  doc.dispatchClick(new MockEvent("click", { target: anchor, button: 0 }));

  await new Promise((r) => setTimeout(r, 10));
  assert.equal(logged.length, 1);

  h2.uninstall();
  h1.uninstall();
  assert.equal(doc.listeners.capture.get("click").length, 0);
});

test("installMainWorldTelHooks intercepts detached a.click(), window.open(tel:), and iframe.src=tel:", () => {
  const doc = new MockDocument();
  const sentMessages = [];
  const runtime = {
    async sendMessage(msg) {
      sentMessages.push(msg);
    }
  };
  // Add CustomEvent support + document dispatch to MockDocument
  class MockCustomEvent extends MockEvent {
    constructor(type, init = {}) {
      super(type, init);
      this.detail = init.detail ?? null;
    }
  }
  doc.defaultView.CustomEvent = MockCustomEvent;
  doc.dispatchEvent = (ev) => {
    for (const fn of doc.listeners.capture.get(ev.type) || []) {
      fn(ev);
    }
    return !ev.defaultPrevented;
  };

  const interceptor = installTelInterceptor({
    document: doc,
    runtime,
    findTelAnchorFromEvent,
    sanitizePhoneNumber,
    dedupeWindowMs: 0
  });

  let origAnchorClickCalls = 0;
  let origOpenCalls = 0;
  let origIframeSetCalls = 0;

  class FakeAnchor {
    constructor(href, connected) {
      this.href = href;
      this.isConnected = connected;
    }
  }
  FakeAnchor.prototype.click = function () {
    origAnchorClickCalls += 1;
  };

  class FakeIframe {
    constructor() {
      this._src = "";
    }
  }
  Object.defineProperty(FakeIframe.prototype, "src", {
    configurable: true,
    get() {
      return this._src;
    },
    set(val) {
      origIframeSetCalls += 1;
      this._src = val;
    }
  });

  const fakeWin = {
    document: doc,
    HTMLAnchorElement: FakeAnchor,
    HTMLIFrameElement: FakeIframe,
    open(url) {
      origOpenCalls += 1;
      return { url };
    }
  };

  const hook = installMainWorldTelHooks({ window: fakeWin, document: doc });

  // 1. Detached anchor click -> intercepted without calling native click
  const detached = new FakeAnchor("tel:+1-555-100-2000", false);
  detached.click();
  assert.equal(origAnchorClickCalls, 0);

  // 2. Connected anchor click -> passes through to native click (handled by window capture listener)
  const connected = new FakeAnchor("tel:5552003000", true);
  connected.click();
  assert.equal(origAnchorClickCalls, 1);

  // 3. window.open("tel:...") -> intercepted; https URL passes through
  assert.equal(fakeWin.open("tel:5553004000"), null);
  assert.equal(origOpenCalls, 0);
  fakeWin.open("https://example.com");
  assert.equal(origOpenCalls, 1);

  // 4. iframe.src = "tel:..." -> intercepted; https URL passes through
  const iframe = new FakeIframe();
  iframe.src = "tel:5554005000";
  assert.equal(origIframeSetCalls, 0);
  iframe.src = "https://example.com";
  assert.equal(origIframeSetCalls, 1);

  assert.deepEqual(sentMessages, [
    { type: "DIAL_NUMBER", phoneNumber: "+15551002000" },
    { type: "DIAL_NUMBER", phoneNumber: "5553004000" },
    { type: "DIAL_NUMBER", phoneNumber: "5554005000" }
  ]);
  assert.equal(TEL_EVENT_NAME, "fi-web-dialer:tel-request");

  hook.uninstall();
  interceptor.uninstall();
});

test("dial-page helper closes fresh tabs but navigates back when original tab had history", async () => {
  assert.equal(extractTelFromQuery("?tel=tel%3A%2B1-855-321-6784", sanitizePhoneNumber), "+18553216784");
  assert.equal(extractTelFromQuery("?tel=8553216784", sanitizePhoneNumber), "8553216784");
  assert.equal(extractTelFromQuery("?other=1", sanitizePhoneNumber), "");

  // Case 1: Fresh tab (history.length === 1) -> removes temporary handler tab
  const sentFresh = [];
  const removedFresh = [];
  const wentBackFresh = [];
  const resFresh = await runDialPage({
    location: { search: "?tel=tel%3A%2B18553216784" },
    window: { history: { length: 1 } },
    runtime: {
      async sendMessage(msg) {
        sentFresh.push(msg);
        return { ok: true };
      }
    },
    tabs: {
      async getCurrent() {
        return { id: 91 };
      },
      async remove(id) {
        removedFresh.push(id);
      },
      async goBack(id) {
        wentBackFresh.push(id);
      }
    },
    sanitizePhoneNumber
  });

  assert.equal(resFresh.ok, true);
  assert.equal(resFresh.hasHistory, false);
  assert.deepEqual(sentFresh, [
    { type: "DIAL_NUMBER", phoneNumber: "+18553216784", fromDialPage: true, hasHistory: false }
  ]);
  assert.deepEqual(removedFresh, [91]);
  assert.deepEqual(wentBackFresh, []);

  // Case 2: Existing tab with prior history (history.length > 1) -> goes back, NEVER closes tab
  const removedExisting = [];
  const wentBackExisting = [];
  const resExisting = await runDialPage({
    location: { search: "?tel=tel%3A%2B18553216784" },
    window: { history: { length: 3 } },
    runtime: {
      async sendMessage() {
        return { ok: true };
      }
    },
    tabs: {
      async getCurrent() {
        return { id: 92 };
      },
      async remove(id) {
        removedExisting.push(id);
      },
      async goBack(id) {
        wentBackExisting.push(id);
      }
    },
    sanitizePhoneNumber
  });

  assert.equal(resExisting.ok, true);
  assert.equal(resExisting.hasHistory, true);
  assert.deepEqual(removedExisting, []);
  assert.deepEqual(wentBackExisting, [92]);
});
