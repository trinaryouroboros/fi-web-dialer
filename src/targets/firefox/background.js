(() => {
  "use strict";

  const { getWebExtApi, installBackgroundListener } = globalThis.FiWebDialer;
  const api = getWebExtApi(globalThis);
  installBackgroundListener(api);
})();
