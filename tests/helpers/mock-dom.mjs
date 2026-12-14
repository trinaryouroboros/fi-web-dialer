export class MockEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = Boolean(init.bubbles);
    this.composed = Boolean(init.composed);
    this.button = init.button ?? 0;
    this.metaKey = Boolean(init.metaKey);
    this.ctrlKey = Boolean(init.ctrlKey);
    this.shiftKey = Boolean(init.shiftKey);
    this.altKey = Boolean(init.altKey);
    this.defaultPrevented = false;
    this.propagationStopped = false;
    this.target = init.target ?? null;
    this._composedPath = init.composedPath ?? null;
  }

  preventDefault() {
    this.defaultPrevented = true;
  }

  stopPropagation() {
    this.propagationStopped = true;
  }

  composedPath() {
    if (Array.isArray(this._composedPath)) {
      return this._composedPath;
    }
    const path = [];
    let current = this.target;
    while (current) {
      path.push(current);
      current = current.parentNode || current.host || null;
    }
    return path;
  }
}

export class MockInputEvent extends MockEvent {
  constructor(type, init = {}) {
    super(type, init);
    this.data = init.data ?? null;
    this.inputType = init.inputType ?? "";
  }
}

export class MockShadowRoot {
  constructor(host) {
    this.host = host;
    this.children = [];
    this.ownerDocument = host.ownerDocument;
  }

  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  querySelectorAll(selector) {
    return queryInSubtree(this.children, selector);
  }
}

export class MockElement {
  constructor(tagName, ownerDocument, attrs = {}) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.attributes = new Map();
    for (const [k, v] of Object.entries(attrs)) {
      this.attributes.set(k.toLowerCase(), String(v));
    }
    this.children = [];
    this.parentNode = null;
    this.shadowRoot = null;
    this.style = {};
    this.disabled = Boolean(attrs.disabled);
    this.hidden = Boolean(attrs.hidden);
    this.textContent = attrs.textContent ? String(attrs.textContent) : "";
    this.focused = false;
    this.clicked = 0;
    this.listeners = new Map();
    this.dispatchedEvents = [];
  }

  getAttribute(name) {
    return this.attributes.get(String(name).toLowerCase()) ?? null;
  }

  setAttribute(name, value) {
    this.attributes.set(String(name).toLowerCase(), String(value));
  }

  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  attachShadow({ mode = "open" } = {}) {
    if (mode !== "open") return null;
    this.shadowRoot = new MockShadowRoot(this);
    return this.shadowRoot;
  }

  focus() {
    this.focused = true;
  }

  click() {
    this.clicked += 1;
    this.dispatchEvent(new MockEvent("click", { bubbles: true, composed: true, cancelable: true }));
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, []);
    }
    this.listeners.get(type).push(fn);
  }

  dispatchEvent(event) {
    event.target = event.target ?? this;
    this.dispatchedEvents.push(event);
    for (const fn of this.listeners.get(event.type) || []) {
      fn(event);
    }
    return !event.defaultPrevented;
  }

  closest(selector) {
    let cur = this;
    while (cur && cur instanceof MockElement) {
      if (matchesSimpleSelector(cur, selector)) {
        return cur;
      }
      cur = cur.parentNode;
    }
    return null;
  }

  querySelectorAll(selector) {
    return queryInSubtree(this.children, selector);
  }
}

export class MockHTMLInputElement extends MockElement {
  constructor(ownerDocument, attrs = {}) {
    super("input", ownerDocument, attrs);
    this._nativeValue = attrs.value ? String(attrs.value) : "";
    this.nativeSetterCalls = 0;
  }

  get value() {
    return this._nativeValue;
  }

  set value(next) {
    this.nativeSetterCalls += 1;
    this._nativeValue = String(next);
  }
}

export class MockMutationObserver {
  static instances = [];

  constructor(callback) {
    this.callback = callback;
    this.observedTargets = [];
    this.disconnected = false;
    MockMutationObserver.instances.push(this);
  }

  observe(target, options) {
    this.observedTargets.push({ target, options });
  }

  disconnect() {
    this.disconnected = true;
  }

  trigger(records = []) {
    if (!this.disconnected) {
      this.callback(records, this);
    }
  }
}

export class MockDocument {
  constructor() {
    this.listeners = { capture: new Map(), bubble: new Map() };
    this.documentElement = new MockElement("html", this);
    this.body = new MockElement("body", this);
    this.documentElement.appendChild(this.body);
    this.defaultView = {
      HTMLInputElement: MockHTMLInputElement,
      InputEvent: MockInputEvent,
      Event: MockEvent,
      MutationObserver: MockMutationObserver,
      getComputedStyle: (el) => el.style || {}
    };
  }

  createElement(tagName, attrs = {}) {
    if (tagName.toLowerCase() === "input") {
      return new MockHTMLInputElement(this, attrs);
    }
    return new MockElement(tagName, this, attrs);
  }

  addEventListener(type, fn, useCapture = false) {
    const bucket = useCapture ? this.listeners.capture : this.listeners.bubble;
    if (!bucket.has(type)) bucket.set(type, []);
    bucket.get(type).push(fn);
  }

  removeEventListener(type, fn, useCapture = false) {
    const bucket = useCapture ? this.listeners.capture : this.listeners.bubble;
    const list = bucket.get(type);
    if (!list) return;
    bucket.set(
      type,
      list.filter((entry) => entry !== fn)
    );
  }

  dispatchClick(event) {
    for (const fn of this.listeners.capture.get("click") || []) {
      fn(event);
      if (event.propagationStopped) return;
    }
    for (const fn of this.listeners.bubble.get("click") || []) {
      fn(event);
    }
  }

  querySelectorAll(selector) {
    return queryInSubtree([this.documentElement], selector);
  }
}

function matchesSingleSelector(el, selector) {
  if (!el || !(el instanceof MockElement)) return false;
  const trimmed = selector.trim();
  if (trimmed === "*") return true;
  if (trimmed === "a[href]") {
    return el.tagName === "A" && el.getAttribute("href") !== null;
  }
  const notSplit = trimmed.split(/:not\(([^)]+)\)/);
  if (notSplit.length > 1) {
    const base = notSplit[0];
    const excluded = notSplit[1];
    if (base && !matchesSingleSelector(el, base)) return false;
    if (excluded && matchesSingleSelector(el, excluded)) return false;
    return true;
  }
  const roleOnly = trimmed.match(/^\[([a-z-]+)="([^"]+)"\]$/i);
  if (roleOnly) {
    const [, attr, expected] = roleOnly;
    return (el.getAttribute(attr) || "").toLowerCase() === expected.toLowerCase();
  }
  const attrStarts = trimmed.match(/^([a-z]+)?\[([a-z-]+)\$="([^"]+)"\s*i?\]$/i);
  if (attrStarts) {
    const [, tag, attr, suffix] = attrStarts;
    if (tag && el.tagName !== tag.toUpperCase()) return false;
    const val = el.getAttribute(attr);
    return typeof val === "string" && val.toLowerCase().endsWith(suffix.toLowerCase());
  }
  const attrContains = trimmed.match(/^([a-z]+)?\[([a-z-]+)\*="([^"]+)"\s*i?\]$/i);
  if (attrContains) {
    const [, tag, attr, needle] = attrContains;
    if (tag && el.tagName !== tag.toUpperCase()) return false;
    const val = el.getAttribute(attr);
    return typeof val === "string" && val.toLowerCase().includes(needle.toLowerCase());
  }
  const attrExact = trimmed.match(/^([a-z]+)?\[([a-z-]+)="([^"]+)"\]$/i);
  if (attrExact) {
    const [, tag, attr, expected] = attrExact;
    if (tag && el.tagName !== tag.toUpperCase()) return false;
    return (el.getAttribute(attr) || "").toLowerCase() === expected.toLowerCase();
  }
  return el.tagName === trimmed.toUpperCase();
}

function matchesSimpleSelector(el, selector) {
  return selector.split(",").some((part) => matchesSingleSelector(el, part));
}

function queryInSubtree(nodes, selector, results = []) {
  for (const node of nodes) {
    if (matchesSimpleSelector(node, selector)) {
      results.push(node);
    }
    if (node.children?.length) {
      queryInSubtree(node.children, selector, results);
    }
  }
  return results;
}
