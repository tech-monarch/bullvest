/* Bullvest Globals markets page: top 100 assets, live from CoinGecko. Needs site.js (window.RK). */
(function () {
  "use strict";
  var RK = window.RK, doc = document;
  if (!RK) return;
  var el = RK.el, F = RK.fmt, SVGNS = "http://www.w3.org/2000/svg";
  function $(s, c) { return (c || doc).querySelector(s); }
  function $$(s, c) { return Array.prototype.slice.call((c || doc).querySelectorAll(s)); }
  function css(n) { return getComputedStyle(doc.body).getPropertyValue(n).trim(); }

  /* ---------- Global stats ---------- */
  function stat(id, value, sub, cls) {
    var v = $("#" + id + " .v"), s = $("#" + id + " small");
    if (v) v.textContent = value;
    if (s) { s.textContent = sub || ""; s.className = cls || ""; }
  }
  RK.api(RK.URL.global, 300000).then(function (r) {
    var d = r.data, ch = d.market_cap_change_percentage_24h_usd;
    stat("st-cap", F.compact(d.total_market_cap.usd), typeof ch === "number" ? F.pct(ch) + " in 24h" : "", typeof ch === "number" ? RK.dirClass(ch) : "");
    stat("st-vol", F.compact(d.total_volume.usd), "Last 24 hours");
    stat("st-dom", d.market_cap_percentage.btc.toFixed(1) + "%", "Bitcoin share of market cap");
  }).catch(function () { ["st-cap", "st-vol", "st-dom"].forEach(function (id) { stat(id, "Unavailable", ""); }); });
  RK.api(RK.URL.fng, 600000).then(function (r) {
    var d = r.data && r.data[0], val = d && Number(d.value);
    if (!d || isNaN(val)) throw new Error("bad");
    var arc = $("#fng-arc"); arc.style.visibility = "visible";
    arc.setAttribute("stroke-dasharray", val + " 100");
    arc.style.setProperty("--gc", val <= 44 ? css("--rk-neg") : val >= 56 ? css("--rk-pos") : "#e0a100");
    $("#fng-v").textContent = String(val); $("#fng-l").textContent = String(d.value_classification || "");
  }).catch(function () { $("#fng-v").textContent = "Unavailable"; });

  /* ---------- Table ---------- */
  var list = [], PAGE = 25;
  var T = { tab: "all", q: "", sort: "market_cap", dir: -1, shown: PAGE, watch: [] };
  try { T.watch = JSON.parse(localStorage.getItem("rk:watch") || "[]") || []; } catch (e) { T.watch = []; }
  var rowsEl = $("#mk-rows"), moreBtn = $("#mk-more");
  var STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9 6.8 19.7l1-5.9L3.5 9.7l5.9-.8L12 3.5z"/></svg>';
  var KEYS = { price: "current_price", c24: "price_change_percentage_24h", c7: "price_change_percentage_7d_in_currency", market_cap: "market_cap", vol: "total_volume" };

  function setPressed(group, test) { $$("button", group).forEach(function (b) { b.setAttribute("aria-pressed", String(test(b))); }); }
  function saveWatch() { try { localStorage.setItem("rk:watch", JSON.stringify(T.watch)); } catch (e) { /* private mode */ } }
  function spark(series) {
    if (!series || series.length < 3) return null;
    var step = Math.max(1, Math.floor(series.length / 40)), s = [], i;
    for (i = 0; i < series.length; i += step) s.push(series[i]);
    var mn = Math.min.apply(null, s), mx = Math.max.apply(null, s), sp = mx - mn || 1;
    var pts = s.map(function (v, k) { return (k * 104 / (s.length - 1)).toFixed(1) + "," + (3 + 26 * (1 - (v - mn) / sp)).toFixed(1); }).join(" ");
    var sv = doc.createElementNS(SVGNS, "svg");
    sv.setAttribute("class", "lp-spark"); sv.setAttribute("viewBox", "0 0 104 32"); sv.setAttribute("preserveAspectRatio", "none"); sv.setAttribute("aria-hidden", "true");
    var pl = doc.createElementNS(SVGNS, "polyline"); pl.setAttribute("points", pts); sv.appendChild(pl);
    return sv;
  }
  function pctCell(n) { return el("td", { class: "r rk-num " + (typeof n === "number" ? RK.dirClass(n) : ""), text: typeof n === "number" ? F.pct(n) : "n/a" }); }

  function buildRow(c) {
    var sym = String(c.symbol || "").toUpperCase(), img = RK.safeImg(c.image), on = T.watch.indexOf(c.id) > -1;
    var star = el("button", { class: "lp-star", type: "button", "aria-pressed": String(on), "aria-label": (on ? "Remove " : "Add ") + c.name + (on ? " from" : " to") + " watchlist" });
    star.innerHTML = STAR; // static markup only
    star.addEventListener("click", function () {
      var i = T.watch.indexOf(c.id); if (i > -1) T.watch.splice(i, 1); else T.watch.push(c.id);
      saveWatch(); render();
    });
    var seven = c.price_change_percentage_7d_in_currency, up7 = typeof seven === "number" ? seven >= 0 : true;
    return el("tr", {}, [
      el("td", { class: "star" }, [star]),
      el("td", { class: "rank col-rank rk-num", text: String(c.market_cap_rank || "") }),
      el("td", {}, [el("span", { class: "lp-asset", style: "cursor:default" }, [
        el("span", { class: "lp-coin" }, [img ? el("img", { src: img, alt: "", width: 30, height: 30, loading: "lazy" }) : null]),
        el("span", {}, [el("strong", { text: c.name }), el("span", { class: "sym", text: sym })])
      ])]),
      el("td", { class: "r price rk-num", text: F.price(c.current_price) }),
      pctCell(c.price_change_percentage_24h),
      (function () { var t = pctCell(seven); t.className += " col-7d"; return t; })(),
      el("td", { class: "r col-mcap rk-num", text: c.market_cap ? F.compact(c.market_cap) : "n/a" }),
      el("td", { class: "r col-vol rk-num", text: c.total_volume ? F.compact(c.total_volume) : "n/a" }),
      el("td", { class: "col-spark " + (up7 ? "rk-up" : "rk-down") }, [spark(c.sparkline_in_7d && c.sparkline_in_7d.price)]),
      el("td", { class: "r" }, [el("a", { class: "rk-btn rk-btn-line rk-btn-sm", href: "buy.html?asset=" + encodeURIComponent(c.id) }, ["Buy", el("span", { class: "rk-sr", text: " " + c.name })])])
    ]);
  }
  function filtered() {
    var q = T.q.trim().toLowerCase(), out = list.slice();
    if (T.tab === "gainers") out = out.filter(function (c) { return c.price_change_percentage_24h > 0; });
    else if (T.tab === "losers") out = out.filter(function (c) { return c.price_change_percentage_24h < 0; });
    else if (T.tab === "watch") out = out.filter(function (c) { return T.watch.indexOf(c.id) > -1; });
    if (q) out = out.filter(function (c) { return c.name.toLowerCase().indexOf(q) > -1 || String(c.symbol).toLowerCase().indexOf(q) > -1; });
    var k = KEYS[T.sort] || "market_cap";
    out.sort(function (a, b) {
      var x = a[k], y = b[k];
      x = typeof x === "number" ? x : -Infinity; y = typeof y === "number" ? y : -Infinity;
      return (x - y) * T.dir;
    });
    return out;
  }
  function render() {
    var all = filtered(), shown = all.slice(0, T.shown);
    rowsEl.textContent = "";
    if (!shown.length) {
      rowsEl.appendChild(el("tr", {}, [el("td", { class: "lp-empty", colspan: "10", text: T.tab === "watch" && !T.q ? "Star an asset to add it to your watchlist." : "No matching assets." })]));
    } else shown.forEach(function (c) { rowsEl.appendChild(buildRow(c)); });
    moreBtn.hidden = all.length <= T.shown;
    moreBtn.textContent = "Show more (" + Math.min(PAGE, all.length - T.shown) + " of " + (all.length - T.shown) + " remaining)";
    $$("[data-sort]").forEach(function (b) {
      var active = b.dataset.sort === T.sort;
      b.parentNode.setAttribute("aria-sort", active ? (T.dir > 0 ? "ascending" : "descending") : "none");
      b.dataset.dir = active ? (T.dir > 0 ? "▲" : "▼") : "";
    });
  }
  $("#mk-tabs").addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b) return; T.tab = b.dataset.tab; T.shown = PAGE; setPressed(this, function (x) { return x === b; }); render(); });
  $("#mk-q").addEventListener("input", function () { T.q = this.value; T.shown = PAGE; render(); });
  moreBtn.addEventListener("click", function () { T.shown += PAGE; render(); });
  $("#mk-head").addEventListener("click", function (e) {
    var b = e.target.closest("[data-sort]"); if (!b) return;
    if (T.sort === b.dataset.sort) T.dir = -T.dir; else { T.sort = b.dataset.sort; T.dir = -1; }
    render();
  });

  RK.api(RK.URL.markets100).then(function (d) {
    list = d.filter(function (c) { return typeof c.current_price === "number"; });
    if (!list.length) throw new Error("empty");
    $("#mk-note").textContent = "Prices in US dollars from CoinGecko, refreshed when the page loads.";
    render();
  }).catch(function (e) {
    rowsEl.textContent = "";
    rowsEl.appendChild(el("tr", {}, [el("td", { class: "lp-empty", colspan: "10", text: e && e.status === 429 ? "The price service is busy. Please reload in a moment." : "Live prices are unavailable right now." })]));
    moreBtn.hidden = true;
  });
})();
