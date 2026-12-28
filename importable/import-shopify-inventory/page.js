/*
 * import-shopify-inventory — page config (XLS-208).
 *
 * Thin wrapper over the shared Shopify import builder (shopify-import.js):
 * calls the shopify_inventory_import producer and renders the two-bucket
 * ledger. A count that is not a whole number is blanked and listed
 * under "what needs you" (lib/shopify-stock-file.ts on the server).
 */
(function () {
  "use strict";
  window.XFA_SHOPIFY.build({
    tool: "shopify_inventory_import",
    entity: "inventory",
    readyHeading: "Your Shopify inventory import file is ready",
    noneHeading: "We couldn’t map your inventory columns automatically",
    runningLabel: "Building your Shopify inventory import…",
    reassure:
      "Your file is read in memory to check its Shopify inventory columns and counts. Your original file is never changed — you download a separate import CSV.",
    steps: ["Checking your sheet’s columns and counts"],
  });
})();
