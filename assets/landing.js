/* Bullvest Globals landing page. Needs assets/site.js (window.RK) loaded first.
   Every number shown comes from a live API response. Nothing is hard-coded,
   and each block degrades to a clear message when its data is unavailable. */
(function () {
  "use strict";

  var RK = window.RK, doc = document;
  if (!RK) return;
  var el = RK.el, F = RK.fmt;
  function $(s, c) { return (c || doc).querySelector(s); }
  function $$(s, c) { return Array.prototype.slice.call((c || doc).querySelectorAll(s)); }
  function css(n) { return getComputedStyle(doc.body).getPropertyValue(n).trim(); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  var SVGNS = "http://www.w3.org/2000/svg";

  var marketList = [], byId = {};
  var marketsReady = RK.api(RK.URL.markets).then(function (list) {
    marketList = list.filter(function (c) { return typeof c.current_price === "number"; });
    marketList.forEach(function (c) { byId[c.id] = c; });
    return marketList;
  });

  /* ======================================================================
     1. Interactive chart
     ====================================================================== */
  var COLORS = { sma: "#e0a100", ema: "#8b5cf6", bb: "#14b8a6" };
  var S = {
    id: "bitcoin", sym: "BTC", name: "Bitcoin", days: 7, type: "line",
    ind: { sma: true, ema: false, bb: false, vol: true, rsi: false },
    pts: [], calc: {}, token: 0, intro: true, hover: -1
  };
  var box = $("#lp-chartbox"), svg = $("#lp-svg"), tip = $("#lp-tip"), stateEl = $("#lp-state");
  var geom = null;

  /* --- indicator maths (computed in the browser from the fetched closes) --- */
  function sma(a, n) {
    var o = [], s = 0, i;
    for (i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; o.push(i >= n - 1 ? s / n : null); }
    return o;
  }
  function ema(a, n) {
    var o = [], k = 2 / (n + 1), p = null, i, j, s;
    for (i = 0; i < a.length; i++) {
      if (i < n - 1) { o.push(null); continue; }
      if (p === null) { s = 0; for (j = i - n + 1; j <= i; j++) s += a[j]; p = s / n; }
      else p = a[i] * k + p * (1 - k);
      o.push(p);
    }
    return o;
  }
  function bollinger(a, n, m) {
    var mid = sma(a, n), up = [], lo = [], i, j, v, sd;
    for (i = 0; i < a.length; i++) {
      if (mid[i] === null) { up.push(null); lo.push(null); continue; }
      v = 0;
      for (j = i - n + 1; j <= i; j++) v += Math.pow(a[j] - mid[i], 2);
      sd = Math.sqrt(v / n);
      up.push(mid[i] + m * sd); lo.push(mid[i] - m * sd);
    }
    return { up: up, lo: lo };
  }
  function rsi(a, n) {
    var o = [null], g = 0, l = 0, i, d, up, dn;
    for (i = 1; i < a.length; i++) {
      d = a[i] - a[i - 1]; up = d > 0 ? d : 0; dn = d < 0 ? -d : 0;
      if (i <= n) {
        g += up; l += dn;
        if (i === n) { g /= n; l /= n; o.push(l === 0 ? 100 : 100 - 100 / (1 + g / l)); } else o.push(null);
      } else {
        g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n;
        o.push(l === 0 ? 100 : 100 - 100 / (1 + g / l));
      }
    }
    return o;
  }
  function compute() {
    var c = S.pts.map(function (p) { return p.c; });
    S.calc = { sma: sma(c, 20), ema: ema(c, 50), bb: bollinger(c, 20, 2), rsi: rsi(c, 14) };
  }

  function decimate(rows, max) {
    if (rows.length <= max) return rows;
    var step = Math.ceil(rows.length / max), out = [], i;
    for (i = 0; i < rows.length; i += step) out.push(rows[i]);
    if (out[out.length - 1] !== rows[rows.length - 1]) out.push(rows[rows.length - 1]);
    return out;
  }

  /* --- loading states --- */
  function showState(kind, rateLimited) {
    stateEl.hidden = false;
    stateEl.textContent = "";
    if (kind === "loading") {
      stateEl.appendChild(el("div", { class: "lp-spin" }));
      stateEl.appendChild(el("span", { text: "Loading chart" }));
    } else {
      stateEl.appendChild(el("span", { text: rateLimited
        ? "The price service is busy. Please try again in a moment."
        : "Live chart data is unavailable right now." }));
      var b = el("button", { class: "rk-btn rk-btn-soft rk-btn-sm", type: "button", text: "Try again" });
      b.addEventListener("click", load);
      stateEl.appendChild(b);
    }
  }
  function hideState() { stateEl.hidden = true; }

  function load() {
    var tok = ++S.token, p;
    showState("loading");
    hideTip();
    if (S.type === "line") {
      p = RK.api(RK.URL.chart(S.id, S.days), 300000).then(function (d) {
        var vols = d.total_volumes || [];
        return (d.prices || []).map(function (r, i) {
          return { t: r[0], o: r[1], h: r[1], l: r[1], c: r[1], v: vols[i] ? vols[i][1] : null };
        });
      });
    } else {
      p = RK.api(RK.URL.ohlc(S.id, S.days), 300000).then(function (d) {
        return d.map(function (r) { return { t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: null }; });
      });
    }
    p.then(function (rows) {
      if (tok !== S.token) return;
      rows = decimate(rows, 300);
      if (rows.length < 3) throw new Error("no data");
      S.pts = rows; compute(); hideState(); render(); updateQuote();
      if (S.intro) {
        S.intro = false; box.classList.add("is-intro");
        setTimeout(function () { box.classList.remove("is-intro"); }, 1500);
      }
      $("#lp-updated").textContent = "Data: CoinGecko, " + new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
    }).catch(function (e) {
      if (tok !== S.token) return;
      S.pts = []; svg.textContent = ""; showState("error", e && e.status === 429);
    });
  }

  /* --- formatting for axes and tooltip --- */
  function axisPrice(v) {
    if (Math.abs(v) >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: 0 });
    if (Math.abs(v) >= 1) return v.toFixed(2);
    return String(Number(v.toPrecision(3)));
  }
  function xLabel(t) {
    var d = new Date(t);
    if (S.days <= 1) return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
    if (S.days <= 90) return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    return d.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
  }
  function fullTime(t) {
    var d = new Date(t);
    if (S.days > 90) return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
    return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  }

  /* --- drawing (plain SVG, sized in real pixels so text stays crisp) --- */
  function render() {
    var pts = S.pts, n = pts.length, W = box.clientWidth;
    if (!n || !W) return;
    var candle = S.type === "candle", showVol = S.ind.vol && !candle && pts[0].v != null;
    var L = 4, R = 58, T = 8, mainH = W < 480 ? 220 : 270, rsiH = S.ind.rsi ? 76 : 0, gap = S.ind.rsi ? 14 : 0, AX = 24;
    var H = T + mainH + gap + rsiH + AX, plotW = W - L - R;
    var pos = css("--rk-pos"), neg = css("--rk-neg");

    var lo = Infinity, hi = -Infinity, i, v;
    for (i = 0; i < n; i++) {
      if (pts[i].l < lo) lo = pts[i].l;
      if (pts[i].h > hi) hi = pts[i].h;
      if (S.ind.bb && S.calc.bb.up[i] != null) { hi = Math.max(hi, S.calc.bb.up[i]); lo = Math.min(lo, S.calc.bb.lo[i]); }
    }
    var span = hi - lo || hi * 0.01 || 1;
    lo -= span * (showVol ? 0.16 : 0.08); hi += span * 0.08;
    function y(val) { return T + mainH * (1 - (val - lo) / (hi - lo)); }
    function x(idx) { return candle ? L + (idx + 0.5) * plotW / n : L + idx * plotW / (n - 1); }
    geom = { L: L, R: R, T: T, W: W, H: H, plotW: plotW, mainH: mainH, rsiH: rsiH, gap: gap, x: x, y: y, n: n };

    var o = [];
    o.push('<defs><linearGradient id="lp-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--rk-primary);stop-opacity:.16"/><stop offset="1" style="stop-color:var(--rk-primary);stop-opacity:0"/></linearGradient></defs>');

    /* grid + y labels */
    for (i = 0; i < 5; i++) {
      var gy = T + mainH * i / 4;
      v = hi - (hi - lo) * i / 4;
      o.push('<line class="g-line" x1="' + L + '" x2="' + (L + plotW) + '" y1="' + gy.toFixed(1) + '" y2="' + gy.toFixed(1) + '"/>');
      o.push('<text class="g-axis" x="' + (L + plotW + 8) + '" y="' + (gy + 4).toFixed(1) + '">' + axisPrice(v) + '</text>');
    }

    /* volume bars */
    if (showVol) {
      var maxV = 0; for (i = 0; i < n; i++) if (pts[i].v > maxV) maxV = pts[i].v;
      var bw = Math.max(1, plotW / n * 0.7), vmax = mainH * 0.16;
      for (i = 0; i < n; i++) {
        if (!pts[i].v) continue;
        var bh = pts[i].v / maxV * vmax;
        o.push('<rect x="' + (x(i) - bw / 2).toFixed(1) + '" y="' + (T + mainH - bh).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '" fill="var(--rk-muted)" opacity=".22"/>');
      }
    }

    /* bollinger band */
    if (S.ind.bb) {
      var up = [], dn = [];
      for (i = 0; i < n; i++) if (S.calc.bb.up[i] != null) { up.push(x(i).toFixed(1) + "," + y(S.calc.bb.up[i]).toFixed(1)); dn.unshift(x(i).toFixed(1) + "," + y(S.calc.bb.lo[i]).toFixed(1)); }
      if (up.length > 1) {
        o.push('<polygon points="' + up.concat(dn).join(" ") + '" fill="' + COLORS.bb + '" opacity=".09"/>');
        o.push('<polyline points="' + up.join(" ") + '" fill="none" stroke="' + COLORS.bb + '" stroke-width="1" opacity=".8"/>');
        o.push('<polyline points="' + dn.slice().reverse().join(" ") + '" fill="none" stroke="' + COLORS.bb + '" stroke-width="1" opacity=".8"/>');
      }
    }

    /* price: line + area, or candles */
    if (!candle) {
      var pp = []; for (i = 0; i < n; i++) pp.push(x(i).toFixed(1) + "," + y(pts[i].c).toFixed(1));
      o.push('<polygon class="price-area" points="' + x(0).toFixed(1) + ',' + (T + mainH) + ' ' + pp.join(" ") + ' ' + x(n - 1).toFixed(1) + ',' + (T + mainH) + '"/>');
      o.push('<polyline class="price-line" points="' + pp.join(" ") + '"/>');
    } else {
      var cw = Math.max(2, plotW / n * 0.62);
      for (i = 0; i < n; i++) {
        var p = pts[i], col = p.c >= p.o ? pos : neg, cx = x(i), top = y(Math.max(p.o, p.c)), bot = y(Math.min(p.o, p.c));
        o.push('<line x1="' + cx.toFixed(1) + '" x2="' + cx.toFixed(1) + '" y1="' + y(p.h).toFixed(1) + '" y2="' + y(p.l).toFixed(1) + '" stroke="' + col + '" stroke-width="1"/>');
        o.push('<rect x="' + (cx - cw / 2).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + cw.toFixed(1) + '" height="' + Math.max(1, bot - top).toFixed(1) + '" fill="' + col + '"/>');
      }
    }

    /* moving averages */
    ["sma", "ema"].forEach(function (k) {
      if (!S.ind[k]) return;
      var pts2 = [];
      for (var j = 0; j < n; j++) if (S.calc[k][j] != null) pts2.push(x(j).toFixed(1) + "," + y(S.calc[k][j]).toFixed(1));
      if (pts2.length > 1) o.push('<polyline points="' + pts2.join(" ") + '" fill="none" stroke="' + COLORS[k] + '" stroke-width="1.6" stroke-linejoin="round"/>');
    });

    /* RSI panel */
    if (S.ind.rsi) {
      var rt = T + mainH + gap;
      var ry = function (val) { return rt + rsiH * (1 - val / 100); };
      [30, 70].forEach(function (lv) {
        o.push('<line class="g-line" x1="' + L + '" x2="' + (L + plotW) + '" y1="' + ry(lv).toFixed(1) + '" y2="' + ry(lv).toFixed(1) + '"/>');
        o.push('<text class="g-axis" x="' + (L + plotW + 8) + '" y="' + (ry(lv) + 4).toFixed(1) + '">' + lv + '</text>');
      });
      o.push('<rect x="' + L + '" y="' + rt + '" width="' + plotW + '" height="' + rsiH + '" fill="none" stroke="var(--rk-line)"/>');
      var rp = []; for (i = 0; i < n; i++) if (S.calc.rsi[i] != null) rp.push(x(i).toFixed(1) + "," + ry(S.calc.rsi[i]).toFixed(1));
      if (rp.length > 1) o.push('<polyline points="' + rp.join(" ") + '" fill="none" stroke="' + COLORS.ema + '" stroke-width="1.5" stroke-linejoin="round"/>');
      o.push('<text class="g-axis" x="' + (L + 6) + '" y="' + (rt + 14) + '">RSI 14</text>');
    }

    /* x labels */
    var ly = H - 6;
    for (i = 0; i < 5; i++) {
      var idx = Math.round(i * (n - 1) / 4), anchor = i === 0 ? "start" : i === 4 ? "end" : "middle";
      var lx = i === 4 ? L + plotW : i === 0 ? L : x(idx);
      o.push('<text class="g-axis" text-anchor="' + anchor + '" x="' + lx.toFixed(1) + '" y="' + ly + '">' + xLabel(pts[idx].t) + '</text>');
    }

    /* crosshair (positioned on pointer move) */
    o.push('<line class="cross" id="lp-cx" x1="0" x2="0" y1="' + T + '" y2="' + (T + mainH + gap + rsiH) + '" visibility="hidden"/>');
    o.push('<circle class="cross-dot" id="lp-cd" r="4.5" cx="0" cy="0" visibility="hidden"/>');

    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("height", H);
    svg.innerHTML = o.join(""); // numbers and fixed strings only, no API text
    box.style.minHeight = H + "px";
    if (S.hover >= 0 && S.hover < n) showCross(S.hover);
  }

  /* --- crosshair + tooltip --- */
  function hideTip() {
    S.hover = -1; tip.hidden = true;
    var cx = $("#lp-cx", svg), cd = $("#lp-cd", svg);
    if (cx) cx.setAttribute("visibility", "hidden");
    if (cd) cd.setAttribute("visibility", "hidden");
  }
  function row(k, v) { return el("div", { class: "r" }, [el("span", { text: k }), el("span", { class: "rk-num", text: v })]); }
  function showCross(i) {
    if (!geom || !S.pts[i]) return;
    S.hover = i;
    var p = S.pts[i], cx = geom.x(i), cl = $("#lp-cx", svg), cd = $("#lp-cd", svg);
    cl.setAttribute("x1", cx); cl.setAttribute("x2", cx); cl.setAttribute("visibility", "visible");
    if (S.type === "line") { cd.setAttribute("cx", cx); cd.setAttribute("cy", geom.y(p.c)); cd.setAttribute("visibility", "visible"); }
    else cd.setAttribute("visibility", "hidden");

    tip.textContent = "";
    tip.appendChild(el("div", { class: "t", text: fullTime(p.t) }));
    if (S.type === "line") tip.appendChild(row("Price", F.price(p.c)));
    else { tip.appendChild(row("Open", F.price(p.o))); tip.appendChild(row("High", F.price(p.h))); tip.appendChild(row("Low", F.price(p.l))); tip.appendChild(row("Close", F.price(p.c))); }
    if (S.ind.vol && p.v != null && S.type === "line") tip.appendChild(row("Volume 24h", F.compact(p.v)));
    if (S.ind.sma && S.calc.sma[i] != null) tip.appendChild(row("SMA 20", F.price(S.calc.sma[i])));
    if (S.ind.ema && S.calc.ema[i] != null) tip.appendChild(row("EMA 50", F.price(S.calc.ema[i])));
    if (S.ind.bb && S.calc.bb.up[i] != null) { tip.appendChild(row("Band high", F.price(S.calc.bb.up[i]))); tip.appendChild(row("Band low", F.price(S.calc.bb.lo[i]))); }
    if (S.ind.rsi && S.calc.rsi[i] != null) tip.appendChild(row("RSI 14", S.calc.rsi[i].toFixed(1)));
    tip.hidden = false;
    var w = tip.offsetWidth, left = cx + 14;
    if (left + w > geom.W - 4) left = cx - 14 - w;
    tip.style.left = Math.max(4, left) + "px";
  }
  function idxFromEvent(e) {
    var r = svg.getBoundingClientRect(), xx = e.clientX - r.left, rel = (xx - geom.L) / geom.plotW;
    return clamp(S.type === "candle" ? Math.floor(rel * geom.n) : Math.round(rel * (geom.n - 1)), 0, geom.n - 1);
  }
  svg.addEventListener("pointermove", function (e) { if (geom && S.pts.length) showCross(idxFromEvent(e)); });
  svg.addEventListener("pointerdown", function (e) { if (geom && S.pts.length) showCross(idxFromEvent(e)); });
  svg.addEventListener("pointerleave", hideTip);
  svg.setAttribute("tabindex", "0");
  svg.addEventListener("keydown", function (e) {
    if (!S.pts.length) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      var i = S.hover < 0 ? S.pts.length - 1 : S.hover + (e.key === "ArrowLeft" ? -1 : 1);
      showCross(clamp(i, 0, S.pts.length - 1));
    } else if (e.key === "Escape") hideTip();
  });

  /* --- quote header --- */
  function updateQuote() {
    var pts = S.pts, m = byId[S.id], last = pts.length ? pts[pts.length - 1].c : null;
    var price = m ? m.current_price : last;
    var chgEl = $("#lp-q-chg"), priceEl = $("#lp-q-price");
    $("#lp-q-name").firstChild.nodeValue = S.name;
    $("#lp-q-sym").textContent = S.sym;
    if (price != null) priceEl.textContent = F.price(price);
    if (pts.length > 1) {
      var ch = (pts[pts.length - 1].c / pts[0].c - 1) * 100;
      chgEl.textContent = F.pct(ch) + "  " + $("#lp-ranges [aria-pressed='true']").textContent;
      chgEl.className = RK.dirClass(ch);
    }
    var icon = $("#lp-q-icon"), img = m && RK.safeImg(m.image);
    icon.textContent = "";
    if (img) icon.appendChild(el("img", { src: img, alt: "", width: 36, height: 36 }));
  }

  /* --- controls --- */
  var pillsEl = $("#lp-pills");
  function setPressed(group, test) { $$("button", group).forEach(function (b) { b.setAttribute("aria-pressed", String(test(b))); }); }
  function selectAsset(id, sym, name) {
    S.id = id; S.sym = sym; S.name = name; S.hover = -1;
    var known = $$("button", pillsEl).some(function (b) { return b.dataset.id === id; });
    $$(".is-temp", pillsEl).forEach(function (b) { if (b.dataset.id !== id) b.remove(); });
    if (!known) {
      pillsEl.appendChild(el("button", { class: "lp-pill is-temp", type: "button", "data-id": id, "data-sym": sym, "data-name": name, text: sym }));
    }
    setPressed(pillsEl, function (b) { return b.dataset.id === id; });
    updateQuote(); load();
  }
  pillsEl.addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    selectAsset(b.dataset.id, b.dataset.sym, b.dataset.name);
  });
  $("#lp-ranges").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    S.days = Number(b.dataset.days); setPressed(this, function (x) { return x === b; }); load();
  });
  $("#lp-types").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    S.type = b.dataset.type; setPressed(this, function (x) { return x === b; });
    $("[data-ind='vol']").disabled = S.type === "candle";
    load();
  });
  $("#lp-chips").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b || b.disabled) return;
    var k = b.dataset.ind; S.ind[k] = !S.ind[k];
    b.setAttribute("aria-pressed", String(S.ind[k]));
    if (S.pts.length) render();
  });

  if (window.ResizeObserver) new ResizeObserver(function () { if (S.pts.length) render(); }).observe(box);
  new MutationObserver(function () { if (S.pts.length) render(); }).observe(doc.body, { attributes: true, attributeFilter: ["class"] });

  load();
  marketsReady.then(updateQuote, function () {});

  /* ======================================================================
     2. Market stats
     ====================================================================== */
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
  }).catch(function () {
    ["st-cap", "st-vol", "st-dom"].forEach(function (id) { stat(id, "Unavailable", ""); });
  });
  RK.api(RK.URL.fng, 600000).then(function (r) {
    var d = r.data && r.data[0], val = d && Number(d.value);
    if (!d || isNaN(val)) throw new Error("bad");
    var arc = $("#fng-arc");
    arc.style.visibility = "visible";
    arc.setAttribute("stroke-dasharray", val + " 100");
    arc.style.setProperty("--gc", val <= 44 ? css("--rk-neg") : val >= 56 ? css("--rk-pos") : "#e0a100");
    $("#fng-v").textContent = String(val);
    $("#fng-l").textContent = String(d.value_classification || "");
  }).catch(function () { $("#fng-v").textContent = "Unavailable"; });

  /* ======================================================================
     3. Markets table (tabs, search, watchlist)
     ====================================================================== */
  var T = { tab: "all", q: "", expanded: false, watch: [] };
  try { T.watch = JSON.parse(localStorage.getItem("rk:watch") || "[]") || []; } catch (e) { T.watch = []; }
  var rowsEl = $("#lp-rows"), moreBtn = $("#lp-more");

  function saveWatch() { try { localStorage.setItem("rk:watch", JSON.stringify(T.watch)); } catch (e) { /* private mode */ } }
  function sparkSvg(series) {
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
  var STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9 6.8 19.7l1-5.9L3.5 9.7l5.9-.8L12 3.5z"/></svg>';
  function scrollToWidget() {
    $("#lp-widget").scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  }

  function buildRow(c, rank) {
    var ch = c.price_change_percentage_24h, sym = String(c.symbol || "").toUpperCase(), img = RK.safeImg(c.image);
    var on = T.watch.indexOf(c.id) > -1;
    var star = el("button", { class: "lp-star", type: "button", "aria-pressed": String(on), "aria-label": (on ? "Remove " : "Add ") + c.name + (on ? " from" : " to") + " watchlist" });
    star.innerHTML = STAR; // static markup only
    star.addEventListener("click", function () {
      var i = T.watch.indexOf(c.id);
      if (i > -1) T.watch.splice(i, 1); else T.watch.push(c.id);
      saveWatch(); renderTable();
    });
    var asset = el("button", { class: "lp-asset", type: "button", title: "Show " + c.name + " chart" }, [
      el("span", { class: "lp-coin" }, [img ? el("img", { src: img, alt: "", width: 30, height: 30, loading: "lazy" }) : null]),
      el("span", {}, [el("strong", { text: c.name }), el("span", { class: "sym", text: sym })])
    ]);
    asset.addEventListener("click", function () { selectAsset(c.id, sym, c.name); scrollToWidget(); });
    var sp = sparkSvg(c.sparkline_in_7d && c.sparkline_in_7d.price);
    var seven = c.price_change_percentage_7d_in_currency;
    var up7 = typeof seven === "number" ? seven >= 0 : ch >= 0;
    return el("tr", {}, [
      el("td", { class: "star" }, [star]),
      el("td", { class: "rank col-rank rk-num", text: String(rank) }),
      el("td", {}, [asset]),
      el("td", { class: "r price rk-num", text: F.price(c.current_price) }),
      el("td", { class: "r rk-num " + (typeof ch === "number" ? RK.dirClass(ch) : ""), text: typeof ch === "number" ? F.pct(ch) : "n/a" }),
      el("td", { class: "r col-mcap rk-num", text: c.market_cap ? F.compact(c.market_cap) : "n/a" }),
      el("td", { class: "col-spark " + (up7 ? "rk-up" : "rk-down") }, [sp]),
      el("td", { class: "r" }, [el("a", { class: "rk-btn rk-btn-line rk-btn-sm", href: "buy.html?asset=" + encodeURIComponent(c.id) }, ["Buy", el("span", { class: "rk-sr", text: " " + c.name })])])
    ]);
  }
  function visible() {
    var list = marketList.slice(), q = T.q.trim().toLowerCase(), limit;
    var hasCh = function (c) { return typeof c.price_change_percentage_24h === "number"; };
    if (T.tab === "gainers") list = list.filter(hasCh).sort(function (a, b) { return b.price_change_percentage_24h - a.price_change_percentage_24h; }).slice(0, 10);
    else if (T.tab === "losers") list = list.filter(hasCh).sort(function (a, b) { return a.price_change_percentage_24h - b.price_change_percentage_24h; }).slice(0, 10);
    else if (T.tab === "watch") list = list.filter(function (c) { return T.watch.indexOf(c.id) > -1; });
    if (q) list = list.filter(function (c) { return c.name.toLowerCase().indexOf(q) > -1 || String(c.symbol).toLowerCase().indexOf(q) > -1; });
    var total = list.length;
    limit = T.tab === "all" && !T.expanded && !q ? 8 : total;
    return { list: list.slice(0, limit), total: total };
  }
  function renderTable() {
    var v = visible();
    rowsEl.textContent = "";
    if (!v.list.length) {
      var msg = T.tab === "watch" && !T.q ? "Star an asset to add it to your watchlist." : "No matching assets.";
      rowsEl.appendChild(el("tr", {}, [el("td", { class: "lp-empty", colspan: "8", text: msg })]));
    } else {
      v.list.forEach(function (c) { rowsEl.appendChild(buildRow(c, marketList.indexOf(c) + 1)); });
    }
    moreBtn.hidden = !(T.tab === "all" && !T.q && v.total > 8);
    moreBtn.textContent = T.expanded ? "Show fewer" : "Show all " + marketList.length;
    $("#lp-note").textContent = "Prices in US dollars from CoinGecko, refreshed when the page loads.";
  }
  $("#lp-tabs").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    T.tab = b.dataset.tab; setPressed(this, function (x) { return x === b; }); renderTable();
  });
  $("#lp-q").addEventListener("input", function () { T.q = this.value; renderTable(); });
  moreBtn.addEventListener("click", function () { T.expanded = !T.expanded; renderTable(); });

  /* ======================================================================
     4. Heat map
     ====================================================================== */
  function renderMap() {
    var map = $("#lp-map"); map.textContent = "";
    marketList.slice(0, 13).forEach(function (c) {
      var ch = c.price_change_percentage_24h, sym = String(c.symbol || "").toUpperCase();
      var t = el("button", { class: "lp-tile", type: "button", title: c.name + " " + F.price(c.current_price), "aria-label": c.name + (typeof ch === "number" ? ", " + F.pct(ch) + " in 24 hours" : "") }, [
        el("b", { text: sym }), el("span", { class: "rk-num", text: typeof ch === "number" ? F.pct(ch) : "n/a" })
      ]);
      var mag = typeof ch === "number" ? Math.abs(ch) : 0;
      t.style.setProperty("--tc", typeof ch === "number" && ch < 0 ? "var(--rk-neg)" : "var(--rk-pos)");
      t.style.setProperty("--a", clamp(8 + mag * 7, 8, 58) + "%");
      t.addEventListener("click", function () { selectAsset(c.id, sym, c.name); scrollToWidget(); });
      map.appendChild(t);
    });
  }

  marketsReady.then(function () {
    if (!marketList.length) throw new Error("empty");
    renderTable(); renderMap();
  }).catch(function () {
    rowsEl.textContent = "";
    rowsEl.appendChild(el("tr", {}, [el("td", { class: "lp-empty", colspan: "8", text: "Live prices are unavailable right now." })]));
    $("#lp-note").textContent = "See all markets for current prices.";
    moreBtn.hidden = true;
    var map = $("#lp-map"); map.textContent = ""; map.appendChild(el("p", { class: "lp-empty", text: "Market map unavailable right now." }));
  });

  /* ======================================================================
     5. Converter (rates from /simple/price)
     ====================================================================== */
  var amt = $("#cv-amt"), cur = $("#cv-cur"), asset = $("#cv-asset"), out = $("#cv-out"), rate = $("#cv-rate"), buy = $("#cv-buy");
  var ids = $$("option", asset).map(function (o) { return o.value; });
  var rates = null;
  function convert() {
    var opt = asset.options[asset.selectedIndex], sym = opt.dataset.sym;
    buy.textContent = "Buy " + sym;
    var qa = parseFloat(String(amt.value).replace(/,/g, ""));
    buy.href = "buy.html?asset=" + encodeURIComponent(asset.value) + (cur.value === "USD" && qa > 0 ? "&amount=" + qa : "");
    if (!rates || !rates[asset.value]) { out.textContent = "n/a"; rate.textContent = "Live rates are unavailable right now."; return; }
    var px = rates[asset.value][cur.value.toLowerCase()];
    var a = parseFloat(String(amt.value).replace(/,/g, ""));
    if (!(px > 0)) { out.textContent = "n/a"; rate.textContent = "Rate unavailable for this pair."; return; }
    out.textContent = isFinite(a) && a >= 0 ? F.qty(a / px) + " " + sym : "Enter an amount";
    rate.textContent = "1 " + sym + " = " + F.price(px, cur.value) + ". Estimate at market price, fees not included.";
  }
  [amt, cur, asset].forEach(function (n) { n.addEventListener("input", convert); n.addEventListener("change", convert); });
  RK.api(RK.URL.simple(ids), 120000).then(function (d) { rates = d; convert(); }).catch(function () { rates = null; convert(); });
  convert();
})();
