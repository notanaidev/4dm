// Applies your theme before the page draws, so it never flashes the wrong colours.
// Plain script (not a module) so it runs first. Choices: "dark" (default), "light", "auto" (match the device).
(function () {
  var mq = matchMedia("(prefers-color-scheme: light)");
  function apply() {
    var t = "dark";
    try { t = localStorage.getItem("4dm:theme") || "dark"; } catch (e) {}
    var light = t === "light" || (t === "auto" && mq.matches);
    document.documentElement.dataset.theme = light ? "light" : "dark";
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = light ? "#eef1ea" : "#0b100d";
  }
  apply();
  mq.addEventListener("change", apply);
  window.applyTheme = apply;
})();
