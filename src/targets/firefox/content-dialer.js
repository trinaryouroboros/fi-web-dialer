(() => {
  "use strict";

  const { getWebExtApi, installDialerMessageHandler } = globalThis.FiWebDialer;
  const api = getWebExtApi(globalThis);
  installDialerMessageHandler({ document, runtime: api.runtime });
})();
