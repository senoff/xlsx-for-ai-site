/*
 * import-shopify-collections — page config (XLS-207).
 *
 * Thin wrapper over the shared Shopify import builder (shopify-import.js):
 * calls the shopify_collections_import producer and renders the two-bucket
 * ledger. All rendering lives in the shared helper; this file supplies only
 * the route name and per-page copy.
 */
(function () {
  "use strict";
  window.XFA_SHOPIFY.build({
    tool: "shopify_collections_import",
    entity: "collection",
    readyHeading: "Your Shopify collections import file is ready",
    noneHeading: "We couldn’t map your collection columns automatically",
    runningLabel: "Building your Shopify collections import…",
    aiNote: "To match your columns, we send the column headers, and a few sample values with the letters and numbers hidden, to an AI model, Claude, made by Anthropic.",
    reassure:
      "Your file is read in memory to map its columns to Shopify’s collection fields. Your original file is never changed — you download a separate import CSV.",
    steps: ["Mapping your columns to Shopify’s collection fields"],
  });
})();
