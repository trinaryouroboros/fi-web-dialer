(function (globalScope) {
  "use strict";

  const TEL_SCHEME_PREFIX = /^\s*tel:(?:\/\/)?/i;
  const CALL_ARIA_RE = /\bcall\b/i;
  const NON_DIAL_ACTION_RE = /\b(?:copy|edit|delete|remove|block|cancel|close|history|log|voicemail|mute|hold)\b/i;
  const PHONE_CANDIDATE_RE = /(\+?\d[\d().\-\s]{5,}\d)/;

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

  function isEditableElement(node) {
    if (!node || typeof node.tagName !== "string") return false;
    const tag = node.tagName.toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      return true;
    }
    if (typeof node.getAttribute === "function" && node.getAttribute("contenteditable") === "true") {
      return true;
    }
    return false;
  }

  function extractAtLeastSevenDigitPhone(rawCandidate) {
    if (typeof rawCandidate !== "string") return "";
    const match = rawCandidate.match(PHONE_CANDIDATE_RE);
    if (!match) return "";
    const normalized = sanitizePhoneNumber(`tel:${match[1]}`);
    const digitCount = normalized.replace(/\D/g, "").length;
    return digitCount >= 7 ? normalized : "";
  }

  /**
   * Detects accessible call triggers used on pages like Google Search
   * (e.g., `<span aria-label="Call Phone Number (631) 669-1055">` or
   * `[data-dtype="d3ph"]` / `[data-phone-number]`) outside `messages.google.com`.
   */
  function extractPhoneFromAccessibleCallNode(node) {
    if (!node || typeof node.getAttribute !== "function" || isEditableElement(node)) {
      return "";
    }

    const hostname = node.ownerDocument?.location?.hostname || "";
    if (hostname === "messages.google.com") {
      return "";
    }

    for (const attr of ["data-phone-number", "data-tel"]) {
      const val = node.getAttribute(attr);
      if (val) {
        const parsed = extractAtLeastSevenDigitPhone(val);
        if (parsed) return parsed;
      }
    }

    const tag = typeof node.tagName === "string" ? node.tagName.toUpperCase() : "";
    const role = node.getAttribute("role") || "";
    const isInteractive =
      tag === "A" ||
      tag === "BUTTON" ||
      role === "button" ||
      node.getAttribute("jsaction") !== null;
    if (isInteractive) {
      const dataNum = node.getAttribute("data-number");
      if (dataNum) {
        const parsed = extractAtLeastSevenDigitPhone(dataNum);
        if (parsed) return parsed;
      }
    }

    const ariaLabel = node.getAttribute("aria-label") || "";
    if (ariaLabel && CALL_ARIA_RE.test(ariaLabel) && !NON_DIAL_ACTION_RE.test(ariaLabel)) {
      const parsed = extractAtLeastSevenDigitPhone(ariaLabel);
      if (parsed) return parsed;
    }

    const dtype = node.getAttribute("data-dtype") || node.getAttribute("data-local-attribute") || "";
    if (dtype === "d3ph") {
      const dataNum = node.getAttribute("data-number") || "";
      const fromData = extractAtLeastSevenDigitPhone(dataNum);
      if (fromData) return fromData;

      const text = typeof node.textContent === "string" ? node.textContent : "";
      const fromText = extractAtLeastSevenDigitPhone(text);
      if (fromText) return fromText;
    }

    return "";
  }

  function collectEventNodes(event) {
    if (typeof event.composedPath === "function") {
      const path = event.composedPath();
      if (Array.isArray(path) && path.length > 0) {
        return path;
      }
    }
    const nodes = [];
    let cur = event.target;
    while (cur) {
      nodes.push(cur);
      cur = cur.parentNode || cur.host || null;
    }
    return nodes;
  }

  /**
   * Resolves the clicked `<a href="tel:...">` or accessible call trigger from a
   * click event, traversing `composedPath()` first so Shadow DOM links work too.
   */
  function findTelAnchorFromEvent(event) {
    if (!event) return null;

    const nodes = collectEventNodes(event);

    for (const node of nodes) {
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

    const fallbackAnchor = event.target?.closest?.("a[href]");
    if (fallbackAnchor) {
      const rawHref = getAnchorHrefAttribute(fallbackAnchor);
      if (typeof rawHref === "string" && TEL_SCHEME_PREFIX.test(rawHref)) {
        return {
          anchor: fallbackAnchor,
          rawHref,
          phoneNumber: sanitizePhoneNumber(rawHref)
        };
      }
    }

    for (const node of nodes) {
      if (isEditableElement(node)) {
        return null;
      }
      const phoneNumber = extractPhoneFromAccessibleCallNode(node);
      if (phoneNumber) {
        return {
          anchor: node,
          rawHref: `tel:${phoneNumber}`,
          phoneNumber
        };
      }
    }

    return null;
  }

  const exported = {
    sanitizePhoneNumber,
    extractPhoneFromAccessibleCallNode,
    findTelAnchorFromEvent
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  globalScope.FiWebDialer = Object.assign(globalScope.FiWebDialer || {}, exported);
})(typeof globalThis !== "undefined" ? globalThis : this);
