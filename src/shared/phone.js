(function (globalScope) {
  "use strict";

  const TEL_SCHEME_PREFIX = /^\s*tel:(?:\/\/)?/i;

  /**
   * Extracts and normalizes a phone number from a `tel:` href.
   * Strips RFC 3966 parameters (`;ext=...`), DTMF pause suffixes (`,...`),
   * and formatting punctuation while keeping digits and an optional leading `+`.
   */
  function sanitizePhoneNumber(rawHref) {
    if (typeof rawHref !== "string" || !TEL_SCHEME_PREFIX.test(rawHref)) {
      return "";
    }

    const withoutScheme = rawHref.replace(TEL_SCHEME_PREFIX, "");
    let decoded = withoutScheme;
    try {
      decoded = decodeURIComponent(withoutScheme);
    } catch {
      // Keep original string if URI contains malformed percent escapes
    }

    const baseNumber = decoded.trim().split(/[;,]/)[0].trim();
    if (!baseNumber) {
      return "";
    }

    const hasPlus = baseNumber.startsWith("+");
    const digitsOnly = baseNumber.replace(/\D/g, "");
    if (!digitsOnly) {
      return "";
    }

    return hasPlus ? `+${digitsOnly}` : digitsOnly;
  }

  function getAnchorHrefAttribute(node) {
    if (!node) return null;
    if (typeof node.getAttribute === "function") {
      return node.getAttribute("href");
    }
    return typeof node.href === "string" ? node.href : null;
  }

  function isAnchorElement(node) {
    return Boolean(node && typeof node.tagName === "string" && node.tagName.toUpperCase() === "A");
  }

  /**
   * Resolves the clicked `<a href="tel:...">` from a click event,
   * traversing `composedPath()` first so links inside open Shadow DOM work too.
   */
  function findTelAnchorFromEvent(event) {
    if (!event) return null;

    if (typeof event.composedPath === "function") {
      const path = event.composedPath();
      for (const node of path) {
        if (!isAnchorElement(node)) continue;
        const rawHref = getAnchorHrefAttribute(node);
        if (typeof rawHref === "string" && TEL_SCHEME_PREFIX.test(rawHref)) {
          return {
            anchor: node,
            rawHref,
            phoneNumber: sanitizePhoneNumber(rawHref)
          };
        }
      }
    }

    const fallbackAnchor = event.target?.closest?.("a[href]");
    if (!fallbackAnchor) return null;

    const rawHref = getAnchorHrefAttribute(fallbackAnchor);
    if (typeof rawHref !== "string" || !TEL_SCHEME_PREFIX.test(rawHref)) {
      return null;
    }

    return {
      anchor: fallbackAnchor,
      rawHref,
      phoneNumber: sanitizePhoneNumber(rawHref)
    };
  }

  const exported = {
    sanitizePhoneNumber,
    findTelAnchorFromEvent
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  globalScope.FiWebDialer = Object.assign(globalScope.FiWebDialer || {}, exported);
})(typeof globalThis !== "undefined" ? globalThis : this);
