(function (globalScope) {
  "use strict";

  const TEL_EVENT_NAME = "fi-web-dialer:tel-request";
  const TEL_SCHEME_PREFIX = /^\s*tel:(?:\/\/)?/i;
  const HOOKED_SYMBOL = Symbol.for("fiWebDialerMainWorldHooked");

  function dispatchTelRequest(doc, href) {
    if (!doc || typeof doc.dispatchEvent !== "function") {
      return false;
    }
    const CustomEventCtor = doc.defaultView?.CustomEvent ?? globalScope.CustomEvent;
    if (typeof CustomEventCtor !== "function") {
      return false;
    }
    const ev = new CustomEventCtor(TEL_EVENT_NAME, {
      bubbles: true,
      cancelable: true,
      detail: { href }
    });
    return !doc.dispatchEvent(ev);
  }

  /**
   * Installs minimal MAIN-world hooks to intercept programmatic `tel:` dispatches
   * that bypass DOM click propagation (detached `a.click()`, `window.open("tel:...")`,
   * and `<iframe src="tel:...">`).
   */
  function installMainWorldTelHooks(options = {}) {
    const win = options.window ?? globalScope;
    const doc = options.document ?? win?.document;

    if (!win || !doc || win[HOOKED_SYMBOL]) {
      return { uninstall() {} };
    }

    const AnchorCtor = win.HTMLAnchorElement;
    const IframeCtor = win.HTMLIFrameElement;
    const origAnchorClick = AnchorCtor?.prototype?.click;
    const origWindowOpen = typeof win.open === "function" ? win.open : null;
    const iframeSrcDesc = IframeCtor?.prototype
      ? Object.getOwnPropertyDescriptor(IframeCtor.prototype, "src")
      : null;

    if (AnchorCtor?.prototype && typeof origAnchorClick === "function") {
      AnchorCtor.prototype.click = function patchedAnchorClick(...args) {
        const href =
          (typeof this?.getAttribute === "function" ? this.getAttribute("href") : null) ||
          (typeof this?.href === "string" ? this.href : "");
        if (!this?.isConnected && TEL_SCHEME_PREFIX.test(href)) {
          if (dispatchTelRequest(doc, href)) {
            return;
          }
        }
        return origAnchorClick.apply(this, args);
      };
    }

    if (origWindowOpen) {
      win.open = function patchedWindowOpen(url, ...rest) {
        if (typeof url === "string" && TEL_SCHEME_PREFIX.test(url)) {
          if (dispatchTelRequest(doc, url)) {
            return null;
          }
        }
        return origWindowOpen.call(this, url, ...rest);
      };
    }

    if (iframeSrcDesc?.set && IframeCtor?.prototype) {
      Object.defineProperty(IframeCtor.prototype, "src", {
        configurable: true,
        enumerable: iframeSrcDesc.enumerable,
        get: iframeSrcDesc.get,
        set(value) {
          if (typeof value === "string" && TEL_SCHEME_PREFIX.test(value)) {
            if (dispatchTelRequest(doc, value)) {
              return;
            }
          }
          return iframeSrcDesc.set.call(this, value);
        }
      });
    }

    win[HOOKED_SYMBOL] = true;

    return {
      uninstall() {
        if (AnchorCtor?.prototype && typeof origAnchorClick === "function") {
          AnchorCtor.prototype.click = origAnchorClick;
        }
        if (origWindowOpen) {
          win.open = origWindowOpen;
        }
        if (iframeSrcDesc && IframeCtor?.prototype) {
          Object.defineProperty(IframeCtor.prototype, "src", iframeSrcDesc);
        }
        delete win[HOOKED_SYMBOL];
      }
    };
  }

  const exported = {
    TEL_EVENT_NAME,
    installMainWorldTelHooks
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  globalScope.FiWebDialer = Object.assign(globalScope.FiWebDialer || {}, exported);
})(typeof globalThis !== "undefined" ? globalThis : this);
