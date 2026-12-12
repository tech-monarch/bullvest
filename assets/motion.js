/* Bullvest Globals motion: subtle scroll-reveal (AOS) for every page.
   Elements are tagged here, so no per-page markup is needed. Nothing is hidden
   unless AOS loads and the visitor has not asked for reduced motion. */
(function () {
  "use strict";
  var doc = document, root = doc.documentElement;
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  /* selector -> [animation, stagger in ms between siblings]. Only static markup
     is tagged: tab panels and JS-rendered rows are left alone so they never
     start hidden. */
  var MAP = [
    [".page-title .container", "rk-up", 0],
    [".block-text", "rk-up", 0],
    [".lp-hero-copy", "rk-up", 0],
    [".lp-widget", "rk-up", 0, 120],
    [".lp-stats .lp-stat", "rk-up", 70],
    [".lp-head", "rk-up", 0],
    [".lp-tablewrap", "rk-up", 0],
    [".lp-map", "rk-up", 0],
    [".lp-steps li", "rk-up", 80],
    [".lp-conv", "rk-up", 0, 120],
    [".lp-closing", "rk-up", 0],
    [".flat-toggle", "rk-up", 70],
    [".blog-box", "rk-up", 0],
    [".sidebar .widget", "rk-up", 70],
    [".user-info", "rk-up", 0],
    [".menu-tab", "rk-fade", 0],
    [".rk-footer-grid > *", "rk-up", 70]
  ];

  function tag() {
    MAP.forEach(function (m) {
      var list = doc.querySelectorAll(m[0]);
      Array.prototype.forEach.call(list, function (el, i) {
        if (el.hasAttribute("data-aos") || el.closest(".content-tab")) return;
        el.setAttribute("data-aos", m[1]);
        var d = (m[3] || 0) + i * m[2];
        if (d) el.style.transitionDelay = d + "ms";
        el.setAttribute("data-rk-d", d ? "1" : "");
      });
    });
  }

  function start() {
    if (!window.AOS) return;
    tag();
    root.classList.add("rk-aos");
    AOS.init({ duration: 600, easing: "ease-out-cubic", offset: 36, once: true });
    /* Drop the stagger delay once an element has landed, so hover
       transitions on it are instant again. */
    doc.addEventListener("aos:in", function (e) {
      var el = e.detail;
      if (el && el.style) setTimeout(function () { el.style.transitionDelay = ""; }, 900);
    });
    window.addEventListener("load", function () { AOS.refresh(); });
    /* Failsafe: never leave content hidden if something stalls. */
    setTimeout(function () {
      Array.prototype.forEach.call(doc.querySelectorAll("[data-aos]:not(.aos-animate)"), function (el) {
        var r = el.getBoundingClientRect();
        if (r.top < innerHeight) el.classList.add("aos-animate");
      });
    }, 2500);
  }

  if (window.AOS) return start();
  var s = doc.createElement("script");
  s.src = "app/js/aos.js";
  s.onload = start;
  doc.head.appendChild(s);
})();
