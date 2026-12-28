// Cookie-free page-view count (XLS-13378): sends the page's path, on the live site only.
(function () {
  if (location.hostname !== "xlsx-for-ai.dev" || navigator.webdriver || !navigator.sendBeacon) return;
  var path = location.pathname.replace(/\/index\.html$/, "/");
  navigator.sendBeacon("https://api.xlsx-for-ai.dev/site-view", JSON.stringify({ path: path }));
})();
