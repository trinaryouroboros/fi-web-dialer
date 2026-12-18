(() => {
  "use strict";

  const { getWebExtApi, initPopupController } = globalThis.FiWebDialer;
  const api = getWebExtApi(globalThis);
  initPopupController({ document, window: globalThis, api });
})();
