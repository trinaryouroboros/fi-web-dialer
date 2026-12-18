(function (globalScope) {
  "use strict";

  const DIALER_INPUT_SELECTORS = [
    'input[type="tel"]',
    'input[placeholder*="phone number" i]',
    'input[placeholder*="name or phone" i]',
    'input[aria-label*="phone" i]',
    'input[aria-label*="number" i]',
    'input[placeholder*="phone" i]',
    'input[placeholder*="number" i]',
    'input[aria-label*="dial" i]',
    'input[placeholder*="dial" i]',
    'input[role="combobox"][aria-label*="call" i]'
  ];

  const MAKE_CALL_SELECTORS = [
    'a[href$="/calls/new"]',
    'a[href*="/calls/new"]',
    'button[aria-label*="make a call" i]',
    'a[aria-label*="make a call" i]',
    '[role="button"][aria-label*="make a call" i]',
    'button[aria-label*="new call" i]',
    'a[aria-label*="new call" i]'
  ];

  const MAKE_CALL_TEXT_RE = /\b(?:make a call|new call|start a? ?call)\b/i;

  const CALLS_NAV_SELECTORS = [
    'a[href$="/calls"]',
    'a[href*="/fiwebcalls/calls"]',
    'a[href*="/web/calls"]',
    '[role="tab"][aria-label*="Calls" i]',
    'button[aria-label="Calls" i]'
  ];

  const EXCLUDED_ARIA_RE = /\b(?:google account|account|profile|sign out|google apps|settings|menu|help)\b/i;

  const installedTargets = new WeakSet();

  function isElementCandidateVisible(el, doc) {
    if (!el || el.disabled || el.hidden) {
      return false;
    }
    if (typeof el.getAttribute === "function" && el.getAttribute("aria-hidden") === "true") {
      return false;
    }
    if (el.style?.display === "none" || el.style?.visibility === "hidden") {
      return false;
    }

    if (typeof el.checkVisibility === "function") {
      try {
        if (!el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true })) {
          return false;
        }
      } catch {
        // Ignore non-standard implementations
      }
    }

    const view = doc?.defaultView ?? globalScope;
    if (typeof view?.getComputedStyle === "function") {
      try {
        const style = view.getComputedStyle(el);
        if (style && (style.display === "none" || style.visibility === "hidden")) {
          return false;
        }
      } catch {
        // Ignore non-DOM mock elements
      }
    }

    return true;
  }

  function isInsideHeaderOrAccountUi(el) {
    let cur = el;
    while (cur) {
      const role = typeof cur.getAttribute === "function" ? cur.getAttribute("role") : null;
      const id = typeof cur.getAttribute === "function" ? cur.getAttribute("id") : null;
      if (role === "banner" || id === "gb") {
        return true;
      }
      cur = cur.parentNode || cur.host || null;
    }
    return false;
  }

  function getResolvedAnchorUrl(el, doc) {
    const rawHref =
      (typeof el?.getAttribute === "function" ? el.getAttribute("href") : null) ??
      (typeof el?.href === "string" ? el.href : null);
    if (!rawHref) return null;

    const baseHref = doc?.location?.href || "https://messages.google.com/fiwebcalls";
    try {
      return new URL(rawHref, baseHref);
    } catch {
      return null;
    }
  }

  function isAllowedSameOriginNav(el, doc, pathRegex) {
    if (isInsideHeaderOrAccountUi(el)) {
      return false;
    }
    const aria = typeof el?.getAttribute === "function" ? el.getAttribute("aria-label") : null;
    if (aria && EXCLUDED_ARIA_RE.test(aria)) {
      return false;
    }

    const tag = typeof el?.tagName === "string" ? el.tagName.toUpperCase() : "";
    if (tag === "A") {
      const parsed = getResolvedAnchorUrl(el, doc);
      if (!parsed) return false;
      const baseOrigin = doc?.location?.origin || "https://messages.google.com";
      if (parsed.origin !== baseOrigin && parsed.hostname !== "messages.google.com") {
        return false;
      }
      if (pathRegex && !pathRegex.test(parsed.pathname)) {
        return false;
      }
    }
    return true;
  }

  function findFirstDeepMatch(root, matcher, doc = root?.ownerDocument || root) {
    if (!root || typeof root.querySelectorAll !== "function") {
      return null;
    }

    const direct = matcher(root, doc);
    if (direct) {
      return direct;
    }

    const elements = root.querySelectorAll("*");
    for (const el of elements) {
      if (el.shadowRoot) {
        const shadowMatch = findFirstDeepMatch(el.shadowRoot, matcher, doc);
        if (shadowMatch) {
          return shadowMatch;
        }
      }
    }

    return null;
  }

  /**
   * Traverses light DOM and nested open Shadow DOM roots for the first matching
   * visible candidate element.
   */
  function querySelectorDeep(
    selector,
    root = globalScope.document,
    doc = root?.ownerDocument || root,
    extraFilter = null
  ) {
    return findFirstDeepMatch(
      root,
      (scopeRoot, scopeDoc) => {
        const matches = scopeRoot.querySelectorAll(selector);
        for (const match of matches) {
          if (!isElementCandidateVisible(match, scopeDoc)) continue;
          if (extraFilter && !extraFilter(match, scopeDoc)) continue;
          return match;
        }
        return null;
      },
      doc
    );
  }

  function findVisibleBySelectors(selectors, root, extraFilter = null) {
    if (!root) return null;
    const doc = root.ownerDocument || root;
    for (const selector of selectors) {
      const match = querySelectorDeep(selector, root, doc, extraFilter);
      if (match) {
        return match;
      }
    }
    return null;
  }

  function findDialerInput(root = globalScope.document) {
    return findVisibleBySelectors(DIALER_INPUT_SELECTORS, root);
  }

  function isIconNode(node) {
    if (!node || typeof node.tagName !== "string") return false;
    const tag = node.tagName.toUpperCase();
    if (tag === "MAT-ICON" || tag === "SVG") return true;
    if (typeof node.getAttribute === "function") {
      if (node.getAttribute("aria-hidden") === "true") return true;
      const cls = node.getAttribute("class") || "";
      if (/\b(?:material-icons|material-symbols|google-material-icons)\b/i.test(cls)) {
        return true;
      }
    }
    return false;
  }

  function collectReadableText(node) {
    if (!node) return "";
    // Real DOM Text node (nodeType === 3)
    if (node.nodeType === 3) {
      return node.nodeValue || "";
    }
    if (isIconNode(node)) {
      return "";
    }
    const childNodes = node.childNodes;
    if (childNodes && childNodes.length > 0) {
      let out = "";
      for (const child of childNodes) {
        out += " " + collectReadableText(child);
      }
      return out;
    }
    const children = node.children;
    if (children && children.length > 0) {
      let out = "";
      for (const child of children) {
        out += " " + collectReadableText(child);
      }
      if (out.trim()) return out;
    }
    return (
      (typeof node.textContent === "string" && node.textContent) ||
      (typeof node.innerText === "string" && node.innerText) ||
      ""
    );
  }

  function getNormalizedElementText(el) {
    return collectReadableText(el).replace(/\s+/g, " ").trim();
  }

  /**
   * Finds the "Make a call" / "New call" trigger on Google Fi / Messages Web Calls,
   * ignoring header/account links and stripping Material icon ligatures.
   */
  function findMakeCallButton(root = globalScope.document) {
    if (!root) return null;

    const bySelector = findVisibleBySelectors(MAKE_CALL_SELECTORS, root, (el, doc) =>
      isAllowedSameOriginNav(el, doc, /\/calls\/new\/?$/i)
    );
    if (bySelector) {
      return bySelector;
    }

    const doc = root.ownerDocument || root;
    return findFirstDeepMatch(
      root,
      (scopeRoot, scopeDoc) => {
        const candidates = scopeRoot.querySelectorAll('a, button, [role="button"]');
        for (const el of candidates) {
          if (!isElementCandidateVisible(el, scopeDoc)) continue;
          if (!isAllowedSameOriginNav(el, scopeDoc, null)) continue;

          const aria = typeof el.getAttribute === "function" ? el.getAttribute("aria-label") : "";
          const text = getNormalizedElementText(el);
          const candidateLabel =
            (aria && MAKE_CALL_TEXT_RE.test(aria) && aria) ||
            (text && text.length <= 40 && MAKE_CALL_TEXT_RE.test(text) && text);
          if (candidateLabel) {
            return el;
          }
        }
        return null;
      },
      doc
    );
  }

  function findCallsNavButton(root = globalScope.document) {
    return findVisibleBySelectors(CALLS_NAV_SELECTORS, root, (el, doc) =>
      isAllowedSameOriginNav(el, doc, /\/calls\/?$/i)
    );
  }

  function triggerElementClick(el) {
    if (!el) return;
    if (typeof el.click === "function") {
      el.click();
      return;
    }
    const EventCtor = el.ownerDocument?.defaultView?.Event ?? globalScope.Event;
    if (typeof el.dispatchEvent === "function" && typeof EventCtor === "function") {
      el.dispatchEvent(new EventCtor("click", { bubbles: true, composed: true, cancelable: true }));
    }
  }

  function collectShadowRoots(root, out = new Set()) {
    if (!root || typeof root.querySelectorAll !== "function") {
      return out;
    }
    const elements = root.querySelectorAll("*");
    for (const el of elements) {
      if (el.shadowRoot && !out.has(el.shadowRoot)) {
        out.add(el.shadowRoot);
        collectShadowRoots(el.shadowRoot, out);
      }
    }
    return out;
  }

  function isOnMessagesChatRoute(doc) {
    const pathname = doc?.location?.pathname || "";
    return /\/messages(?:\/|$)|\/conversations(?:\/|$)/i.test(pathname);
  }

  function isOnCallsRoute(doc) {
    const pathname = doc?.location?.pathname || "";
    return /\/calls(?:\/|$)/i.test(pathname);
  }

  /**
   * Waits for the Google Fi web dialer `<input>` to appear, automatically clicking
   * "Make a call" (retrying if Angular is still hydrating) to reveal the dialer.
   */
  function waitForDialerInput(options = {}) {
    const doc = options.document ?? globalScope.document;
    const timeoutMs = options.timeoutMs ?? 12000;
    const pollIntervalMs = options.pollIntervalMs ?? 150;
    const makeCallRetryMs = options.makeCallRetryMs ?? 1200;
    const maxMakeCallAttempts = options.maxMakeCallAttempts ?? 3;
    const signal = options.signal;
    const MutationObserverCtor =
      options.MutationObserver ?? doc?.defaultView?.MutationObserver ?? globalScope.MutationObserver;

    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new Error("Dialer lookup was superseded or aborted."));
        return;
      }

      let makeCallAttempts = 0;
      let lastMakeCallClickAt = 0;
      let clickedCallsNav = false;

      function tryAdvanceUi() {
        const existingInput = findDialerInput(doc);
        if (existingInput) {
          return existingInput;
        }

        const makeCallBtn = findMakeCallButton(doc);
        if (makeCallBtn) {
          const now = Date.now();
          const shouldClick =
            makeCallAttempts === 0 ||
            (makeCallAttempts < maxMakeCallAttempts && now - lastMakeCallClickAt >= makeCallRetryMs);
          if (shouldClick) {
            makeCallAttempts += 1;
            lastMakeCallClickAt = now;
            triggerElementClick(makeCallBtn);
            const immediateInput = findDialerInput(doc);
            if (immediateInput) {
              return immediateInput;
            }
          }
          return null;
        }

        if (
          !clickedCallsNav &&
          makeCallAttempts === 0 &&
          !isOnCallsRoute(doc) &&
          !isOnMessagesChatRoute(doc)
        ) {
          const callsNavBtn = findCallsNavButton(doc);
          if (callsNavBtn) {
            clickedCallsNav = true;
            triggerElementClick(callsNavBtn);
          }
        }

        return null;
      }

      const initialInput = tryAdvanceUi();
      if (initialInput) {
        resolve(initialInput);
        return;
      }

      let settled = false;
      const observedRoots = new Set();
      let observer = null;
      let timer = null;
      let pollTimer = null;

      function cleanup() {
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        if (pollTimer !== null) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
        if (observer) {
          observer.disconnect();
          observer = null;
        }
        signal?.removeEventListener?.("abort", onAbort);
      }

      function finish(err, input) {
        if (settled) return;
        settled = true;
        cleanup();
        if (err) {
          reject(err);
        } else {
          resolve(input);
        }
      }

      function onAbort() {
        finish(new Error("Dialer lookup was superseded or aborted."));
      }

      function attachShadowObservers() {
        if (!observer) return;
        for (const shadowRoot of collectShadowRoots(doc)) {
          if (!observedRoots.has(shadowRoot)) {
            observedRoots.add(shadowRoot);
            observer.observe(shadowRoot, { childList: true, subtree: true });
          }
        }
      }

      function checkNow() {
        const found = tryAdvanceUi();
        if (found) {
          finish(null, found);
          return true;
        }
        attachShadowObservers();
        return false;
      }

      signal?.addEventListener?.("abort", onAbort, { once: true });

      if (typeof MutationObserverCtor === "function" && doc?.documentElement) {
        observer = new MutationObserverCtor(() => {
          checkNow();
        });
        observer.observe(doc.documentElement, {
          childList: true,
          subtree: true
        });
        attachShadowObservers();
      }

      if (pollIntervalMs > 0) {
        pollTimer = setInterval(() => {
          checkNow();
        }, pollIntervalMs);
      }

      timer = setTimeout(() => {
        finish(new Error("Dialer input field did not appear before timeout."));
      }, timeoutMs);
    });
  }

  /**
   * Updates an `<input>` using the native prototype setter and dispatches
   * composed `input` + `change` events so Angular/Lit frameworks register it.
   */
  function setFrameworkInputValue(inputElement, value) {
    inputElement.focus?.();

    const ownerWin = inputElement.ownerDocument?.defaultView ?? globalScope;
    const htmlInputProto =
      ownerWin?.HTMLInputElement?.prototype ?? globalScope.HTMLInputElement?.prototype;
    const nativeSetter = htmlInputProto
      ? Object.getOwnPropertyDescriptor(htmlInputProto, "value")?.set
      : undefined;

    if (nativeSetter) {
      nativeSetter.call(inputElement, value);
    } else {
      inputElement.value = value;
    }

    const InputEventCtor = ownerWin?.InputEvent ?? globalScope.InputEvent;
    const EventCtor = ownerWin?.Event ?? globalScope.Event;

    const inputEvent =
      typeof InputEventCtor === "function"
        ? new InputEventCtor("input", {
            bubbles: true,
            composed: true,
            data: value,
            inputType: "insertText"
          })
        : new EventCtor("input", { bubbles: true, composed: true });

    inputElement.dispatchEvent(inputEvent);
    inputElement.dispatchEvent(new EventCtor("change", { bubbles: true, composed: true }));
  }

  /**
   * Registers the content script message handler for checking dialer status and
   * populating the dialer input field.
   */
  function installDialerMessageHandler(options = {}) {
    const doc = options.document ?? globalScope.document;
    const api = options.api ?? globalScope.FiWebDialer?.getWebExtApi?.(globalScope);
    const runtime = options.runtime ?? api?.runtime;
    const logger = options.logger ?? console;

    if (!runtime?.onMessage) {
      throw new Error("installDialerMessageHandler requires runtime.onMessage.");
    }

    const installKey = doc || runtime;
    if (installedTargets.has(installKey)) {
      return { uninstall() {} };
    }

    let activeAbortController = null;

    function onMessage(message) {
      if (message?.type === "CHECK_DIALER_ACTIVE") {
        return Promise.resolve({
          active: Boolean(findDialerInput(doc) || findMakeCallButton(doc))
        });
      }

      if (message?.type !== "POPULATE_DIALER" || !message.phoneNumber) {
        return undefined;
      }

      activeAbortController?.abort();
      activeAbortController = typeof AbortController === "function" ? new AbortController() : null;

      return waitForDialerInput({
        document: doc,
        timeoutMs: options.timeoutMs ?? 12000,
        pollIntervalMs: options.pollIntervalMs ?? 150,
        makeCallRetryMs: options.makeCallRetryMs ?? 1200,
        maxMakeCallAttempts: options.maxMakeCallAttempts ?? 3,
        signal: activeAbortController?.signal
      })
        .then((inputElement) => {
          setFrameworkInputValue(inputElement, message.phoneNumber);
          return { ok: true };
        })
        .catch((err) => {
          logger.warn("[Fi Web Dialer] Could not populate dialer:", err);
          return { ok: false, reason: err?.message || String(err) };
        });
    }

    const addAsyncListener =
      options.addAsyncMessageListener ?? globalScope.FiWebDialer?.addAsyncMessageListener;
    const removeMessageListener =
      typeof addAsyncListener === "function"
        ? addAsyncListener(runtime, onMessage)
        : (() => {
            runtime.onMessage.addListener(onMessage);
            return () => runtime.onMessage.removeListener?.(onMessage);
          })();
    installedTargets.add(installKey);

    return {
      uninstall() {
        activeAbortController?.abort();
        removeMessageListener();
        installedTargets.delete(installKey);
      }
    };
  }

  const exported = {
    DIALER_INPUT_SELECTORS,
    MAKE_CALL_SELECTORS,
    CALLS_NAV_SELECTORS,
    isElementCandidateVisible,
    querySelectorDeep,
    findDialerInput,
    findMakeCallButton,
    findCallsNavButton,
    waitForDialerInput,
    setFrameworkInputValue,
    installDialerMessageHandler
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  globalScope.FiWebDialer = Object.assign(globalScope.FiWebDialer || {}, exported);
})(typeof globalThis !== "undefined" ? globalThis : this);
