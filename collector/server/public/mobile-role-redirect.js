(function () {
  var KEY = "ubon_force_desktop";
  var shortSide = Math.min(window.screen.width || 9999, window.screen.height || 9999);
  var coarse = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  if (!(coarse && shortSide <= 1024)) return;
  function readToken() {
    return sessionStorage.getItem("collector_token") || localStorage.getItem("collector_token") || "";
  }
  function tabBlocks() {
    return new URLSearchParams(location.search).get("tab") === "work";
  }
  var forced = false;
  try { forced = localStorage.getItem(KEY) === "1"; } catch (e) {}
  if (forced) {
    document.addEventListener("DOMContentLoaded", function () {
      var link = document.getElementById("mobile-view-link");
      if (!link) return;
      link.hidden = false;
      link.addEventListener("click", function () { try { localStorage.removeItem(KEY); } catch (e) {} location.href = "/field-work.html"; });
    });
    return;
  }
  var path = location.pathname;
  if (path !== "/" && path !== "/freelance-home.html" && path !== "/place.html") return;
  if (tabBlocks()) return;
  function check(token) {
    fetch("/api/auth/me", { headers: { Authorization: "Bearer " + token } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        var role = d && d.user && d.user.role;
        var target = (role === "user" || role === "freelance") ? "/field-work.html"
          : (role === "owner" || role === "admin") ? "/quick-add.html" : "";
        if (target && !tabBlocks()) location.replace(target);
      })
      .catch(function () {});
  }
  var token = readToken();
  if (token) { check(token); return; }
  var tries = 0;
  var timer = setInterval(function () {
    var t = readToken();
    if (t) { clearInterval(timer); check(t); }
    else if (++tries >= 600) clearInterval(timer);
  }, 1000);
})();
