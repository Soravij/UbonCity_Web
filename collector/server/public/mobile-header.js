(function () {
  var header = document.querySelector(".header[data-mobile-header]");
  var toggle = document.getElementById("mobile-menu-toggle");
  var menu = document.getElementById("mobile-menu");
  if (!header || !toggle || !menu) return;
  toggle.addEventListener("click", function () {
    var open = !header.hasAttribute("data-menu-open");
    header.toggleAttribute("data-menu-open", open);
    toggle.setAttribute("aria-expanded", String(open));
  });
  function placeTheme() {
    if (!window.matchMedia("(max-width: 1024px)").matches) return;
    var ctl = document.getElementById("theme-mode-control");
    if (ctl && ctl.nextElementSibling !== toggle) toggle.parentNode.insertBefore(ctl, toggle);
  }
  placeTheme();
  document.addEventListener("DOMContentLoaded", placeTheme);
  window.addEventListener("load", placeTheme);
  window.addEventListener("resize", placeTheme);
  function makeButton(label, href, before) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "utility-action";
    b.textContent = label;
    b.addEventListener("click", function () { if (before) before(); location.href = href; });
    return b;
  }
  var token = sessionStorage.getItem("collector_token") || localStorage.getItem("collector_token") || "";
  if (!token) return;
  fetch("/api/auth/me", { headers: { Authorization: "Bearer " + token } })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      var role = d && d.user && d.user.role;
      var list = (role === "owner" || role === "admin")
        ? [["งานภาคสนาม", "/field-work.html"], ["เพิ่มด่วน", "/quick-add.html"], ["คลีนด่วน", "/quick-clean.html"]]
        : (role === "user" || role === "freelance") ? [["งานของฉัน", "/field-work.html"]] : null;
      if (!list) return;
      var items = list.map(function (x) { return makeButton(x[0], x[1]); });
      items.push(makeButton("หน้าเต็ม", "/", function () { try { localStorage.setItem("ubon_force_desktop", "1"); } catch (e) {} }));
      menu.replaceChildren.apply(menu, items);
    })
    .catch(function () {});
})();
