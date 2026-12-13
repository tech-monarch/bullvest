/* Keeps the JivoSite chat button above the mobile bottom nav.
   Jivo positions its own elements with inline styles, so they are adjusted after they appear. */
(function () {
  "use strict";
  var doc = document, GAP = 12, moved = [], queued = false;
  var bar = doc.querySelector(".db-tabbar");
  if (!bar) return;

  function place() {
    queued = false;
    var navHeight = bar.getBoundingClientRect().height; // 0 on desktop, where the nav is hidden

    moved = moved.filter(function (m) {
      if (navHeight && m.el.isConnected) return true;
      // put back the position Jivo had set
      m.el.style.setProperty("bottom", m.bottom[0], m.bottom[1]);
      m.el.style.setProperty("top", m.top[0], m.top[1]);
      return false;
    });
    if (!navHeight) return;

    doc.querySelectorAll("jdiv, jdiv *, iframe[src*='jivo'], iframe[id*='jivo']").forEach(function (el) {
      if (getComputedStyle(el).position !== "fixed") return;
      var box = el.getBoundingClientRect();
      // Leave the opened chat window alone: it covers most of the screen.
      if (!box.height || box.height > window.innerHeight * 0.5) return;
      if (box.bottom <= window.innerHeight - navHeight) return;
      if (!moved.some(function (m) { return m.el === el; })) {
        var st = el.style;
        moved.push({ el: el, bottom: [st.getPropertyValue("bottom"), st.getPropertyPriority("bottom")], top: [st.getPropertyValue("top"), st.getPropertyPriority("top")] });
      }
      el.style.setProperty("top", "auto", "important");
      el.style.setProperty("bottom", navHeight + GAP + "px", "important");
    });
  }

  function schedule() {
    if (!queued) { queued = true; requestAnimationFrame(place); }
  }

  new MutationObserver(schedule).observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] });
  window.addEventListener("resize", schedule);
  // catch slide-in animations that finish after the last DOM change
  [1000, 3000, 6000].forEach(function (ms) { setTimeout(schedule, ms); });
  schedule();
})();
