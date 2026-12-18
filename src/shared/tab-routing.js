(function (globalScope) {
  "use strict";

  const FI_WEB_CALLS_URL = "https://messages.google.com/fiwebcalls";
  const ACTIVE_CALLS_URL_PATTERNS = [
    "*://messages.google.com/fiwebcalls/calls*",
    "*://messages.google.com/web/calls*"
  ];
  const FI_NON_CHAT_FALLBACK_PATTERN = "*://messages.google.com/fiwebcalls*";
  const MESSAGES_BASE_PATTERN = "*://messages.google.com/*";
  const DEFAULT_DIALER_SCRIPT_FILES = [
    "shared/webext.js",
    "shared/dialer-dom.js",
    "content-dialer.js"
  ];
  const DEFAULT_INTERCEPTOR_SCRIPT_FILES = [
    "shared/webext.js",
    "shared/phone.js",
    "shared/interceptor.js",
    "content-interceptor.js"
  ];
  const DEFAULT_MAIN_HOOK_FILES = ["shared/main-hook.js", "content-main.js"];

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function isMessagesUrl(url) {
    if (typeof url !== "string") return false;
    try {
      const parsed = new URL(url);
      return parsed.hostname === "messages.google.com";
    } catch {
      return false;
    }
  }

  function isMissingReceiverError(err) {
    const msg = String(err?.message || err || "");
    return (
      msg.includes("Receiving end does not exist") ||
      msg.includes("Could not establish connection") ||
      msg.includes("No matching signature")
    );
  }

  /**
   * Waits until `tabId` reaches `status === "complete"` on a real URL,
   * checking initial tab state to avoid missing fast transitions.
   */
  function waitForTabComplete(api, tabId, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer = null;

      function cleanup() {
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        api.tabs.onUpdated?.removeListener?.(onUpdated);
        api.tabs.onRemoved?.removeListener?.(onRemoved);
      }

      function finish(err, value) {
        if (settled) return;
        settled = true;
        cleanup();
        if (err) {
          reject(err);
        } else {
          resolve(value);
        }
      }

      function isReadyTab(tab) {
        return Boolean(
          tab &&
            tab.status === "complete" &&
            tab.url &&
            tab.url !== "about:blank"
        );
      }

      function onUpdated(updatedTabId, changeInfo, tab) {
        if (updatedTabId !== tabId) return;
        const candidateUrl = changeInfo?.url || tab?.url;
        const candidateStatus = changeInfo?.status || tab?.status;
        if (candidateStatus === "complete" && candidateUrl && candidateUrl !== "about:blank") {
          finish(null, tab || { id: tabId, status: "complete", url: candidateUrl });
        }
      }

      function onRemoved(removedTabId) {
        if (removedTabId === tabId) {
          finish(new Error("Target Google Messages tab was closed before finishing load."));
        }
      }

      timer = setTimeout(() => {
        finish(new Error("Timed out waiting for Google Messages tab to load."));
      }, timeoutMs);

      api.tabs.onUpdated?.addListener?.(onUpdated);
      api.tabs.onRemoved?.addListener?.(onRemoved);

      if (typeof api.tabs.get === "function") {
        Promise.resolve(api.tabs.get(tabId))
          .then((tab) => {
            if (isReadyTab(tab)) {
              finish(null, tab);
            }
          })
          .catch(() => {
            // Rely on onUpdated / onRemoved / timeout if tabs.get fails transiently
          });
      }
    });
  }

  async function focusTabAndWindow(api, tab) {
    await api.tabs.update(tab.id, { active: true });
    if (tab.windowId !== undefined && tab.windowId !== null && api.windows?.update) {
      await api.windows.update(tab.windowId, { focused: true });
    }
  }

  /**
   * Locates an existing calls/dialer tab without disturbing active SMS threads.
   */
  async function findActiveDialerTab(api) {
    for (const pattern of ACTIVE_CALLS_URL_PATTERNS) {
      const matches = await api.tabs.query({ url: pattern });
      if (Array.isArray(matches) && matches.length > 0) {
        return matches[0];
      }
    }

    const fiTabs = await api.tabs.query({ url: FI_NON_CHAT_FALLBACK_PATTERN });
    if (Array.isArray(fiTabs)) {
      for (const tab of fiTabs) {
        const pathname = (() => {
          try {
            return new URL(tab.url || "").pathname;
          } catch {
            return "";
          }
        })();
        if (!/\/messages(?:\/|$)/i.test(pathname)) {
          return tab;
        }
      }
    }

    const generalTabs = await api.tabs.query({ url: MESSAGES_BASE_PATTERN });
    if (!Array.isArray(generalTabs)) {
      return null;
    }

    for (const tab of generalTabs) {
      if (tab.status !== "complete") continue;
      try {
        const res = await api.tabs.sendMessage(tab.id, { type: "CHECK_DIALER_ACTIVE" });
        if (res && res.active) {
          return tab;
        }
      } catch {
        // Ignore tabs where the content script is not active
      }
    }

    return null;
  }

  async function sendPopulateMessage(api, tabId, phoneNumber, options = {}) {
    const dialerScriptFiles = options.dialerScriptFiles ?? DEFAULT_DIALER_SCRIPT_FILES;
    const retryDelaysMs = options.retryDelaysMs ?? [150, 350];
    const logger = options.logger ?? console;
    let injectedFallback = false;

    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
      try {
        const response = await api.tabs.sendMessage(tabId, {
          type: "POPULATE_DIALER",
          phoneNumber
        });
        if (response && response.ok === false && response.reason) {
          logger.warn("[Fi Web Dialer] Dialer reported failure:", response.reason);
        }
        return response;
      } catch (err) {
        if (!isMissingReceiverError(err) || attempt === retryDelaysMs.length) {
          throw err;
        }

        if (typeof api.tabs.get === "function") {
          const currentTab = await api.tabs.get(tabId);
          if (currentTab?.url && !isMessagesUrl(currentTab.url)) {
            throw new Error(
              `Google Messages tab navigated to ${currentTab.url}; sign-in or onboarding may be required.`
            );
          }
        }

        if (!injectedFallback && typeof api.scripting?.executeScript === "function") {
          injectedFallback = true;
          try {
            await api.scripting.executeScript({
              target: { tabId },
              files: dialerScriptFiles
            });
            continue;
          } catch {
            // Fall through to retry delay if tab is still initializing
          }
        }

        await sleep(retryDelaysMs[attempt]);
      }
    }
  }

  /**
   * Injects the `tel:` interceptor scripts into already-open HTTP/HTTPS tabs
   * so existing tabs work immediately without requiring a manual refresh.
   */
  async function injectOpenTabs(api, options = {}) {
    if (typeof api.tabs?.query !== "function" || typeof api.scripting?.executeScript !== "function") {
      return 0;
    }

    const interceptorFiles = options.interceptorScriptFiles ?? DEFAULT_INTERCEPTOR_SCRIPT_FILES;
    const mainHookFiles = options.mainHookFiles ?? DEFAULT_MAIN_HOOK_FILES;
    const openTabs = await api.tabs.query({ url: ["http://*/*", "https://*/*"] });
    if (!Array.isArray(openTabs)) {
      return 0;
    }

    let injectedCount = 0;
    for (const tab of openTabs) {
      if (!tab?.id || tab.discarded) continue;
      try {
        await api.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          files: interceptorFiles
        });
        if (mainHookFiles.length > 0) {
          await api.scripting
            .executeScript({
              target: { tabId: tab.id, allFrames: true },
              files: mainHookFiles,
              world: "MAIN"
            })
            .catch(() => {
              // Ignore if browser rejects MAIN world execution on a frame
            });
        }
        injectedCount += 1;
      } catch {
        // Ignore restricted or unloaded tabs
      }
    }
    return injectedCount;
  }

  /**
   * Checks whether `<all_urls>` host permission is active, updates the toolbar
   * badge (`!` when missing), and optionally injects already-open tabs when granted.
   */
  async function syncHostPermissionState(api, options = {}) {
    let hasAllUrls = true;
    if (typeof api.permissions?.contains === "function") {
      try {
        hasAllUrls = await api.permissions.contains({ origins: ["<all_urls>"] });
      } catch {
        hasAllUrls = true;
      }
    }

    if (typeof api.action?.setBadgeText === "function") {
      await api.action.setBadgeText({ text: hasAllUrls ? "" : "!" }).catch(() => {});
      if (!hasAllUrls && typeof api.action.setBadgeBackgroundColor === "function") {
        await api.action.setBadgeBackgroundColor({ color: "#D93025" }).catch(() => {});
      }
    }

    if (hasAllUrls && options.injectExisting !== false) {
      await injectOpenTabs(api, options);
    }

    return hasAllUrls;
  }

  /**
   * Builds the main dial request handler bound to a WebExtension API adapter.
   */
  function createDialHandler(api, options = {}) {
    const fiWebCallsUrl = options.fiWebCallsUrl ?? FI_WEB_CALLS_URL;
    const loadTimeoutMs = options.loadTimeoutMs ?? 15000;

    return async function handleDialRequest(rawPhoneNumber, context = {}) {
      const phoneNumber = typeof rawPhoneNumber === "string" ? rawPhoneNumber.trim() : "";
      if (!phoneNumber) {
        return { ok: false, reason: "empty_phone_number" };
      }

      let targetTab = await findActiveDialerTab(api);
      let needsLoadWait = false;

      if (targetTab) {
        await focusTabAndWindow(api, targetTab);
        if (targetTab.status !== "complete") {
          needsLoadWait = true;
        }
      } else {
        targetTab = await api.tabs.create({
          url: fiWebCallsUrl,
          active: true
        });
        await focusTabAndWindow(api, targetTab);
        needsLoadWait = true;
      }

      let sourceTabHandled = false;
      const sourceTabId = context.sourceTabId;
      if (context.fromDialPage && sourceTabId !== undefined && sourceTabId !== targetTab.id) {
        if (context.hasHistory && typeof api.tabs?.goBack === "function") {
          sourceTabHandled = true;
          await api.tabs.goBack(sourceTabId).catch(() => {
            sourceTabHandled = false;
          });
        } else if (!context.hasHistory && typeof api.tabs?.remove === "function") {
          sourceTabHandled = true;
          await api.tabs.remove(sourceTabId).catch(() => {
            sourceTabHandled = false;
          });
        }
      }

      if (needsLoadWait) {
        await waitForTabComplete(api, targetTab.id, loadTimeoutMs);
      }

      await sendPopulateMessage(api, targetTab.id, phoneNumber, options);
      return {
        ok: true,
        tabId: targetTab.id,
        ...(sourceTabHandled ? { tabHandled: true } : {})
      };
    };
  }

  /**
   * Registers the background `runtime.onMessage` handler plus lifecycle hooks
   * for host permission tracking and open-tab script injection.
   */
  function installBackgroundListener(api, options = {}) {
    const logger = options.logger ?? console;
    const handleDialRequest = createDialHandler(api, options);

    function onMessage(message, sender) {
      if (message?.type === "DIAL_NUMBER" && message.phoneNumber) {
        return handleDialRequest(message.phoneNumber, {
          fromDialPage: Boolean(message.fromDialPage),
          hasHistory: Boolean(message.hasHistory),
          sourceTabId: sender?.tab?.id
        }).catch((err) => {
          logger.error("[Fi Web Dialer] Error handling dial request:", err);
          return { ok: false, reason: err?.message || String(err) };
        });
      }

      if (message?.type === "PERMISSION_UPDATED") {
        return syncHostPermissionState(api, options);
      }

      return undefined;
    }

    function syncBadgeOnly() {
      syncHostPermissionState(api, { ...options, injectExisting: false }).catch((err) => {
        logger.warn("[Fi Web Dialer] Failed to sync badge state:", err);
      });
    }

    function onLifecycleSync() {
      syncHostPermissionState(api, options).catch((err) => {
        logger.warn("[Fi Web Dialer] Failed to sync host permission state:", err);
      });
    }

    const addAsyncListener =
      options.addAsyncMessageListener ?? globalScope.FiWebDialer?.addAsyncMessageListener;
    const removeMessageListener =
      typeof addAsyncListener === "function"
        ? addAsyncListener(api.runtime, onMessage)
        : (() => {
            api.runtime.onMessage.addListener(onMessage);
            return () => api.runtime.onMessage.removeListener?.(onMessage);
          })();

    api.runtime.onInstalled?.addListener?.(onLifecycleSync);
    api.runtime.onStartup?.addListener?.(onLifecycleSync);
    api.permissions?.onAdded?.addListener?.(onLifecycleSync);
    api.permissions?.onRemoved?.addListener?.(onLifecycleSync);

    if (options.syncOnInit !== false) {
      syncBadgeOnly();
    }

    return {
      handleDialRequest,
      syncHostPermissionState: () => syncHostPermissionState(api, options),
      uninstall() {
        removeMessageListener();
        api.runtime.onInstalled?.removeListener?.(onLifecycleSync);
        api.runtime.onStartup?.removeListener?.(onLifecycleSync);
        api.permissions?.onAdded?.removeListener?.(onLifecycleSync);
        api.permissions?.onRemoved?.removeListener?.(onLifecycleSync);
      }
    };
  }

  const exported = {
    FI_WEB_CALLS_URL,
    ACTIVE_CALLS_URL_PATTERNS,
    MESSAGES_BASE_PATTERN,
    DEFAULT_DIALER_SCRIPT_FILES,
    DEFAULT_INTERCEPTOR_SCRIPT_FILES,
    DEFAULT_MAIN_HOOK_FILES,
    waitForTabComplete,
    focusTabAndWindow,
    findActiveDialerTab,
    sendPopulateMessage,
    injectOpenTabs,
    syncHostPermissionState,
    createDialHandler,
    installBackgroundListener
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  globalScope.FiWebDialer = Object.assign(globalScope.FiWebDialer || {}, exported);
})(typeof globalThis !== "undefined" ? globalThis : this);
