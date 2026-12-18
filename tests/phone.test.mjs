import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { MockDocument, MockEvent } from "./helpers/mock-dom.mjs";

const require = createRequire(import.meta.url);
const { sanitizePhoneNumber, findTelAnchorFromEvent } = require("../src/shared/phone.js");

test("sanitizePhoneNumber normalizes standard formatted tel URIs", () => {
  assert.equal(sanitizePhoneNumber("tel:+1-555-867-5309"), "+15558675309");
  assert.equal(sanitizePhoneNumber("tel:(555) 867-5309"), "5558675309");
  assert.equal(sanitizePhoneNumber("tel:5558675309"), "5558675309");
  assert.equal(sanitizePhoneNumber("TEL:+44 20 7946 0958"), "+442079460958");
  assert.equal(sanitizePhoneNumber("  tel: 555.867.5309  "), "5558675309");
  assert.equal(sanitizePhoneNumber("tel://+1-800-555-0199"), "+18005550199");
});

test("sanitizePhoneNumber decodes URI encoding and strips RFC 3966 / pause suffixes", () => {
  assert.equal(sanitizePhoneNumber("tel:%2B1%20(555)%20867-5309"), "+15558675309");
  assert.equal(sanitizePhoneNumber("tel:5551234567;ext=123"), "5551234567");
  assert.equal(sanitizePhoneNumber("tel:+15551234567;isub=99;phone-context=+1"), "+15551234567");
  assert.equal(sanitizePhoneNumber("tel:5551234567,123"), "5551234567");
  assert.equal(sanitizePhoneNumber("tel:%ZZ555-1234"), "5551234");
});

test("sanitizePhoneNumber rejects non-tel URIs and empty/digitless values", () => {
  assert.equal(sanitizePhoneNumber("tel:+"), "");
  assert.equal(sanitizePhoneNumber("tel:---"), "");
  assert.equal(sanitizePhoneNumber("tel:"), "");
  assert.equal(sanitizePhoneNumber("mailto:test@example.com"), "");
  assert.equal(sanitizePhoneNumber("https://example.com/12345"), "");
  assert.equal(sanitizePhoneNumber(null), "");
  assert.equal(sanitizePhoneNumber(undefined), "");
});

test("findTelAnchorFromEvent resolves nested elements and open Shadow DOM via composedPath", () => {
  const doc = new MockDocument();
  const anchor = doc.createElement("a", { href: "tel:+1 (555) 111-2222" });
  const span = doc.createElement("span");
  anchor.appendChild(span);
  doc.body.appendChild(anchor);

  const nestedEvent = new MockEvent("click", { target: span });
  const resolvedNested = findTelAnchorFromEvent(nestedEvent);
  assert.equal(resolvedNested.anchor, anchor);
  assert.equal(resolvedNested.phoneNumber, "+15551112222");

  // Shadow DOM retargets event.target to the custom host while composedPath preserves inner anchor
  const host = doc.createElement("custom-contact-card");
  const shadow = host.attachShadow({ mode: "open" });
  const shadowAnchor = doc.createElement("a", { href: "tel:555-333-4444;ext=7" });
  const shadowIcon = doc.createElement("svg");
  shadowAnchor.appendChild(shadowIcon);
  shadow.appendChild(shadowAnchor);

  const shadowEvent = new MockEvent("click", {
    target: host,
    composedPath: [shadowIcon, shadowAnchor, shadow, host, doc.body, doc.documentElement]
  });
  const resolvedShadow = findTelAnchorFromEvent(shadowEvent);
  assert.equal(resolvedShadow.anchor, shadowAnchor);
  assert.equal(resolvedShadow.phoneNumber, "5553334444");
});

test("findTelAnchorFromEvent falls back to target.closest when composedPath is absent", () => {
  const doc = new MockDocument();
  const anchor = doc.createElement("a", { href: "TEL:5559990000" });
  const label = doc.createElement("strong");
  anchor.appendChild(label);

  const eventWithoutComposedPath = { target: label };
  const resolved = findTelAnchorFromEvent(eventWithoutComposedPath);
  assert.equal(resolved.anchor, anchor);
  assert.equal(resolved.phoneNumber, "5559990000");
});

test("findTelAnchorFromEvent detects Google Search Call Phone Number span, d3ph, and data-phone-number", () => {
  const doc = new MockDocument();
  doc.location = { hostname: "www.google.com" };

  const wrapper = doc.createElement("a", { role: "button", jsaction: "click:call" });
  const span = doc.createElement("span", {
    "aria-label": "Call Phone Number (631) 669-1055",
    textContent: "(631) 669-1055"
  });
  wrapper.appendChild(span);
  doc.body.appendChild(wrapper);

  const resolvedSpan = findTelAnchorFromEvent(new MockEvent("click", { target: span }));
  assert.equal(resolvedSpan.phoneNumber, "6316691055");

  const pillBtn = doc.createElement("button", { "data-number": "+1 (631) 669-1055" });
  doc.body.appendChild(pillBtn);
  assert.equal(findTelAnchorFromEvent(new MockEvent("click", { target: pillBtn })).phoneNumber, "+16316691055");

  const d3ph = doc.createElement("a", { "data-dtype": "d3ph", textContent: "(631) 669-1055" });
  doc.body.appendChild(d3ph);
  assert.equal(findTelAnchorFromEvent(new MockEvent("click", { target: d3ph })).phoneNumber, "6316691055");
});

test("findTelAnchorFromEvent ignores non-dial actions, inputs, and messages.google.com buttons", () => {
  const doc = new MockDocument();
  doc.location = { hostname: "www.google.com" };

  const copyBtn = doc.createElement("button", { "aria-label": "Copy phone number (631) 669-1055" });
  const input = doc.createElement("input", { "aria-label": "Call phone number (631) 669-1055" });
  doc.body.appendChild(copyBtn);
  doc.body.appendChild(input);

  assert.equal(findTelAnchorFromEvent(new MockEvent("click", { target: copyBtn })), null);
  assert.equal(findTelAnchorFromEvent(new MockEvent("click", { target: input })), null);

  doc.location = { hostname: "messages.google.com" };
  const fiButton = doc.createElement("button", { "aria-label": "Call (631) 669-1055" });
  doc.body.appendChild(fiButton);
  assert.equal(findTelAnchorFromEvent(new MockEvent("click", { target: fiButton })), null);
});
