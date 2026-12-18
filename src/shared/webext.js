(function (globalScope) {
  "use strict";

  function isThenable(value) {
    return Boolean(value && typeof value.then === "function");
  }

  function promisifyMethod(namespaceObj, methodName, chromeScope) {
    if (!namespaceObj || typeof namespaceObj[methodName] !== "function") {
      return undefined;
    }

    return function promisifiedMethod(...args) {
      let maybePromise;
      try {
        maybePromise = namespaceObj[methodName](...args);
      } catch (err) {
        return Promise.reject(err);
      }

      if (isThenable(maybePromise)) {
        return maybePromise;
      }

      return new Promise((resolve, reject) => {
        namespaceObj[methodName](...args, (result) => {
          const lastError = chromeScope?.runtime?.lastError;
          if (lastError) {
            reject(new Error(lastError.message || String(lastError)));
            return;
          }
          resolve(result);
        });
      });
    };
  }

  function wrapChromeApi(chromeScope) {
    return {
      tabs: chromeScope.tabs
        ? {
            query: promisifyMethod(chromeScope.tabs, "query", chromeScope),
            get: promisifyMethod(chromeScope.tabs, "get", chromeScope),
            getCurrent: promisifyMethod(chromeScope.tabs, "getCurrent", chromeScope),
            create: promisifyMethod(chromeScope.tabs, "create", chromeScope),
            update: promisifyMethod(chromeScope.tabs, "update", chromeScope),
            goBack: promisifyMethod(chromeScope.tabs, "goBack", chromeScope),
            remove: promisifyMethod(chromeScope.tabs, "remove", chromeScope),
            sendMessage: promisifyMethod(chromeScope.tabs, "sendMessage", chromeScope),
            onUpdated: chromeScope.tabs.onUpdated,
            onRemoved: chromeScope.tabs.onRemoved
          }
        : undefined,
      windows: chromeScope.windows
        ? {
            update: promisifyMethod(chromeScope.windows, "update", chromeScope)
          }
        : undefined,
      runtime: chromeScope.runtime
        ? {
            sendMessage: promisifyMethod(chromeScope.runtime, "sendMessage", chromeScope),
            onMessage: chromeScope.runtime.onMessage,
            onInstalled: chromeScope.runtime.onInstalled,
            onStartup: chromeScope.runtime.onStartup
          }
        : undefined,
      scripting: chromeScope.scripting
        ? {
            executeScript: promisifyMethod(chromeScope.scripting, "executeScript", chromeScope)
          }
        : undefined,
      permissions: chromeScope.permissions
        ? {
            contains: promisifyMethod(chromeScope.permissions, "contains", chromeScope),
            request: promisifyMethod(chromeScope.permissions, "request", chromeScope),
            onAdded: chromeScope.permissions.onAdded,
            onRemoved: chromeScope.permissions.onRemoved
          }
        : undefined,
      action: chromeScope.action
        ? {
            setBadgeText: promisifyMethod(chromeScope.action, "setBadgeText", chromeScope),
            setBadgeBackgroundColor: promisifyMethod(
              chromeScope.action,
              "setBadgeBackgroundColor",
              chromeScope
            )
          }
        : undefined
    };
  }

  const chromeWrapperCache = new WeakMap();

  /**
   * Returns a Promise-based WebExtension API object across Firefox (`browser.*`)
   * and Chromium-family (`chrome.*`) browsers.
   */
  function getWebExtApi(scope = globalScope) {
    if (scope?.browser) {
      return scope.browser;
    }
    if (scope?.chrome) {
      let wrapped = chromeWrapperCache.get(scope.chrome);
      if (!wrapped) {
        wrapped = wrapChromeApi(scope.chrome);
        chromeWrapperCache.set(scope.chrome, wrapped);
      }
      return wrapped;
    }
    return null;
  }

  /**
   * Registers an async `runtime.onMessage` handler that supports both Firefox's
   * Promise-returning listeners and Chromium's `return true` + `sendResponse()`.
   */
  function addAsyncMessageListener(runtime, handler, scope = globalScope) {
    function listener(message, sender, sendResponse) {
      const result = handler(message, sender);
      if (!isThenable(result)) {
        return undefined;
      }

      const usePromiseReturn = Boolean(scope?.browser) || typeof sendResponse !== "function";
      if (usePromiseReturn) {
        return result;
      }

      Promise.resolve(result)
        .then((payload) => sendResponse(payload))
        .catch((err) => sendResponse({ ok: false, reason: err?.message || String(err) }));
      return true;
    }

    runtime.onMessage.addListener(listener);
    return () => {
      runtime.onMessage.removeListener?.(listener);
    };
  }

  const exported = {
    getWebExtApi,
    addAsyncMessageListener
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  globalScope.FiWebDialer = Object.assign(globalScope.FiWebDialer || {}, exported);
})(typeof globalThis !== "undefined" ? globalThis : this);
