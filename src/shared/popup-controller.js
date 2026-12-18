(function (globalScope) {
  "use strict";

  const FI_WEB_CALLS_URL = "https://messages.google.com/fiwebcalls";

  /**
   * Initializes the shared popup UI controller (site access status, one-click
   * permission request, and opening/focusing the Fi Web Calls tab).
   */
  function initPopupController(options = {}) {
    const doc = options.document ?? globalScope.document;
    const win = options.window ?? globalScope;
    const api = options.api ?? globalScope.FiWebDialer?.getWebExtApi?.(globalScope);

    const statusEl = doc?.getElementById("perm-status");
    const grantBtn = doc?.getElementById("grant-btn");
    const openCallsBtn = doc?.getElementById("open-calls-btn");

    async function refreshStatus() {
      if (!statusEl) return false;
      let granted = true;
      if (typeof api?.permissions?.contains === "function") {
        granted = await api.permissions.contains({ origins: ["<all_urls>"] });
      }

      statusEl.classList.remove("status--ok", "status--warn");
      if (granted) {
        statusEl.textContent = "Active: intercepting tel: links across all websites.";
        statusEl.classList.add("status--ok");
        if (grantBtn) grantBtn.hidden = true;
      } else {
        statusEl.textContent =
          "Site access is off. Click below so Fi Web Dialer can catch tel: links on pages.";
        statusEl.classList.add("status--warn");
        if (grantBtn) grantBtn.hidden = false;
      }
      return granted;
    }

    async function openOrFocusFiCalls() {
      const existing = await api.tabs.query({ url: "*://messages.google.com/fiwebcalls*" });
      const target = Array.isArray(existing)
        ? existing.find((t) => !/\/messages(?:\/|$)/i.test(t.url || "")) || existing[0]
        : null;

      if (target?.id !== undefined) {
        await api.tabs.update(target.id, { active: true });
        if (target.windowId !== undefined && api.windows?.update) {
          await api.windows.update(target.windowId, { focused: true });
        }
      } else {
        await api.tabs.create({ url: FI_WEB_CALLS_URL, active: true });
      }
      win?.close?.();
    }

    grantBtn?.addEventListener("click", async () => {
      const granted = await api.permissions.request({ origins: ["<all_urls>"] });
      if (granted) {
        await api.runtime.sendMessage({ type: "PERMISSION_UPDATED" }).catch(() => {});
      }
      await refreshStatus();
    });

    openCallsBtn?.addEventListener("click", () => {
      openOrFocusFiCalls().catch((err) => {
        if (statusEl) {
          statusEl.textContent = `Could not open Fi Web Calls: ${err?.message || err}`;
        }
      });
    });

    refreshStatus().catch((err) => {
      if (statusEl) {
        statusEl.textContent = `Could not inspect permissions: ${err?.message || err}`;
      }
    });

    return { refreshStatus, openOrFocusFiCalls };
  }

  const exported = { initPopupController };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  globalScope.FiWebDialer = Object.assign(globalScope.FiWebDialer || {}, exported);
})(typeof globalThis !== "undefined" ? globalThis : this);
