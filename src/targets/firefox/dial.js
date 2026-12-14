(() => {
  "use strict";

  const statusEl = document.getElementById("status");
  const { getWebExtApi, sanitizePhoneNumber, runDialPage } = globalThis.FiWebDialer;
  const api = getWebExtApi(globalThis);

  runDialPage({
    location: globalThis.location,
    window: globalThis,
    api,
    sanitizePhoneNumber,
    onStatus(text) {
      if (statusEl) statusEl.textContent = text;
    }
  }).catch((err) => {
    if (statusEl) {
      statusEl.textContent = `Could not open Fi Web Calls: ${err?.message || err}`;
    }
  });
})();
