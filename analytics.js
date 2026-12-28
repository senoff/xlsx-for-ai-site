/*
 * Website analytics (XLS-12683): Google Analytics 4, loaded from this one file.
 * Every public page carries <script src="/analytics.js" async></script> (added by
 * scripts/add-analytics-tag.mjs); everything about what is sent is decided here.
 *
 * With no measurement ID the file does nothing and no request leaves the page.
 * Hosts and fields follow Google's docs: developers.google.com/tag-platform/security/guides/csp
 * (analytics-only hosts), .../guides/consent (region defaults), and
 * developers.google.com/analytics/devguides/collection/ga4/reference/config (config fields).
 */
(function () {
  "use strict";

  var MEASUREMENT_ID = "G-W4CLBML29W";

  if (!MEASUREMENT_ID) return;
  // Only the real site: not localhost, not a preview, not our own automated checks.
  if (location.hostname !== "xlsx-for-ai.dev") return;
  if (navigator.webdriver || /HeadlessChrome/.test(navigator.userAgent)) return;
  // Global Privacy Control or Do Not Track: load nothing from Google.
  var dnt = navigator.doNotTrack || window.doNotTrack || navigator.msDoNotTrack;
  if (navigator.globalPrivacyControl === true || dnt === "1" || dnt === "yes") return;

  // EEA, UK and Switzerland: no analytics cookies. RE GP MQ GF YT MF (French) and AX (Aland) have
  // region codes of their own in Google's list, so FR and FI do not cover them. Everywhere else: granted.
  var NO_COOKIE_REGIONS = ("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE " +
    "IS LI NO GB CH RE GP MQ GF YT MF AX").split(" ");

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }

  gtag("consent", "default", {
    ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied",
    analytics_storage: "denied", region: NO_COOKIE_REGIONS
  });
  gtag("consent", "default", {
    ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied",
    analytics_storage: "granted"
  });
  gtag("js", new Date());

  // Address and referrer: origin + path only; of the query string only utm_* tags stay.
  var utm = [];
  location.search.replace(/^\?/, "").split("&").forEach(function (p) {
    if (/^utm_[a-z0-9_]*(=|$)/i.test(p)) utm.push(p);
  });
  var pageLocation = location.origin + location.pathname + (utm.length ? "?" + utm.join("&") : "");
  var pageReferrer = "";
  try {
    if (document.referrer) { var r = new URL(document.referrer); pageReferrer = r.origin + r.pathname; }
  } catch (e) { pageReferrer = ""; }

  gtag("config", MEASUREMENT_ID, {
    page_location: pageLocation,
    page_referrer: pageReferrer,
    allow_google_signals: false,
    allow_ad_personalization_signals: false
  });

  // Event 1: a web tool answered. Only the tool name and ok / failed.
  document.addEventListener("xfa:tool_run", function (e) {
    var d = e.detail || {};
    if (typeof d.tool !== "string" || !/^[a-z0-9_]+$/.test(d.tool)) return;
    gtag("event", "tool_run", { tool: d.tool, ok: d.ok ? "ok" : "failed" });
  });

  // Event 2: someone copied an install line. Only a fixed label, never the text.
  var INSTALL_LABELS = [
    [/^npm install\b/, "npm_install"],
    [/^npx xlsx-for-ai\b/, "npx"],
    [/^claude plugin install\b/, "claude_plugin_install"],
    [/^claude mcp add\b/, "claude_mcp_add"],
    [/^codex mcp add\b/, "codex_mcp_add"],
    [/^gemini mcp add\b/, "gemini_mcp_add"],
    [/^https:\/\/api\.xlsx-for-ai\.dev\/mcp$/, "mcp_url"]
  ];
  document.addEventListener("xfa:copy", function (e) {
    var text = String((e.detail && e.detail.text) || "").trim();
    for (var i = 0; i < INSTALL_LABELS.length; i++) {
      if (INSTALL_LABELS[i][0].test(text)) { gtag("event", "copy_install", { command: INSTALL_LABELS[i][1] }); return; }
    }
  });

  // Load Google's script last: async, after the page has loaded and the browser is idle.
  function load() {
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(MEASUREMENT_ID);
    document.head.appendChild(s);
  }
  function whenIdle() {
    if (window.requestIdleCallback) window.requestIdleCallback(load, { timeout: 3000 });
    else setTimeout(load, 1);
  }
  if (document.readyState === "complete") whenIdle();
  else window.addEventListener("load", whenIdle);
})();
