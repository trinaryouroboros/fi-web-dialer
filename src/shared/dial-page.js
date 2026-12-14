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
   * Handles incoming `protocol_handlers` navigations by forwarding the parsed
   * phone number to `DIAL_NUMBER` and closing the temporary handler tab.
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

    onStatus?.(`Opening ${phoneNumber} in Fi Web Calls...`);

    let response = null;
    try {
      response = await runtime.sendMessage({
        type: "DIAL_NUMBER",
        phoneNumber
      });
    } finally {
      if (typeof tabs?.getCurrent === "function" && typeof tabs?.remove === "function") {
        try {
          const currentTab = await tabs.getCurrent();
          if (currentTab?.id !== undefined) {
            await tabs.remove(currentTab.id);
          }
        } catch {
          win?.close?.();
        }
      } else {
        win?.close?.();
      }
    }

    return { ok: true, phoneNumber, response };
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
