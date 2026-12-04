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
      var links = list.map(function (x) { var a = document.createElement("a"); a.href = x[1]; a.textContent = x[0]; return a; });
      var full = document.createElement("a");
      full.href = "/"; full.textContent = "หน้าเต็ม";
      full.addEventListener("click", function () { try { localStorage.setItem("ubon_force_desktop", "1"); } catch (e) {} });
      links.push(full);
      menu.replaceChildren.apply(menu, links);
    })
    .catch(function () {});
})();
