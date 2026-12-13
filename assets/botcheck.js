/* "I'm not a robot" box for the auth forms. Solves the server's challenge in the browser.
   Use: window.bvBot.value() returns the proof (or null), window.bvBot.reset() asks again. */
(function () {
  "use strict";
  var doc = document, form = doc.querySelector(".content-inner form");
  if (!form) return;
  var box = doc.createElement("div");
  box.className = "border border-surface-border rounded-xl bg-surface-overlay px-4 py-3";
  box.innerHTML = '<label class="flex items-center gap-3 text-sm text-content-primary cursor-pointer">' +
    '<input type="checkbox" class="w-5 h-5 accent-primary cursor-pointer"><span aria-live="polite">I\u2019m not a robot</span>' +
    '<i class="fa-solid fa-shield-halved text-primary ml-auto"></i></label>' +
    '<input name="company_website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px">';
  var submit = form.querySelector('button[type="submit"]');
  submit.parentNode.insertBefore(box, submit);
  var check = box.querySelector('input[type="checkbox"]'), label = box.querySelector("span"), trap = box.querySelector('input[name="company_website"]');
  var proof = null, run = 0;

  function reset(text) {
    run++; proof = null; check.checked = false; check.disabled = false;
    label.textContent = text || "I\u2019m not a robot";
  }

  async function solve(c, bits, id) {
    var enc = new TextEncoder();
    for (var start = 0; id === run; start += 500) {
      var batch = [];
      for (var i = start; i < start + 500; i++) batch.push(crypto.subtle.digest("SHA-256", enc.encode(c + ":" + i)));
      var hashes = await Promise.all(batch);
      for (var j = 0; j < hashes.length; j++) if ((new DataView(hashes[j]).getUint32(0) >>> (32 - bits)) === 0) return start + j;
    }
  }

  check.addEventListener("change", async function () {
    if (!check.checked) return reset();
    var stale = form.querySelector("[role=alert], [role=status]");
    if (stale) stale.textContent = "";
    var id = ++run;
    check.disabled = true; label.textContent = "Checking\u2026";
    try {
      var r = await fetch("/api/auth/security", { credentials: "same-origin" });
      var demo = r.status === 404 || !/json/.test(r.headers.get("content-type") || ""); // no backend deployed
      var j = demo ? null : await r.json();
      if (!demo && !r.ok) throw new Error();
      var solution = demo ? 0 : await solve(j.challenge, j.bits, id);
      if (id !== run) return;
      proof = { challenge: demo ? "" : j.challenge, solution: solution };
      label.textContent = "Verified";
    } catch (_) { reset("Check failed. Tick to try again"); }
  });

  window.bvBot = {
    value: function () { return proof && { challenge: proof.challenge, solution: proof.solution, trap: trap.value }; },
    reset: function () { reset(); }
  };
})();
