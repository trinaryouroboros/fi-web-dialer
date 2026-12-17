(function (globalScope) {
  "use strict";

  /**
   * Extracts and normalizes a phone number from a protocol handler URL query string
   * (e.g., `dial.html?tel=tel%3A%2B15558675309`).
   */
  function extractTelFromQuery(search, sanitizePhoneNumber) {
    if (typeof sanitizePhoneNumber !== "function") {
      throw new Error("extractTelFromQuery requires sanitizePhoneNumber.");
    }
    const params = new URLSearchParams(typeof search === "string" ? search : "");
    const rawTel = params.get("tel");
    if (!rawTel) {
      return "";
    }
    const normalizedInput = /^\s*tel:/i.test(rawTel) ? rawTel : `tel:${rawTel}`;
    return sanitizePhoneNumber(normalizedInput);
  }

  /**
   * Restores the original tab page via history back when `dial.html` navigated an
   * existing tab, or closes the tab only if `dial.html` opened in a fresh tab.
   */
  async function restoreOrCloseHandlerTab({ win, tabs, hasHistory }) {
    if (hasHistory) {
      if (typeof tabs?.getCurrent === "function" && typeof tabs?.goBack === "function") {
        try {
          const currentTab = await tabs.getCurrent();
          if (currentTab?.id !== undefined) {
            await tabs.goBack(currentTab.id);
            return;
          }
        } catch {
          // Fall back to window.history.back()
        }
      }
      win?.history?.back?.();
      return;
    }

    if (typeof tabs?.getCurrent === "function" && typeof tabs?.remove === "function") {
      try {
        const currentTab = await tabs.getCurrent();
        if (currentTab?.id !== undefined) {
          await tabs.remove(currentTab.id);
          return;
        }
      } catch {
        // Fall through to window.close()
      }
    }
    win?.close?.();
  }

  /**
   * Handles incoming `protocol_handlers` navigations by forwarding the parsed
   * phone number to `DIAL_NUMBER` and preserving any prior tab history.
   */
  async function runDialPage(options = {}) {
    const loc = options.location ?? globalScope.location;
    const win = options.window ?? globalScope;
    const api = options.api ?? globalScope.FiWebDialer?.getWebExtApi?.(globalScope);
    const runtime = options.runtime ?? api?.runtime;
    const tabs = options.tabs ?? api?.tabs;
    const sanitize = options.sanitizePhoneNumber ?? globalScope.FiWebDialer?.sanitizePhoneNumber;
    const onStatus = options.onStatus;

    const phoneNumber = extractTelFromQuery(loc?.search || "", sanitize);
    if (!phoneNumber) {
      onStatus?.("No valid phone number was provided in this tel: link.");
      return { ok: false, reason: "invalid_tel_param" };
    }

    const hasHistory = Number(win?.history?.length ?? 0) > 1;
    onStatus?.(`Opening ${phoneNumber} in Fi Web Calls...`);

    let response = null;
    try {
      response = await runtime.sendMessage({
        type: "DIAL_NUMBER",
        phoneNumber,
        fromDialPage: true,
        hasHistory
      });
    } finally {
      if (!response?.tabHandled) {
        await restoreOrCloseHandlerTab({ win, tabs, hasHistory });
      }
    }

    return { ok: true, phoneNumber, hasHistory, response };
  }

  const exported = {
    extractTelFromQuery,
    runDialPage
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  globalScope.FiWebDialer = Object.assign(globalScope.FiWebDialer || {}, exported);
})(typeof globalThis !== "undefined" ? globalThis : this);
