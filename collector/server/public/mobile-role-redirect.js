(function () {
  var KEY = "ubon_force_desktop";
  if (!(window.matchMedia && window.matchMedia("(max-width: 768px)").matches)) return;
  var token = sessionStorage.getItem("collector_token") || localStorage.getItem("collector_token") || "";
  if (!token) return;
  var forced = false;
  try { forced = localStorage.getItem(KEY) === "1"; } catch (e) {}
  if (forced) {
    document.addEventListener("DOMContentLoaded", function () {
      var link = document.getElementById("mobile-view-link");
      if (!link) return;
      link.hidden = false;
      link.addEventListener("click", function () { try { localStorage.removeItem(KEY); } catch (e) {} });
    });
    return;
  }
  var path = location.pathname;
  if (path !== "/" && path !== "/freelance-home.html") return;
  if (new URLSearchParams(location.search).has("tab")) return;
  fetch("/api/auth/me", { headers: { Authorization: "Bearer " + token } })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      var role = d && d.user && d.user.role;
      if (role === "user" || role === "freelance") location.replace("/field-work.html");
    })
    .catch(function () {});
})();
