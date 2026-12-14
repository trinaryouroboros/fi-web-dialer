(function (globalScope) {
  "use strict";

  const TEL_EVENT_NAME = "fi-web-dialer:tel-request";
  const installedDocuments = new WeakSet();

  /**
   * Installs a capture-phase click listener (on `window` when available, else `document`)
   * plus a listener for MAIN-world programmatic `tel:` events, forwarding normalized
   * phone numbers to the extension background script.
   */
  function installTelInterceptor(options = {}) {
    const doc = options.document ?? globalScope.document;
    const win = options.window ?? doc?.defaultView ?? null;
    const clickTarget =
      win && typeof win.addEventListener === "function" ? win : doc;
    const api = options.api ?? globalScope.FiWebDialer?.getWebExtApi?.(globalScope);
    const runtime = options.runtime ?? api?.runtime;
    const findAnchor = options.findTelAnchorFromEvent ?? globalScope.FiWebDialer?.findTelAnchorFromEvent;
    const sanitize = options.sanitizePhoneNumber ?? globalScope.FiWebDialer?.sanitizePhoneNumber;
    const logger = options.logger ?? console;
    const dedupeWindowMs = options.dedupeWindowMs ?? 350;

    if (!doc || typeof doc.addEventListener !== "function") {
      throw new Error("installTelInterceptor requires a document with addEventListener.");
    }
    if (!runtime || typeof runtime.sendMessage !== "function") {
      throw new Error("installTelInterceptor requires runtime.sendMessage.");
    }
    if (typeof findAnchor !== "function") {
      throw new Error("installTelInterceptor requires findTelAnchorFromEvent.");
    }
    if (typeof sanitize !== "function") {
      throw new Error("installTelInterceptor requires sanitizePhoneNumber.");
    }

    if (installedDocuments.has(doc)) {
      return { uninstall() {} };
    }

    let lastSentNumber = "";
    let lastSentAt = 0;

    function dispatchDialNumber(phoneNumber) {
      const now = Date.now();
      if (phoneNumber === lastSentNumber && now - lastSentAt < dedupeWindowMs) {
        return;
      }
      lastSentNumber = phoneNumber;
      lastSentAt = now;

      Promise.resolve(
        runtime.sendMessage({
          type: "DIAL_NUMBER",
          phoneNumber
        })
      ).catch((err) => {
        logger.error("[Fi Web Dialer] Failed to send message to background:", err);
      });
    }

    function handleClick(event) {
      if (!event || event.defaultPrevented) {
        return;
      }

      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }

      const resolved = findAnchor(event);
      if (!resolved || !resolved.phoneNumber) {
        return;
      }

      event.preventDefault();
      event.stopImmediatePropagation?.();
      event.stopPropagation();

      dispatchDialNumber(resolved.phoneNumber);
    }

    function handleProgrammaticTel(event) {
      const rawHref = event?.detail?.href;
      const phoneNumber = sanitize(rawHref);
      if (!phoneNumber) {
        return;
      }

      event.preventDefault();
      event.stopImmediatePropagation?.();
      event.stopPropagation();

      dispatchDialNumber(phoneNumber);
    }

    clickTarget.addEventListener("click", handleClick, true);
    doc.addEventListener(TEL_EVENT_NAME, handleProgrammaticTel, true);
    installedDocuments.add(doc);

    return {
      uninstall() {
        clickTarget.removeEventListener?.("click", handleClick, true);
        doc.removeEventListener?.(TEL_EVENT_NAME, handleProgrammaticTel, true);
        installedDocuments.delete(doc);
      }
    };
  }

  const exported = {
    TEL_EVENT_NAME,
    installTelInterceptor
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  globalScope.FiWebDialer = Object.assign(globalScope.FiWebDialer || {}, exported);
})(typeof globalThis !== "undefined" ? globalThis : this);
