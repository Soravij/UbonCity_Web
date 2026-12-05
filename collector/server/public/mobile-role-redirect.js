(function () {
  function dbg(m) { try { console.info("[mobile-redirect]", m, location.href); } catch (e) {} }
  var KEY = "ubon_force_desktop";
  var shortSide = Math.min(window.screen.width || 9999, window.screen.height || 9999);
  dbg("loaded inner=" + window.innerWidth + " screenShort=" + shortSide);
  if (!(shortSide < 768)) { dbg("exit: not mobile"); return; }
  function readToken() {
    return sessionStorage.getItem("collector_token") || localStorage.getItem("collector_token") || "";
  }
  function tabBlocks() {
    return new URLSearchParams(location.search).get("tab") === "work";
  }
  var forced = false;
  try { forced = localStorage.getItem(KEY) === "1"; } catch (e) {}
  if (forced) {
    dbg("exit: forced desktop");
    document.addEventListener("DOMContentLoaded", function () {
      var link = document.getElementById("mobile-view-link");
      if (!link) return;
      link.hidden = false;
      link.addEventListener("click", function () { try { localStorage.removeItem(KEY); } catch (e) {} });
    });
    return;
  }
  var path = location.pathname;
  if (path !== "/" && path !== "/freelance-home.html" && path !== "/place.html") { dbg("exit: path " + path); return; }
  if (tabBlocks()) { dbg("exit: tab=work"); return; }
  function check(token) {
    dbg("check: fetching /api/auth/me");
    fetch("/api/auth/me", { headers: { Authorization: "Bearer " + token } })
      .then(function (r) { dbg("me status " + r.status); return r.ok ? r.json() : null; })
      .then(function (d) {
        var role = d && d.user && d.user.role;
        dbg("role=" + role + " tabBlocks=" + tabBlocks());
        if ((role === "user" || role === "freelance") && !tabBlocks()) location.replace("/field-work.html");
      })
      .catch(function (e) { dbg("fetch error " + (e && e.message)); });
  }
  var token = readToken();
  if (token) { dbg("token present"); check(token); return; }
  dbg("no token: polling");
  var tries = 0;
  var timer = setInterval(function () {
    var t = readToken();
    if (t) { clearInterval(timer); dbg("token appeared after " + tries + "s"); check(t); }
    else if (++tries >= 600) { clearInterval(timer); dbg("polling stopped"); }
  }, 1000);
})();
