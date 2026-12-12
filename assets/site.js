/* Bullvest Globals shared behaviour (every page). Vanilla JS, no dependencies.
   Exposes window.RK for page scripts: RK.api, RK.fmt, RK.el, RK.URL. */
(function () {
  "use strict";

  var doc = document;
  var RK = (window.RK = window.RK || {});
  var $ = function (s, c) { return (c || doc).querySelector(s); };

  /* ---------- Market data sources (CoinGecko public API) ----------
     Swap these for your own price service before production. */
  var CG = "https://api.coingecko.com/api/v3";
  RK.URL = {
    markets: CG + "/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=20&page=1&sparkline=true&price_change_percentage=24h%2C7d",
    markets100: CG + "/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=100&page=1&sparkline=true&price_change_percentage=24h%2C7d",
    global: CG + "/global",
    fng: "https://api.alternative.me/fng/?limit=1",
    simple: function (ids) { return CG + "/simple/price?ids=" + ids.join(",") + "&vs_currencies=usd,ngn,eur,gbp"; },
    chart: function (id, days) {
      return CG + "/coins/" + id + "/market_chart?vs_currency=usd&days=" + days + (days > 30 ? "&interval=daily" : "");
    },
    ohlc: function (id, days) { return CG + "/coins/" + id + "/ohlc?vs_currency=usd&days=" + days; }
  };

  /* ---------- Fetch with cache, de-duplication and stale fallback ---------- */
  var mem = {}, inflight = {};
  RK.api = function (url, ttl) {
    ttl = ttl == null ? 120000 : ttl;
    var key = "rk:" + url, now = Date.now(), rec = mem[key];
    if (!rec) {
      try { rec = JSON.parse(sessionStorage.getItem(key) || "null"); } catch (e) { rec = null; }
      if (rec) mem[key] = rec;
    }
    if (rec && now - rec.t < ttl) return Promise.resolve(rec.d);
    if (inflight[key]) return inflight[key];
    inflight[key] = fetch(url, { headers: { Accept: "application/json" } })
      .then(function (r) {
        if (!r.ok) { var err = new Error("HTTP " + r.status); err.status = r.status; throw err; }
        return r.json();
      })
      .then(function (d) {
        var fresh = { t: Date.now(), d: d };
        mem[key] = fresh;
        try { sessionStorage.setItem(key, JSON.stringify(fresh)); } catch (e) { /* quota */ }
        return d;
      })
      .catch(function (err) {
        if (rec) return rec.d; // better a stale answer than none
        throw err;
      })
      .then(function (d) { delete inflight[key]; return d; }, function (e) { delete inflight[key]; throw e; });
    return inflight[key];
  };

  /* ---------- Formatters ---------- */
  var cache = {};
  function nf(opts) {
    var k = JSON.stringify(opts);
    return cache[k] || (cache[k] = new Intl.NumberFormat("en-US", opts));
  }
  RK.fmt = {
    price: function (n, cur) {
      cur = cur || "USD";
      var d = Math.abs(n) >= 1 ? 2 : Math.abs(n) >= 0.01 ? 4 : 6;
      return nf({ style: "currency", currency: cur, minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
    },
    compact: function (n) { return nf({ style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2 }).format(n); },
    pct: function (n) { return (n > 0 ? "+" : "") + n.toFixed(2) + "%"; },
    qty: function (n) { return nf({ maximumSignificantDigits: 6 }).format(n); }
  };

  /* ---------- DOM helper (never uses innerHTML, so API strings stay inert) ---------- */
  RK.el = function (tag, props, kids) {
    var e = doc.createElement(tag), k;
    props = props || {};
    for (k in props) {
      if (k === "class") e.className = props[k];
      else if (k === "text") e.textContent = props[k];
      else if (props[k] !== false && props[k] != null) e.setAttribute(k, props[k] === true ? "" : props[k]);
    }
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? doc.createTextNode(c) : c); });
    return e;
  };
  RK.safeImg = function (u) { return typeof u === "string" && /^https:\/\//.test(u) ? u : ""; };
  RK.dirClass = function (n) { return n >= 0 ? "rk-up" : "rk-down"; };

  /* ---------- Header: border on scroll ---------- */
  var header = $("#rk-header");
  if (header) {
    var onScroll = function () { header.classList.toggle("is-scrolled", window.scrollY > 8); };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
  }

  /* ---------- Mobile menu ---------- */
  var menuBtn = $("#rk-menu"), nav = $("#rk-nav");
  if (menuBtn && nav) {
    var setMenu = function (open) {
      nav.classList.toggle("is-open", open);
      menuBtn.setAttribute("aria-expanded", String(open));
      menuBtn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    };
    menuBtn.addEventListener("click", function () { setMenu(menuBtn.getAttribute("aria-expanded") !== "true"); });
    doc.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && menuBtn.getAttribute("aria-expanded") === "true") { setMenu(false); menuBtn.focus(); }
    });
    nav.addEventListener("click", function (e) { if (e.target.closest("a")) setMenu(false); });
    window.matchMedia("(min-width: 1024px)").addEventListener("change", function (e) { if (e.matches) setMenu(false); });
  }

  /* ---------- Theme (reuses the template's switchmode.js) ---------- */
  var themeBtn = $("#rk-theme");
  function syncTheme() {
    var dark = doc.body.classList.contains("is_dark");
    if (themeBtn) {
      themeBtn.setAttribute("aria-pressed", String(dark));
      themeBtn.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    }
    var meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#0a0e17" : "#ffffff");
  }
  if (themeBtn) {
    themeBtn.addEventListener("click", function () {
      if (typeof window.switchTheme === "function") window.switchTheme();
      syncTheme();
    });
  }
  syncTheme();

  /* ---------- Ticker tape ---------- */
  var ticker = $("#rk-ticker");
  if (ticker) {
    RK.api(RK.URL.markets).then(function (coins) {
      var list = coins.filter(function (c) { return typeof c.current_price === "number"; }).slice(0, 16);
      if (!list.length) throw new Error("empty");

      function group(hidden) {
        var g = RK.el("div", { class: "rk-ticker-group", "aria-hidden": hidden ? "true" : false });
        list.forEach(function (c) {
          var ch = c.price_change_percentage_24h, img = RK.safeImg(c.image);
          g.appendChild(RK.el("a", { class: "rk-tick", href: "markets.html", tabindex: hidden ? "-1" : false }, [
            img ? RK.el("img", { src: img, alt: "", width: 18, height: 18, loading: "lazy" }) : null,
            RK.el("b", { text: String(c.symbol || "").toUpperCase() }),
            RK.el("span", { class: "rk-num", text: RK.fmt.price(c.current_price) }),
            typeof ch === "number" ? RK.el("span", { class: "rk-num " + RK.dirClass(ch), text: RK.fmt.pct(ch) }) : null
          ]));
        });
        return g;
      }

      var track = RK.el("div", { class: "rk-ticker-track" }, [group(false), group(true)]);
      ticker.textContent = "";
      ticker.appendChild(track);
      ticker.hidden = false;
      requestAnimationFrame(function () {
        var w = track.firstChild.offsetWidth || 2400;
        track.style.setProperty("--rk-dur", Math.max(30, Math.round(w / 45)) + "s");
      });
    }).catch(function () { ticker.hidden = true; });
  }
})();
