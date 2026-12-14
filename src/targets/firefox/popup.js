(() => {
  "use strict";

  const FI_WEB_CALLS_URL = "https://messages.google.com/fiwebcalls";
  const { getWebExtApi } = globalThis.FiWebDialer;
  const api = getWebExtApi(globalThis);
  const statusEl = document.getElementById("perm-status");
  const grantBtn = document.getElementById("grant-btn");
  const openCallsBtn = document.getElementById("open-calls-btn");

  async function refreshStatus() {
    let granted = true;
    if (typeof api?.permissions?.contains === "function") {
      granted = await api.permissions.contains({ origins: ["<all_urls>"] });
    }

    statusEl.classList.remove("status--ok", "status--warn");
    if (granted) {
      statusEl.textContent = "Active: intercepting tel: links across all websites.";
      statusEl.classList.add("status--ok");
      grantBtn.hidden = true;
    } else {
      statusEl.textContent =
        "Site access is off. Click below so Fi Web Dialer can catch tel: links on pages.";
      statusEl.classList.add("status--warn");
      grantBtn.hidden = false;
    }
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
    window.close();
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
      statusEl.textContent = `Could not open Fi Web Calls: ${err?.message || err}`;
    });
  });

  refreshStatus().catch((err) => {
    statusEl.textContent = `Could not inspect permissions: ${err?.message || err}`;
  });
})();
