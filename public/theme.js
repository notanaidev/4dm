// Applies your theme before the page draws, so it never flashes the wrong colours.
// Plain script (not a module) so it runs first. The choice is 4leaf's own ("dark" (default), "light",
// "system"), so changing it in either place changes both.
(function () {
  var mq = matchMedia("(prefers-color-scheme: light)");
  function apply() {
    var t = "dark";
    try { t = localStorage.getItem("myfyp_theme") || "dark"; } catch (e) {}
    var light = t === "light" || (t === "system" && mq.matches);
    document.documentElement.dataset.theme = light ? "light" : "dark";
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = light ? "#e9e9e9" : "#000000";
  }
  apply();
  mq.addEventListener("change", apply);
  window.applyTheme = apply;
})();
