/* Investment simulator. Play money only: nothing here touches the real balance.
   Prices come from a deterministic formula of the clock (a long-run upward drift plus several waves and small
   jitter), so every visitor sees the same market, it keeps moving while the page is closed, and charts for any
   past range can be drawn without storing history. Each person's cash, holdings and trades live in this browser. */
(function () {
  "use strict";
  var RK = window.RK, doc = document;
  if (!RK) return;
  var el = RK.el, main = doc.getElementById("db-main");
  var TICK = 2000, DAY = 864e5;

  var usdFmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  var usd = function (n) { return usdFmt.format(isFinite(n) ? n : 0); };
  var px$ = function (n) { return RK.fmt.price(n); };
  var qty = function (n) { return RK.fmt.qty(n); };
  var pct = function (n) { return (n > 0 ? "+" : "") + n.toFixed(2) + "%"; };
  var t = function (tag, cls, kids) { return el(tag, cls ? { class: cls } : {}, kids); };
  var dirCls = function (n) { return n >= 0 ? "sm-up" : "sm-down"; };
  var NS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs, kids) { var e = doc.createElementNS(NS, tag); for (var k in attrs || {}) e.setAttribute(k, attrs[k]); (kids || []).forEach(function (c) { e.appendChild(c); }); return e; }
  function toast(msg) { var n = t("div", "db-toast", [msg]); n.setAttribute("role", "status"); doc.body.appendChild(n); setTimeout(function () { n.remove(); }, 3000); }
  function btn(label, cls, fn) { var b = el("button", { class: "db-btn " + (cls || ""), type: "button", text: label }); if (fn) b.addEventListener("click", fn); return b; }
  function when(ms) { var d = new Date(ms); return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + ", " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); }

  /* ---------- Market (shared with the server: assets/market.js) ---------- */
  var M = window.RKMarket;
  if (!M) { main.replaceChildren(t("div", "db-empty", [el("p", { text: "Could not load the market." })])); return; }
  var TYPES = M.TYPES, ASSETS = M.ASSETS, BY = M.BY, price = M.price;

  /* ---------- State (per person, in this browser) ---------- */
  var S = { demo: false, busy: false, key: "rk:sim:v1:demo", st: null, px: {}, prev: {}, sel: "BTC", type: "all", side: "buy", range: "1D", rows: {}, user: null };
  /* With a backend, state comes from /api/invest (cash = the user's USD balance). Without one (static preview) it runs in demo mode
     on localStorage, sharing the demo USD balance with the dashboard. */
  var DKEY = "rk:demo:v1";
  function jget(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function jset(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function dash() {
    var d = jget(DKEY); if (d && d.balances) return d;
    d = { user: { id: "demo", name: "Demo User", email: "demo@bullvestglobals.test" }, balances: { usd: { symbol: "USD", amount: 12500 } }, watch: ["bitcoin", "ethereum", "solana"], tx: [], nextId: 1 };
    jset(DKEY, d); return d;
  }
  function demoLoad() { var s = jget(S.key) || {}; return { cash: dash().balances.usd.amount, realized: s.realized || 0, hold: s.hold || {}, hist: s.hist || [] }; }
  function demoSave() { jset(S.key, { realized: S.st.realized, hold: S.st.hold, hist: S.st.hist }); }
  function api(method, data) {
    return fetch("/api/invest", { method: method, credentials: "same-origin", headers: data ? { "Content-Type": "application/json" } : {}, body: data ? JSON.stringify(data) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || "Request failed (" + r.status + ")"); return j; }); });
  }

  function holdingsValue() { var v = 0; for (var k in S.st.hold) v += S.st.hold[k].qty * S.px[k]; return v; }
  function totalValue() { return S.st.cash + holdingsValue(); }
  function change24(a) { var p0 = price(a, Date.now() - DAY); return (S.px[a.sym] - p0) / p0 * 100; }
  function tick() { var now = Date.now(); ASSETS.forEach(function (a) { S.prev[a.sym] = S.px[a.sym]; S.px[a.sym] = price(a, now); }); }

  /* ---------- Charts ---------- */
  var RANGES = { "1H": [60, 6e4], "1D": [96, 9e5], "1W": [84, 72e5], "1M": [90, 288e5] };
  function series(a, range) {
    var c = RANGES[range], now = Date.now(), out = [];
    for (var i = 0; i < c[0] - 1; i++) out.push(price(a, now - (c[0] - 1 - i) * c[1]));
    out.push(S.px[a.sym]); return out;
  }
  function drawLine(data, w, h, filled) {
    var min = Math.min.apply(null, data), max = Math.max.apply(null, data), span = max - min || 1, up = data[data.length - 1] >= data[0], col = up ? "var(--rk-pos)" : "var(--rk-neg)", pad = filled ? 6 : 2;
    var pts = data.map(function (v, i) { return [(i / (data.length - 1)) * w, pad + (1 - (v - min) / span) * (h - pad * 2)]; });
    var line = pts.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join("");
    var kids = [];
    if (filled) kids.push(svg("path", { d: line + "L" + w + " " + h + "L0 " + h + "Z", fill: col, opacity: "0.12" }));
    kids.push(svg("path", { d: line, fill: "none", stroke: col, "stroke-width": filled ? 2 : 1.5, "stroke-linejoin": "round", "vector-effect": "non-scaling-stroke" }));
    return { nodes: kids, min: min, max: max };
  }

  /* ---------- UI: pieces we update in place ---------- */
  var ui = {};
  function statCard(label) { var v = el("strong", { text: "-" }), s = el("small"); return { node: t("div", "db-card db-stat", [el("span", { text: label }), v, s]), v: v, s: s }; }

  function buildMarket() {
    var seg = t("div", "db-seg"), list = t("div", "sm-list");
    seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Filter by market");
    [["all", "All"], ["stock", "Stocks"], ["crypto", "Crypto"], ["commodity", "Commodities"], ["etf", "ETFs"]].forEach(function (x) {
      var b = el("button", { type: "button", "aria-pressed": String(x[0] === S.type), text: x[1] });
      b.addEventListener("click", function () { S.type = x[0]; Array.prototype.forEach.call(seg.children, function (c) { c.setAttribute("aria-pressed", String(c === b)); }); drawList(list); });
      seg.appendChild(b);
    });
    drawList(list);
    return t("section", "db-card", [t("div", "sm-tools", [el("h2", { text: "Market", style: "font-size:1rem;font-weight:500" }), seg]), list]);
  }
  function drawList(list) {
    S.rows = {}; list.replaceChildren();
    ASSETS.filter(function (a) { return S.type === "all" || a.type === S.type; }).forEach(function (a) {
      var p = el("b"), c = el("small"), spark = svg("svg", { class: "sm-spark", viewBox: "0 0 84 30", preserveAspectRatio: "none", "aria-hidden": "true" }), own = el("span");
      var row = el("button", { class: "sm-row", type: "button", "aria-pressed": String(a.sym === S.sel) }, [
        t("div", "sm-who", [el("i", { class: "sm-ico", style: "background:" + a.color, text: a.sym.slice(0, 4) }), t("div", "", [el("b", { text: a.sym }), own])]),
        t("div", "sm-px", [p, c]), spark]);
      row.addEventListener("click", function () { S.sel = a.sym; Array.prototype.forEach.call(list.children, function (r) { r.setAttribute("aria-pressed", "false"); }); row.setAttribute("aria-pressed", "true"); drawTrade(); if (innerWidth < 1024) ui.trade.scrollIntoView({ behavior: "smooth", block: "start" }); });
      S.rows[a.sym] = { p: p, c: c, spark: spark, own: own, a: a }; list.appendChild(row);
    });
    updateList();
  }
  function updateList() {
    for (var k in S.rows) {
      var r = S.rows[k], a = r.a, ch = change24(a), h = S.st.hold[k];
      r.p.textContent = px$(S.px[k]); r.c.textContent = pct(ch); r.c.className = dirCls(ch);
      var was = S.prev[k]; r.p.className = was && S.px[k] > was ? "flash-up" : was && S.px[k] < was ? "flash-down" : "";
      r.own.textContent = h ? "Own " + qty(h.qty) : a.name;
      var d = []; for (var i = 24; i >= 0; i--) d.push(i === 0 ? S.px[k] : price(a, Date.now() - i * 36e5));
      r.spark.replaceChildren.apply(r.spark, drawLine(d, 84, 30, false).nodes);
    }
  }

  /* ---------- Trade panel ---------- */
  function buildTrade() {
    var card = t("section", "db-card sm-trade"); ui.trade = card; drawTrade(); return card;
  }
  function drawTrade() {
    var a = BY[S.sel], head = t("div", "sm-head"), big = el("div", { class: "sm-big" }), chartBox = el("div"), own = t("div", "sm-own"), est = t("div", "sm-est"), err = t("p", "sm-note");
    var rangeSeg = t("div", "db-seg"); rangeSeg.setAttribute("role", "group"); rangeSeg.setAttribute("aria-label", "Chart range");
    Object.keys(RANGES).forEach(function (r) { var b = el("button", { type: "button", "aria-pressed": String(r === S.range), text: r }); b.addEventListener("click", function () { S.range = r; Array.prototype.forEach.call(rangeSeg.children, function (c) { c.setAttribute("aria-pressed", String(c === b)); }); paint(); }); rangeSeg.appendChild(b); });
    var sideSeg = t("div", "db-seg"); sideSeg.setAttribute("role", "group"); sideSeg.setAttribute("aria-label", "Buy or sell");
    ["buy", "sell"].forEach(function (s) { var b = el("button", { type: "button", "aria-pressed": String(s === S.side), text: s === "buy" ? "Buy" : "Sell" }); b.addEventListener("click", function () { S.side = s; input.value = ""; Array.prototype.forEach.call(sideSeg.children, function (c) { c.setAttribute("aria-pressed", String(c === b)); }); paint(); }); sideSeg.appendChild(b); });
    var input = el("input", { class: "db-input", type: "text", inputmode: "decimal", autocomplete: "off", id: "sm-amt", placeholder: "0" }), label = el("label", { for: "sm-amt" });
    input.addEventListener("input", paint);
    var quick = t("div", "sm-quick", [25, 50, 100].map(function (p) { return btn(p === 100 ? "Max" : p + "%", "db-btn-sm", function () {
      var h = S.st.hold[a.sym]; var v = S.side === "buy" ? S.st.cash * p / 100 : (h ? h.qty * p / 100 : 0);
      input.value = S.side === "buy" ? (Math.floor(v * 100) / 100).toString() : (p === 100 && h ? String(h.qty) : (Math.floor(v * 1e8) / 1e8).toString()); paint(); }); }));
    var go = btn("", "db-btn-primary", function () { trade(a, parseFloat(input.value), err, input); });
    function paint() {
      var p = S.px[a.sym], ch = change24(a), h = S.st.hold[a.sym], v = parseFloat(input.value);
      head.replaceChildren(t("div", "", [el("h3", { text: a.name }), el("span", { text: a.sym + " · " + TYPES[a.type].label })]), big);
      big.replaceChildren(px$(p), el("small", { class: dirCls(ch), text: pct(ch) + " today" }));
      var d = series(a, S.range), g = drawLine(d, 600, 200, true), s = svg("svg", { class: "sm-chart", viewBox: "0 0 600 200", preserveAspectRatio: "none", role: "img", "aria-label": a.name + " price chart" }, g.nodes);
      chartBox.replaceChildren(s, t("div", "sm-est", [el("span", { text: "Low " + px$(g.min) }), el("span", { text: "High " + px$(g.max) })]));
      own.replaceChildren(h ? doc.createTextNode("You own ") : doc.createTextNode("You don't own any " + a.sym + " yet. Balance: "), h ? el("b", { text: qty(h.qty) + " " + a.sym }) : el("b", { text: usd(S.st.cash) }),
        h ? doc.createTextNode(" worth ") : doc.createTextNode(""), h ? el("b", { text: usd(h.qty * p) }) : doc.createTextNode(""),
        h ? el("span", { class: dirCls(Math.abs(h.qty * p - h.cost) < 0.005 ? 0 : h.qty * p - h.cost), text: " (" + (h.qty * p - h.cost >= -0.005 ? "+" : "") + usd(Math.abs(h.qty * p - h.cost) < 0.005 ? 0 : h.qty * p - h.cost) + ")" }) : doc.createTextNode(""));
      label.textContent = S.side === "buy" ? "Amount to spend (USD)" : "Amount to sell (" + a.sym + ")";
      go.textContent = (S.side === "buy" ? "Buy " : "Sell ") + a.sym;
      est.replaceChildren(el("span", { text: S.side === "buy" ? "You get about" : "You receive about" }), el("span", { text: v > 0 ? (S.side === "buy" ? qty(v / p) + " " + a.sym : usd(v * p)) : "-" }));
    }
    ui.paintTrade = paint;
    card_children([head, rangeSeg, chartBox, own, t("div", "sm-form", [sideSeg, t("div", "db-field", [label, input]), quick, est, go, err, el("p", { class: "sm-note", text: "Prices are simulated. Trades use your account balance." })])]);
    paint();
  }
  function card_children(kids) { ui.trade.replaceChildren.apply(ui.trade, kids); }

  function trade(a, v, err, input) {
    err.textContent = ""; err.className = "sm-note";
    function bad(m) { err.textContent = m; err.className = "sm-note sm-down"; }
    if (!(v > 0)) return bad("Enter an amount first.");
    if (S.busy) return;
    if (!S.demo) {
      S.busy = true;
      api("POST", { side: S.side, symbol: a.sym, amount: v }).then(function (r) {
        S.st = r.state; var tr = r.trade;
        toast(tr.side === "buy" ? "Bought " + qty(tr.qty) + " " + a.sym : "Sold " + qty(tr.qty) + " " + a.sym + " for " + usd(tr.total));
        input.value = ""; refreshAll(true);
      }).catch(function (e) { bad(e.message); }).then(function () { S.busy = false; });
      return;
    }
    var p = S.px[a.sym], st = S.st, d = dash(), got, q, now = Date.now();
    if (S.side === "buy") {
      if (v < 1) return bad("The smallest buy is $1.");
      if (v > st.cash + 1e-9) return bad("Not enough balance. You have " + usd(st.cash) + ". Deposit funds first.");
      q = v / p; got = v; var h = st.hold[a.sym] || (st.hold[a.sym] = { qty: 0, cost: 0 });
      h.qty += q; h.cost += v; d.balances.usd.amount -= v; toast("Bought " + qty(q) + " " + a.sym);
    } else {
      var own = st.hold[a.sym];
      if (!own) return bad("You don't own any " + a.sym + ".");
      if (v > own.qty + 1e-9) return bad("You only own " + qty(own.qty) + " " + a.sym + ".");
      q = Math.min(v, own.qty); got = q * p; var costOut = own.cost * (q / own.qty);
      st.realized += got - costOut; own.cost -= costOut; own.qty -= q; if (own.qty < 1e-9) delete st.hold[a.sym];
      d.balances.usd.amount += got; toast("Sold " + qty(q) + " " + a.sym + " for " + usd(got));
    }
    st.hist.unshift({ t: now, side: S.side, sym: a.sym, qty: q, px: p, total: got }); st.hist = st.hist.slice(0, 100);
    d.tx.unshift({ id: d.nextId++, type: S.side === "buy" ? "invest_buy" : "invest_sell", asset_id: "sim-" + a.sym.toLowerCase(), symbol: a.sym, amount: q, price_usd: p, total_usd: +got.toFixed(2), status: "completed", method: null, reference: "Simulated " + a.name, created_at: new Date(now).toISOString() });
    jset(DKEY, d); st.cash = d.balances.usd.amount; demoSave(); input.value = ""; refreshAll(true);
  }

  /* ---------- Holdings + history ---------- */
  function buildPortfolio() {
    var holdBox = t("div"), histBox = t("div");
    ui.holdBox = holdBox; ui.histBox = histBox; drawHoldings(); drawHistory();
    return [t("section", "db-card", [t("div", "db-card-head", [el("h2", { text: "Your holdings" })]), holdBox]), t("section", "db-card", [t("div", "db-card-head", [el("h2", { text: "Recent trades" })]), histBox])];
  }
  function tbl(heads, rows) {
    var thead = el("thead", {}, [el("tr", {}, heads.map(function (h) { var r = h.charAt(0) === ">"; return el("th", { scope: "col", class: r ? "r" : false, text: h.replace(/^>/, "") }); }))]);
    return t("div", "db-tablewrap", [el("table", { class: "db-table" }, [thead, el("tbody", {}, rows)])]);
  }
  var hrefs = {};
  function drawHoldings() {
    hrefs = {}; var keys = Object.keys(S.st.hold);
    if (!keys.length) { ui.holdBox.replaceChildren(t("div", "db-empty", [el("p", { text: "You haven't bought anything yet. Pick an asset and make your first trade." })])); return; }
    ui.holdBox.replaceChildren(tbl(["Asset", ">Units", ">Avg cost", ">Price", ">Value", ">Profit / loss"], keys.map(function (k) {
      var tr = el("tr", { class: "sm-ro" }), c = [el("td", { text: k }), el("td", { class: "r" }), el("td", { class: "r" }), el("td", { class: "r" }), el("td", { class: "r" }), el("td", { class: "r" })];
      c.forEach(function (x) { tr.appendChild(x); }); tr.addEventListener("click", function () { S.sel = k; S.side = "sell"; drawList(ui.list); drawTrade(); ui.trade.scrollIntoView({ behavior: "smooth", block: "start" }); });
      hrefs[k] = c; return tr;
    })));
    updateHoldings();
  }
  function updateHoldings() {
    for (var k in hrefs) {
      var h = S.st.hold[k], c = hrefs[k]; if (!h) continue; var p = S.px[k], v = h.qty * p, pl = v - h.cost; if (Math.abs(pl) < 0.005) pl = 0;
      c[1].textContent = qty(h.qty); c[2].textContent = px$(h.cost / h.qty); c[3].textContent = px$(p); c[4].textContent = usd(v);
      c[5].textContent = (pl >= 0 ? "+" : "") + usd(pl) + " (" + pct(h.cost ? pl / h.cost * 100 : 0) + ")"; c[5].className = "r " + dirCls(pl);
    }
  }
  function drawHistory() {
    var h = S.st.hist.slice(0, 15);
    ui.histBox.replaceChildren(h.length ? tbl(["When", "Side", "Asset", ">Units", ">Price", ">Total"], h.map(function (x) {
      return el("tr", {}, [el("td", { text: when(x.t) }), el("td", {}, [el("span", { class: "db-pill " + x.side, text: x.side })]), el("td", { text: x.sym }), el("td", { class: "r", text: qty(x.qty) }), el("td", { class: "r", text: px$(x.px) }), el("td", { class: "r", text: usd(x.total) })]);
    })) : t("div", "db-empty", [el("p", { text: "No trades yet." })]));
  }

  /* ---------- Page ---------- */
  function updateStats() {
    var st = S.st, hv = holdingsValue(), cost = 0, n = Object.keys(st.hold).length;
    for (var k in st.hold) cost += st.hold[k].cost;
    var pl = st.realized + (hv - cost); if (Math.abs(pl) < 0.005) pl = 0;
    ui.cash.v.textContent = usd(st.cash); ui.cash.s.textContent = "Your account balance";
    ui.inv.v.textContent = usd(hv); ui.inv.s.textContent = n + " position" + (n === 1 ? "" : "s");
    ui.tot.v.textContent = usd(st.cash + hv); ui.tot.s.textContent = "Balance + investments";
    ui.pl.v.textContent = (pl >= 0 ? "+" : "") + usd(pl); ui.pl.v.className = dirCls(pl); ui.pl.s.textContent = "Realized " + usd(st.realized); ui.pl.s.className = "";
  }
  function refreshAll(structure) {
    updateStats(); updateList(); updateHoldings();
    if (structure) { drawHoldings(); drawHistory(); drawTrade(); }
    else if (ui.paintTrade) ui.paintTrade();
  }
  function build() {
    ui.cash = statCard("Balance"); ui.inv = statCard("Invested"); ui.tot = statCard("Total value"); ui.pl = statCard("Profit / loss");
    var market = buildMarket(); ui.list = market.querySelector(".sm-list");
    var port = buildPortfolio();
    main.replaceChildren(
      t("div", "sm-hero", [t("div", "", [el("h2", { text: "Investment" })])]),
      t("div", "sm-stats", [ui.cash.node, ui.inv.node, ui.tot.node, ui.pl.node]),
      t("div", "sm-main", [market, buildTrade()]), port[0], port[1]);
    updateStats();
  }

  function fillUser() {
    var u = S.user || {}, n = String(u.name || "?"), a = doc.getElementById("db-avatar"), nm = doc.getElementById("db-uname"), em = doc.getElementById("db-uemail");
    if (a) a.textContent = n.charAt(0).toUpperCase(); if (nm) nm.textContent = n; if (em) em.textContent = u.email || "";
    if (u.role === "admin") { var nav = doc.querySelector(".db-nav"); if (nav && !nav.querySelector('a[href="admin.html"]')) nav.appendChild(el("a", { href: "admin.html", text: "Admin" })); }
  }
  function boot() {
    var demo = false;
    fetch("/api/me", { credentials: "same-origin" }).then(function (r) {
      if (r.status === 401) { location.href = "login.html?next=invest.html"; return null; }
      if (r.status === 404 || !/json/.test(r.headers.get("content-type") || "")) return { demo: true };
      return r.json();
    }).catch(function () { return { demo: true }; }).then(function (j) {
      if (!j) return;
      demo = !!j.demo; S.user = demo ? { id: "demo", name: "Demo User", email: "demo@bullvestglobals.test" } : j.user;
      var b = doc.getElementById("db-badge"); if (b) b.hidden = !demo;
      S.demo = demo; S.key = "rk:sim:v1:" + (S.user.id || "demo");
      return (demo ? Promise.resolve(demoLoad()) : api("GET").then(function (r) { return r.state; })).then(function (st) {
        S.st = st; tick(); fillUser(); build();
        setInterval(function () { tick(); refreshAll(false); }, TICK);
      });
    }).catch(function (e) { main.replaceChildren(t("div", "db-empty", [el("p", { text: "Could not load Invest: " + (e && e.message || "unknown error") })])); });
    Array.prototype.forEach.call(doc.querySelectorAll("[data-signout]"), function (b) { b.addEventListener("click", function () { (demo ? Promise.resolve() : fetch("/api/auth/logout", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(function () {})).then(function () { location.href = demo ? "index.html" : "login.html"; }); }); });
  }
  boot();
})();
