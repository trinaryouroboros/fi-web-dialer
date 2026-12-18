/* global importScripts */
"use strict";

importScripts("shared/webext.js", "shared/tab-routing.js");

(() => {
  const { getWebExtApi, installBackgroundListener } = globalThis.FiWebDialer;
  const api = getWebExtApi(globalThis);
  installBackgroundListener(api);
})();
