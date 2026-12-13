/* Gives each signed-in user one of the avatars in assets/images/avatars.
   The pick is derived from their email, so it looks random but stays the same
   on every page and device. */
(function () {
  "use strict";
  var COUNT = 12, doc = document;
  var avatar = doc.getElementById("db-avatar"), email = doc.getElementById("db-uemail");
  if (!avatar || !email) return;

  function apply() {
    var id = email.textContent.trim().toLowerCase();
    if (id.indexOf("@") < 0) return; // user not loaded yet
    var h = 0;
    for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    var n = (h % COUNT) + 1;
    var image = 'url("assets/images/avatars/avatar-' + (n < 10 ? "0" : "") + n + '.svg")';
    var targets = [avatar], top = doc.querySelector(".db-top");
    if (top) { // the sidebar is hidden on phones, so show a copy in the top bar
      var copy = top.querySelector(".bv-top-avatar");
      if (!copy) {
        copy = doc.createElement("a");
        copy.className = "db-avatar bv-top-avatar";
        copy.href = "dashboard-settings.html";
        copy.setAttribute("aria-label", "Account settings");
        top.appendChild(copy);
      }
      targets.push(copy);
    }
    targets.forEach(function (el) {
      el.style.background = image + " center / cover";
      el.style.color = "transparent";
    });
  }

  new MutationObserver(apply).observe(email, { childList: true, characterData: true, subtree: true });
  apply();
})();
