/* forgot-password.html: asks for a reset link, or sets the new password when opened from one (#token=...). */
(function () {
  "use strict";
  var doc = document, $ = function (id) { return doc.getElementById(id); };
  var form = doc.querySelector(".content-inner form"), email = $("fp-email"), pass = $("fp-pass"), pass2 = $("fp-pass2"), msg = $("fp-msg");
  var btn = form.querySelector('button[type="submit"]');
  var token = new URLSearchParams(location.hash.slice(1)).get("token");

  if (token) {
    history.replaceState(null, "", location.pathname); // keep the token out of the address bar
    email.hidden = true; email.required = false;
    pass.hidden = pass2.hidden = false;
    doc.querySelector("h1").textContent = "Set a new password";
    doc.querySelector("h1").nextElementSibling.textContent = "Choose a password you have not used here before";
    btn.textContent = "Update password";
    var box = form.querySelector('input[type="checkbox"]');
    if (box) box.closest("div").hidden = true; // the emailed link is the proof here
  }

  function say(text, bad) { msg.textContent = text; msg.style.color = bad ? "#ff4560" : "#00d47c"; }

  form.addEventListener("submit", async function (e) {
    e.preventDefault(); say("");
    var body;
    if (token) {
      if (pass.value !== pass2.value) return say("Passwords do not match.", true);
      body = { action: "reset", token: token, password: pass.value };
    } else {
      var bot = window.bvBot && window.bvBot.value();
      if (!bot) return say("Please tick \u201cI\u2019m not a robot\u201d first.", true);
      body = { action: "request", email: email.value.trim(), bot: bot };
    }
    btn.disabled = true;
    try {
      var r = await fetch("/api/auth/security", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      var j = await r.json();
      if (!r.ok) throw new Error(j.error || "Something went wrong.");
      say(token ? "Password updated. You can log in now." : "If that email has an account, a reset link is on its way.");
      if (token) pass.value = pass2.value = ""; // button stays disabled: the link is used up
      else { btn.disabled = false; window.bvBot.reset(); }
    } catch (err) {
      say(err instanceof TypeError || err instanceof SyntaxError ? "Could not reach the server." : err.message, true);
      btn.disabled = false;
      if (!token && window.bvBot) window.bvBot.reset();
    }
  });
})();
