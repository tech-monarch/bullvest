/* Wires login.html and register.html to the /api auth endpoints.
   Falls back to demo mode (straight to the dashboard) when no backend is deployed. */
(function () {
  "use strict";
  var doc = document, isReg = /register\.html$/.test(location.pathname);
  var form = doc.querySelector(".content-inner form");
  if (!form) return;
  var email = form.querySelector('input[type="email"]');
  var pw = form.querySelectorAll('input[type="password"]');
  var nick = form.querySelector('input[type="text"]');
  var btn = form.querySelector('button[type="submit"]');
  var msg = doc.createElement("p");
  msg.setAttribute("role", "alert"); msg.style.cssText = "min-height:1.3em;margin:0 0 12px;font-size:14px;color:var(--rk-neg,#c93434)";
  btn.parentNode.insertBefore(msg, btn);
  var next = new URLSearchParams(location.search).get("next");
  var dest = /^[a-z0-9-]+\.html$/i.test(next || "") ? next : "dashboard.html";

  form.addEventListener("submit", function (e) {
    e.preventDefault(); msg.textContent = "";
    var body = { email: email.value.trim(), password: pw[0].value };
    if (isReg) {
      if (pw.length > 1 && pw[0].value !== pw[1].value) { msg.textContent = "Passwords do not match."; return; }
      body.name = (nick && nick.value.trim()) || body.email.split("@")[0];
    }
    body.bot = window.bvBot && window.bvBot.value();
    if (!body.bot) { msg.textContent = "Please tick \u201cI\u2019m not a robot\u201d first."; return; }
    btn.disabled = true;
    fetch(isReg ? "/api/auth/register" : "/api/auth/login", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) {
        if (r.status === 404 || !/json/.test(r.headers.get("content-type") || "")) { location.href = dest; return null; } // no backend: demo mode
        return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "Something went wrong."); location.href = dest; });
      })
      .catch(function (err) { msg.textContent = err instanceof TypeError ? "Could not reach the server." : err.message; btn.disabled = false; window.bvBot.reset(); });
  });
})();
