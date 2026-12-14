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
    'a[href*="/calls/new"]',
    'button[aria-label*="make a call" i]',
    'a[aria-label*="make a call" i]',
    '[role="button"][aria-label*="make a call" i]',
    'button[aria-label*="new call" i]',
    'a[aria-label*="new call" i]'
  ];

  const MAKE_CALL_TEXT_RE = /^(?:make a call|new call|start a? ?call)$/i;

  const CALLS_NAV_SELECTORS = [
    'a[href$="/calls"]',
    'a[href*="/fiwebcalls/calls"]:not([href*="/calls/new"])',
    'a[href*="/web/calls"]:not([href*="/calls/new"])',
    '[role="tab"][aria-label*="Calls" i]',
    'button[aria-label="Calls" i]'
  ];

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
  function querySelectorDeep(selector, root = globalScope.document, doc = root?.ownerDocument || root) {
    return findFirstDeepMatch(
      root,
      (scopeRoot, scopeDoc) => {
        const matches = scopeRoot.querySelectorAll(selector);
        for (const match of matches) {
          if (isElementCandidateVisible(match, scopeDoc)) {
            return match;
          }
        }
        return null;
      },
      doc
    );
  }

  function findVisibleBySelectors(selectors, root) {
    if (!root) return null;
    const doc = root.ownerDocument || root;
    for (const selector of selectors) {
      const match = querySelectorDeep(selector, root, doc);
      if (match) {
        return match;
      }
    }
    return null;
  }

  function findDialerInput(root = globalScope.document) {
    return findVisibleBySelectors(DIALER_INPUT_SELECTORS, root);
  }

  function getNormalizedElementText(el) {
    const raw =
      (typeof el?.textContent === "string" && el.textContent) ||
      (typeof el?.innerText === "string" && el.innerText) ||
      "";
    return raw.replace(/\s+/g, " ").trim();
  }

  /**
   * Finds the "Make a call" / "New call" trigger on Google Fi / Messages Web Calls.
   */
  function findMakeCallButton(root = globalScope.document) {
    if (!root) return null;

    const bySelector = findVisibleBySelectors(MAKE_CALL_SELECTORS, root);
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
          const text = getNormalizedElementText(el);
          if (MAKE_CALL_TEXT_RE.test(text)) {
            return el;
          }
        }
        return null;
      },
      doc
    );
  }

  function findCallsNavButton(root = globalScope.document) {
    return findVisibleBySelectors(CALLS_NAV_SELECTORS, root);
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

  /**
   * Waits for the Google Fi web dialer `<input>` to appear, automatically clicking
   * "Make a call" (if shown) to reveal the dialer entry screen.
   */
  function waitForDialerInput(options = {}) {
    const doc = options.document ?? globalScope.document;
    const timeoutMs = options.timeoutMs ?? 12000;
    const pollIntervalMs = options.pollIntervalMs ?? 150;
    const signal = options.signal;
    const MutationObserverCtor =
      options.MutationObserver ?? doc?.defaultView?.MutationObserver ?? globalScope.MutationObserver;

    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new Error("Dialer lookup was superseded or aborted."));
        return;
      }

      let clickedMakeCall = false;
      let clickedCallsNav = false;

      function tryAdvanceUi() {
        const existingInput = findDialerInput(doc);
        if (existingInput) {
          return existingInput;
        }

        if (!clickedMakeCall) {
          const makeCallBtn = findMakeCallButton(doc);
          if (makeCallBtn) {
            clickedMakeCall = true;
            triggerElementClick(makeCallBtn);
            const immediateInput = findDialerInput(doc);
            if (immediateInput) {
              return immediateInput;
            }
          }
        }

        if (!clickedCallsNav && !clickedMakeCall && !isOnMessagesChatRoute(doc)) {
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

    runtime.onMessage.addListener(onMessage);
    installedTargets.add(installKey);

    return {
      uninstall() {
        activeAbortController?.abort();
        runtime.onMessage.removeListener?.(onMessage);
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
