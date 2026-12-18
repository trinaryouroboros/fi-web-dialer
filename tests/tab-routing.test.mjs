import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { getWebExtApi, addAsyncMessageListener } = require("../src/shared/webext.js");
const {
  FI_WEB_CALLS_URL,
  waitForTabComplete,
  createDialHandler,
  syncHostPermissionState,
  installBackgroundListener
} = require("../src/shared/tab-routing.js");

function createFakeWebExt({
  initialTabs = [],
  hasAllUrls = true,
  onCreateTab,
  onSendMessage,
  onExecuteScript
} = {}) {
  const tabs = initialTabs.map((t) => ({ ...t }));
  const updatedListeners = new Set();
  const removedListeners = new Set();
  const runtimeListeners = new Set();
  const calls = {
    updatedTabs: [],
    focusedWindows: [],
    createdTabs: [],
    removedTabs: [],
    wentBackTabs: [],
    sentMessages: [],
    executedScripts: [],
    badges: []
  };
  let nextTabId = 100;

  function matchesPattern(url, pattern) {
    if (pattern === "*://messages.google.com/fiwebcalls/calls*") {
      return /^https?:\/\/messages\.google\.com\/fiwebcalls\/calls/.test(url);
    }
    if (pattern === "*://messages.google.com/fiwebcalls*") {
      return /^https?:\/\/messages\.google\.com\/fiwebcalls/.test(url);
    }
    if (pattern === "*://messages.google.com/web/calls*") {
      return /^https?:\/\/messages\.google\.com\/web\/calls/.test(url);
    }
    if (pattern === "*://messages.google.com/*") {
      return /^https?:\/\/messages\.google\.com\//.test(url);
    }
    if (pattern === "http://*/*" || pattern === "https://*/*") {
      return url.startsWith(pattern.slice(0, 4));
    }
    return false;
  }

  const api = {
    calls,
    emitTabUpdated(tabId, changeInfo, tabOverride) {
      const tab = tabs.find((t) => t.id === tabId);
      if (tab && changeInfo) {
        Object.assign(tab, changeInfo);
      }
      for (const fn of updatedListeners) {
        fn(tabId, changeInfo, tabOverride || tab);
      }
    },
    emitTabRemoved(tabId) {
      for (const fn of removedListeners) {
        fn(tabId);
      }
    },
    tabs: {
      async query({ url }) {
        const patterns = Array.isArray(url) ? url : [url];
        return tabs.filter((t) => patterns.some((p) => matchesPattern(t.url || "", p)));
      },
      async get(tabId) {
        return tabs.find((t) => t.id === tabId) || null;
      },
      async create(opts) {
        const created = {
          id: nextTabId++,
          windowId: 1,
          status: "loading",
          url: opts.url,
          active: Boolean(opts.active)
        };
        tabs.push(created);
        calls.createdTabs.push(created);
        if (onCreateTab) {
          onCreateTab(created, api);
        }
        return created;
      },
      async update(tabId, props) {
        const tab = tabs.find((t) => t.id === tabId);
        if (tab) Object.assign(tab, props);
        calls.updatedTabs.push({ tabId, props });
        return tab;
      },
      async goBack(tabId) {
        calls.wentBackTabs.push(tabId);
      },
      async remove(tabId) {
        calls.removedTabs.push(tabId);
      },
      async sendMessage(tabId, message) {
        calls.sentMessages.push({ tabId, message });
        if (onSendMessage) {
          return onSendMessage(tabId, message, tabs.find((t) => t.id === tabId));
        }
        return { ok: true };
      },
      onUpdated: {
        addListener: (fn) => updatedListeners.add(fn),
        removeListener: (fn) => updatedListeners.delete(fn)
      },
      onRemoved: {
        addListener: (fn) => removedListeners.add(fn),
        removeListener: (fn) => removedListeners.delete(fn)
      }
    },
    windows: {
      async update(windowId, props) {
        calls.focusedWindows.push({ windowId, props });
        return { id: windowId, ...props };
      }
    },
    scripting: {
      async executeScript(details) {
        calls.executedScripts.push(details);
        if (onExecuteScript) {
          return onExecuteScript(details);
        }
        return [];
      }
    },
    permissions: {
      async contains() {
        return hasAllUrls;
      },
      onAdded: { addListener() {}, removeListener() {} },
      onRemoved: { addListener() {}, removeListener() {} }
    },
    action: {
      async setBadgeText(details) {
        calls.badges.push(details);
      },
      async setBadgeBackgroundColor() {}
    },
    runtime: {
      onMessage: {
        addListener: (fn) => runtimeListeners.add(fn),
        removeListener: (fn) => runtimeListeners.delete(fn)
      },
      onInstalled: { addListener() {}, removeListener() {} },
      onStartup: { addListener() {}, removeListener() {} },
      dispatch(message, sender) {
        const results = [];
        for (const fn of runtimeListeners) {
          results.push(fn(message, sender));
        }
        return results;
      }
    }
  };

  return api;
}

test("getWebExtApi prefers browser namespace and wraps callback-style chrome APIs", async () => {
  const browserStub = { tabs: { query: async () => [] } };
  assert.equal(getWebExtApi({ browser: browserStub }), browserStub);

  const chromeStub = {
    tabs: {
      query(opts, cb) {
        if (typeof cb === "function") cb([{ id: 1, url: opts.url }]);
      },
      onUpdated: { addListener() {} },
      onRemoved: { addListener() {} }
    },
    runtime: {
      lastError: null,
      sendMessage(msg, cb) {
        if (typeof cb === "function") cb({ echo: msg });
      },
      onMessage: { addListener() {} }
    }
  };

  const wrapped = getWebExtApi({ chrome: chromeStub });
  const queryRes = await wrapped.tabs.query({ url: "*://messages.google.com/*" });
  assert.deepEqual(queryRes, [{ id: 1, url: "*://messages.google.com/*" }]);
  const msgRes = await wrapped.runtime.sendMessage({ type: "PING" });
  assert.deepEqual(msgRes, { echo: { type: "PING" } });
});

test("reuses and focuses an existing /fiwebcalls tab across windows without opening a new tab", async () => {
  const api = createFakeWebExt({
    initialTabs: [
      { id: 10, windowId: 2, status: "complete", url: "https://messages.google.com/web/conversations/99" },
      { id: 22, windowId: 5, status: "complete", url: "https://messages.google.com/fiwebcalls" }
    ]
  });

  const handleDial = createDialHandler(api);
  const res = await handleDial("+15558675309");

  assert.deepEqual(res, { ok: true, tabId: 22 });
  assert.equal(api.calls.createdTabs.length, 0);
  assert.deepEqual(api.calls.updatedTabs, [{ tabId: 22, props: { active: true } }]);
  assert.deepEqual(api.calls.focusedWindows, [{ windowId: 5, props: { focused: true } }]);
  assert.deepEqual(api.calls.sentMessages, [
    { tabId: 22, message: { type: "POPULATE_DIALER", phoneNumber: "+15558675309" } }
  ]);
});

test("reuses an open /web/calls tab or an active dialer view on /web", async () => {
  const apiWebCalls = createFakeWebExt({
    initialTabs: [{ id: 31, windowId: 3, status: "complete", url: "https://messages.google.com/web/calls" }]
  });
  const res1 = await createDialHandler(apiWebCalls)("5551112222");
  assert.deepEqual(res1, { ok: true, tabId: 31 });
  assert.equal(apiWebCalls.calls.createdTabs.length, 0);

  const apiActiveView = createFakeWebExt({
    initialTabs: [{ id: 44, windowId: 4, status: "complete", url: "https://messages.google.com/web" }],
    onSendMessage(tabId, message) {
      if (message.type === "CHECK_DIALER_ACTIVE") return { active: true };
      return { ok: true };
    }
  });
  const res2 = await createDialHandler(apiActiveView)("5553334444");
  assert.deepEqual(res2, { ok: true, tabId: 44 });
  assert.equal(apiActiveView.calls.createdTabs.length, 0);
  assert.equal(apiActiveView.calls.sentMessages[1].message.type, "POPULATE_DIALER");
});

test("keeps an active SMS chat tab untouched and opens a dedicated /fiwebcalls tab", async () => {
  const api = createFakeWebExt({
    initialTabs: [
      { id: 12, windowId: 1, status: "complete", url: "https://messages.google.com/web/conversations/5" }
    ],
    onCreateTab(created, fakeApi) {
      setTimeout(() => {
        fakeApi.emitTabUpdated(created.id, { status: "loading", url: "about:blank" });
        fakeApi.emitTabUpdated(created.id, { status: "complete", url: FI_WEB_CALLS_URL });
      }, 10);
    },
    onSendMessage(tabId, message) {
      if (tabId === 12 && message.type === "CHECK_DIALER_ACTIVE") {
        return { active: false };
      }
      return { ok: true };
    }
  });

  const res = await createDialHandler(api)("5557778888");
  assert.equal(res.ok, true);
  assert.equal(api.calls.createdTabs.length, 1);
  assert.equal(api.calls.createdTabs[0].url, FI_WEB_CALLS_URL);
  assert.equal(api.calls.updatedTabs.some((u) => u.tabId === 12), false);
  assert.deepEqual(api.calls.sentMessages.at(-1), {
    tabId: res.tabId,
    message: { type: "POPULATE_DIALER", phoneNumber: "5557778888" }
  });
});

test("falls back to scripting.executeScript when an already-open tab lacks the content script", async () => {
  let injected = false;
  const api = createFakeWebExt({
    initialTabs: [{ id: 50, windowId: 1, status: "complete", url: "https://messages.google.com/fiwebcalls" }],
    onSendMessage(_tabId, message) {
      if (message.type === "POPULATE_DIALER" && !injected) {
        throw new Error("Could not establish connection. Receiving end does not exist.");
      }
      return { ok: true };
    },
    onExecuteScript() {
      injected = true;
      return [];
    }
  });

  const res = await createDialHandler(api, { retryDelaysMs: [5, 5] })("+15559876543");
  assert.deepEqual(res, { ok: true, tabId: 50 });
  assert.equal(api.calls.executedScripts.length, 1);
  assert.equal(api.calls.executedScripts[0].target.tabId, 50);
  assert.equal(api.calls.sentMessages.length, 2);
});

test("fails cleanly if tab redirects off messages.google.com (e.g., Google sign-in)", async () => {
  const api = createFakeWebExt({
    initialTabs: [
      { id: 60, windowId: 1, status: "complete", url: "https://messages.google.com/fiwebcalls" }
    ],
    onSendMessage(_tabId, message, tab) {
      if (message.type === "POPULATE_DIALER") {
        tab.url = "https://accounts.google.com/v3/signin";
        throw new Error("Could not establish connection. Receiving end does not exist.");
      }
    }
  });

  await assert.rejects(
    () => createDialHandler(api, { retryDelaysMs: [5] })("5551230000"),
    /accounts\.google\.com/
  );
  assert.equal(api.calls.executedScripts.length, 0);
});

test("waitForTabComplete rejects if tab is closed before loading completes", async () => {
  const api = createFakeWebExt({
    initialTabs: [{ id: 77, windowId: 1, status: "loading", url: FI_WEB_CALLS_URL }]
  });

  const p = waitForTabComplete(api, 77, 2000);
  setTimeout(() => api.emitTabRemoved(77), 10);

  await assert.rejects(() => p, /closed before finishing load/);
});

test("installBackgroundListener routes DIAL_NUMBER messages and ignores unrelated messages", async () => {
  const api = createFakeWebExt({
    initialTabs: [{ id: 88, windowId: 1, status: "complete", url: FI_WEB_CALLS_URL }]
  });

  const listener = installBackgroundListener(api);
  assert.equal(api.runtime.dispatch({ type: "OTHER" })[0], undefined);

  const result = await api.runtime.dispatch({ type: "DIAL_NUMBER", phoneNumber: "5552223333" })[0];
  assert.deepEqual(result, { ok: true, tabId: 88 });
  listener.uninstall();
});

test("syncHostPermissionState sets ! badge when <all_urls> is missing and injects open tabs when granted", async () => {
  const deniedApi = createFakeWebExt({
    hasAllUrls: false,
    initialTabs: [{ id: 1, url: "https://www.google.com/search?q=test" }]
  });
  const granted1 = await syncHostPermissionState(deniedApi);
  assert.equal(granted1, false);
  assert.deepEqual(deniedApi.calls.badges, [{ text: "!" }]);
  assert.equal(deniedApi.calls.executedScripts.length, 0);

  const allowedApi = createFakeWebExt({
    hasAllUrls: true,
    initialTabs: [
      { id: 2, url: "https://www.google.com/search?q=test" },
      { id: 3, url: "about:debugging" }
    ]
  });
  const granted2 = await syncHostPermissionState(allowedApi);
  assert.equal(granted2, true);
  assert.deepEqual(allowedApi.calls.badges, [{ text: "" }]);
  assert.equal(allowedApi.calls.executedScripts.length, 2);
  assert.equal(allowedApi.calls.executedScripts[0].target.tabId, 2);
  assert.equal(allowedApi.calls.executedScripts[1].world, "MAIN");
});

test("leaves /fiwebcalls/messages SMS threads untouched when no calls tab is open", async () => {
  const api = createFakeWebExt({
    initialTabs: [
      { id: 15, windowId: 1, status: "complete", url: "https://messages.google.com/fiwebcalls/messages/99" }
    ],
    onCreateTab(created, fakeApi) {
      setTimeout(() => {
        fakeApi.emitTabUpdated(created.id, { status: "complete", url: FI_WEB_CALLS_URL });
      }, 10);
    },
    onSendMessage(tabId, message) {
      if (tabId === 15 && message.type === "CHECK_DIALER_ACTIVE") {
        return { active: false };
      }
      return { ok: true };
    }
  });

  const res = await createDialHandler(api)("+18553216784");
  assert.equal(res.ok, true);
  assert.notEqual(res.tabId, 15);
  assert.equal(api.calls.createdTabs.length, 1);
});

test("protocol handler preserves original tab via goBack when hasHistory=true and closes only fresh dial tabs", async () => {
  const api = createFakeWebExt({
    initialTabs: [
      { id: 22, windowId: 1, status: "complete", url: "https://messages.google.com/fiwebcalls/calls" }
    ]
  });
  const listener = installBackgroundListener(api, { syncOnInit: false });

  // Navigated existing tab (id: 9) -> goBack, do NOT remove tab 9
  const resExisting = await api.runtime.dispatch(
    { type: "DIAL_NUMBER", phoneNumber: "+18553216784", fromDialPage: true, hasHistory: true },
    { tab: { id: 9 } }
  )[0];
  assert.deepEqual(resExisting, { ok: true, tabId: 22, tabHandled: true });
  assert.deepEqual(api.calls.wentBackTabs, [9]);
  assert.deepEqual(api.calls.removedTabs, []);

  // Fresh handler tab (id: 10) -> remove temporary tab 10
  const resFresh = await api.runtime.dispatch(
    { type: "DIAL_NUMBER", phoneNumber: "+18553216784", fromDialPage: true, hasHistory: false },
    { tab: { id: 10 } }
  )[0];
  assert.deepEqual(resFresh, { ok: true, tabId: 22, tabHandled: true });
  assert.deepEqual(api.calls.removedTabs, [10]);

  listener.uninstall();
});

test("addAsyncMessageListener returns true and invokes sendResponse under Chromium (no browser global)", async () => {
  const registered = [];
  const runtime = {
    onMessage: {
      addListener: (fn) => registered.push(fn),
      removeListener: () => {}
    }
  };

  // Chromium scope: no `browser` global, `sendResponse` callback supplied
  addAsyncMessageListener(
    runtime,
    (msg) => (msg.type === "IGNORED" ? undefined : Promise.resolve({ ok: true, echo: msg.type })),
    {}
  );

  const [listener] = registered;
  let respondedWith = null;
  const keepOpen = listener(
    { type: "CHECK_DIALER_ACTIVE" },
    {},
    (payload) => {
      respondedWith = payload;
    }
  );
  assert.equal(keepOpen, true);

  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(respondedWith, { ok: true, echo: "CHECK_DIALER_ACTIVE" });

  // Unhandled sync message returns undefined and does not keep channel open
  const syncRet = listener({ type: "IGNORED" }, {}, () => {});
  assert.equal(syncRet, undefined);
});

test("syncOnInit updates badge without re-injecting open tabs on every Service Worker wake-up", () => {
  const api = createFakeWebExt({
    hasAllUrls: true,
    initialTabs: [{ id: 1, url: "https://example.com" }]
  });
  const listener = installBackgroundListener(api, { syncOnInit: true });
  assert.equal(api.calls.executedScripts.length, 0);
  listener.uninstall();
});
