(() => {
  "use strict";

  globalThis.FiWebDialer?.installMainWorldTelHooks?.({
    window: globalThis,
    document: globalThis.document
  });
})();
