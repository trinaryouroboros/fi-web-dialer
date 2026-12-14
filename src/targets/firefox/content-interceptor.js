(() => {
  "use strict";

  const { getWebExtApi, installTelInterceptor } = globalThis.FiWebDialer;
  const api = getWebExtApi(globalThis);
  installTelInterceptor({ document, runtime: api.runtime });
})();
