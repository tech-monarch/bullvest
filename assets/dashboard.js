/* Bullvest Globals dashboard. Vanilla JS on top of site.js (RK.api, RK.fmt, RK.el).
   Talks to the /api serverless functions. If no backend is reachable (static preview,
   file://, or a host without /api) it switches to a clearly-labelled demo mode that
   keeps everything in localStorage, so the UI can be explored with zero setup. */
(function () {
  "use strict";
  var RK = window.RK, doc = document;
  if (!RK) return;
  var el = RK.el;
  var page = doc.body.getAttribute("data-page");
  var main = doc.getElementById("db-main");
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var S = { demo: false, user: null, testDeposits: false, features: {}, wallets: [], coins: [], byId: {}, data: null };
  var COLORS = ["#3f6bf2", "#2fd08b", "#f5a524", "#a06bf5", "#14b8a6", "#ef6b6b", "#8a94a8"];

  /* ---------- tiny helpers ---------- */
  var usdFmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  var usd = function (n) { return usdFmt.format(isFinite(n) ? n : 0); };
  var num = function (v) { var n = parseFloat(v); return isFinite(n) ? n : 0; };
  var t = function (tag, cls, kids) { return el(tag, cls ? { class: cls } : {}, kids); };
  var NS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs, kids) {
    var e = doc.createElementNS(NS, tag);
    for (var k in attrs || {}) e.setAttribute(k, attrs[k]);
    (kids || []).forEach(function (c) { e.appendChild(c); });
    return e;
  }
  function toast(msg) {
    var n = t("div", "db-toast", [msg]); n.setAttribute("role", "status");
    doc.body.appendChild(n); setTimeout(function () { n.remove(); }, 3200);
  }
  function pctNode(p) { return el("span", { class: "rk-num " + RK.dirClass(p || 0), text: RK.fmt.pct(p || 0) }); }
  function when(iso) {
    var d = new Date(iso);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) + ", " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  }

  /* ---------- Demo backend (localStorage) ---------- */
  var DKEY = "rk:demo:v1";
  function dseed() {
    var now = Date.now(), day = 864e5;
    function row(i, type, id, sym, amt, price, ago) {
      return { id: i, type: type, asset_id: id, symbol: sym, amount: amt, price_usd: price, total_usd: +(amt * price).toFixed(2), status: "completed", created_at: new Date(now - ago * day).toISOString() };
    }
    var d = {
      user: { id: "demo", name: "Demo User", email: "demo@bullvestglobals.test" },
      balances: { usd: { symbol: "USD", amount: 12500 }, bitcoin: { symbol: "BTC", amount: 0.15 }, ethereum: { symbol: "ETH", amount: 2.4 }, solana: { symbol: "SOL", amount: 20 }, ripple: { symbol: "XRP", amount: 1500 } },
      watch: ["bitcoin", "ethereum", "solana", "dogecoin", "cardano"],
      tx: [row(6, "buy", "ripple", "XRP", 1500, 0.62, 3), row(5, "buy", "solana", "SOL", 20, 142, 9), row(4, "buy", "ethereum", "ETH", 2.4, 2900, 16), row(3, "buy", "bitcoin", "BTC", 0.15, 61000, 24), row(2, "deposit", "usd", "USD", 30000, 1, 30)],
      nextId: 7
    };
    dsave(d); return d;
  }
  /* Deposit addresses the admin manages. In demo mode they live in localStorage and are shared with admin.html. All fake on purpose. */
  var WKEY = "rk:demo:wallets";
  function dwallets() {
    try { var w = JSON.parse(localStorage.getItem(WKEY)); if (Array.isArray(w)) return w; } catch (e) {}
    var iso = new Date().toISOString();
    var seed = [["bitcoin", "BTC", "Bitcoin", "DEMO-BTC-7f3a9c21d4e8b05a6c1f", ""], ["ethereum", "ETH", "Ethereum (ERC-20)", "DEMO-ETH-2b81e04c9a7d35f6e0b2", ""], ["solana", "SOL", "Solana", "DEMO-SOL-c40d1f98a3e27b6504ad", ""], ["ripple", "XRP", "XRP Ledger", "DEMO-XRP-91e5a7c3d20b48f6a1c9", "104529"], ["tether", "USDT", "Ethereum (ERC-20)", "DEMO-USDT-5d2c8e41b9f07a3c6e18", ""]]
      .map(function (x, i) { return { id: i + 1, asset_id: x[0], symbol: x[1], network: x[2], address: x[3], memo: x[4], label: "Demo wallet", active: true, created_at: iso, updated_at: iso }; });
    try { localStorage.setItem(WKEY, JSON.stringify(seed)); } catch (e) {}
    return seed;
  }
  function dload() { try { var d = JSON.parse(localStorage.getItem(DKEY)); if (d && d.balances) return d; } catch (e) {} return dseed(); }
  function dsave(d) { try { localStorage.setItem(DKEY, JSON.stringify(d)); } catch (e) {} }
  function dtrade(p) {
    var d = dload(), usdB = d.balances.usd || (d.balances.usd = { symbol: "USD", amount: 0 }), price = 1, total, units, method = null, ref = null;
    var cash = p.type === "deposit" || p.type === "withdraw", dep = p.type === "deposit", crypto = cash && p.method === "crypto";
    if (!cash || crypto) {
      var c = S.byId[p.assetId]; price = c ? c.current_price : 0;
      if (!price) throw new Error("Price unavailable right now. Try again.");
    }
    if (cash) {
      var word = dep ? "Deposits" : "Withdrawals";
      method = (dep ? ["card", "crypto"] : ["bank", "wire", "crypto"]).indexOf(p.method) > -1 ? p.method : null;
      if (!method) throw new Error("Choose a payment method.");
      if (!crypto) {
        if (p.value < 10) throw new Error(word + " must be at least $10.");
        var lab = String(p.label || "").replace(/[^A-Za-z0-9 .&'-]/g, "").trim().slice(0, 40), l4 = String(p.last4 || "");
        if (lab.length < 2 || !/^[A-Za-z0-9]{4}$/.test(l4)) throw new Error("Add your payment details.");
        ref = lab + " \u2022\u2022\u2022\u2022 " + l4;
        units = total = p.value; p.assetId = "usd"; p.symbol = "USD";
        if (dep) usdB.amount += p.value;
        else { if (usdB.amount < p.value - 1e-9) throw new Error("Not enough USD balance."); usdB.amount = Math.max(0, usdB.amount - p.value); }
      } else {
        units = p.value; total = units * price;
        if (total < 10) throw new Error(word + " must be worth at least $10.");
        var ch = d.balances[p.assetId] || (d.balances[p.assetId] = { symbol: p.symbol, amount: 0 });
        if (dep) usdB.amount += +total.toFixed(2); // converted to USD on arrival
        else {
          if (!/^[A-Za-z0-9:_.-]{14,120}$/.test(String(p.address || ""))) throw new Error("That wallet address does not look valid for this network.");
          if (ch.amount < units - 1e-12) throw new Error("You only hold " + RK.fmt.qty(ch.amount) + " " + p.symbol + ".");
          ch.amount = Math.max(0, ch.amount - units); ref = String(p.address);
        }
      }
    } else {
      units = p.type === "buy" ? p.value / price : p.value; total = units * price;
      var h = d.balances[p.assetId] || (d.balances[p.assetId] = { symbol: p.symbol, amount: 0 });
      if (p.type === "buy") { if (usdB.amount < total) throw new Error("Not enough USD balance."); usdB.amount -= total; h.amount += units; }
      else { if (h.amount < units - 1e-12) throw new Error("You only hold " + RK.fmt.qty(h.amount) + " " + p.symbol + "."); h.amount = Math.max(0, h.amount - units); usdB.amount += total; }
    }
    var row = { id: d.nextId++, type: p.type, asset_id: p.assetId, symbol: p.symbol, amount: units, price_usd: price, total_usd: +total.toFixed(2), status: "completed", method: method, reference: ref, created_at: new Date().toISOString() };
    d.tx.unshift(row);
    dsave(d); return { ok: true, transaction: row };
  }

  /* ---------- API client ---------- */
  var NOBACKEND = { nobackend: true };
  function raw(method, url, data) {
    return fetch(url, { method: method, credentials: "same-origin", headers: data ? { "Content-Type": "application/json" } : {}, body: data ? JSON.stringify(data) : undefined })
      .catch(function () { throw NOBACKEND; })
      .then(function (r) {
        var json = /json/.test(r.headers.get("content-type") || "");
        if (r.status === 404 || (!json && r.ok)) throw NOBACKEND;
        return (json ? r.json() : Promise.resolve({})).then(function (j) {
          if (r.status === 401 && !S.demo) { location.href = "login.html?next=" + encodeURIComponent(location.pathname.split("/").pop()); throw new Error("Not signed in"); }
          if (!r.ok) throw new Error(j.error || "Request failed (" + r.status + ")");
          return j;
        });
      });
  }
  function req(method, url, data, demoFn) {
    if (S.demo) return new Promise(function (ok, no) { try { ok(demoFn()); } catch (e) { no(e); } });
    return raw(method, url, data).catch(function (e) {
      if (e !== NOBACKEND) throw e;
      S.demo = true;
      return new Promise(function (ok, no) { try { ok(demoFn()); } catch (er) { no(er); } });
    });
  }
  var Api = {
    me: function () { return req("GET", "/api/me", null, function () { var u = dload().user; return { user: { id: u.id, name: u.name, email: u.email, role: "admin" }, testDeposits: true, features: {} }; }); },
    wallets: function () { return req("GET", "/api/wallets", null, function () { return { wallets: dwallets().filter(function (w) { return w.active; }) }; }); },
    saveName: function (name) { return req("PATCH", "/api/me", { name: name }, function () { var d = dload(); d.user.name = name; dsave(d); return { user: d.user }; }); },
    savePassword: function (cur, nw) { return req("PATCH", "/api/me", { currentPassword: cur, newPassword: nw }, function () { return {}; }); },
    portfolio: function () { return req("GET", "/api/portfolio", null, function () { var b = dload().balances; return { balances: Object.keys(b).filter(function (k) { return b[k].amount > 0; }).map(function (k) { return { id: k, symbol: b[k].symbol, amount: b[k].amount }; }) }; }); },
    transactions: function () { return req("GET", "/api/transactions", null, function () { return { transactions: dload().tx }; }); },
    trade: function (p) { return req("POST", "/api/transactions", p, function () { return dtrade(JSON.parse(JSON.stringify(p))); }); },
    watchlist: function () { return req("GET", "/api/watchlist", null, function () { return { ids: dload().watch }; }); },
    watch: function (id, on) { return req(on ? "POST" : "DELETE", "/api/watchlist", { assetId: id }, function () { var d = dload(); d.watch = d.watch.filter(function (x) { return x !== id; }); if (on) d.watch.push(id); dsave(d); return {}; }); },
    logout: function () { return S.demo ? Promise.resolve() : raw("POST", "/api/auth/logout", {}).catch(function () {}); }
  };

  /* ---------- Charts (inline SVG) ---------- */
  function sparkline(vals, w, h) {
    if (!vals || vals.length < 2) return t("span");
    var min = Math.min.apply(0, vals), max = Math.max.apply(0, vals), n = vals.length, up = vals[n - 1] >= vals[0];
    var d = vals.map(function (v, i) { return (i ? "L" : "M") + (i * w / (n - 1)).toFixed(1) + " " + (h - 2 - (v - min) / ((max - min) || 1) * (h - 4)).toFixed(1); }).join("");
    return svg("svg", { width: w, height: h, viewBox: "0 0 " + w + " " + h, "aria-hidden": "true" }, [svg("path", { d: d, fill: "none", stroke: up ? "var(--rk-pos)" : "var(--rk-neg)", "stroke-width": "1.6", "stroke-linejoin": "round" })]);
  }
  function lineChart(vals, labelFn) {
    var W = 720, H = 240, n = vals.length, host = t("div", "db-chart");
    if (n < 2) { host.appendChild(t("p", "db-empty", ["Not enough data yet."])); return host; }
    var min = Math.min.apply(0, vals), max = Math.max.apply(0, vals), span = (max - min) || 1, pad = 10;
    var X = function (i) { return i * W / (n - 1); }, Y = function (v) { return H - pad - (v - min) / span * (H - pad * 2); };
    var line = vals.map(function (v, i) { return (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1); }).join("");
    var gid = "g" + Math.floor(Math.random() * 1e6), up = vals[n - 1] >= vals[0], col = up ? "var(--rk-pos)" : "var(--rk-neg)";
    var stops = [svg("stop", { offset: "0", "stop-color": col, "stop-opacity": "0.28" }), svg("stop", { offset: "1", "stop-color": col, "stop-opacity": "0" })];
    var cursor = svg("line", { y1: 0, y2: H, stroke: "var(--rk-muted)", "stroke-dasharray": "3 3", "vector-effect": "non-scaling-stroke", opacity: 0 });
    var s = svg("svg", { viewBox: "0 0 " + W + " " + H, preserveAspectRatio: "none", role: "img", "aria-label": "Portfolio value, last 7 days" }, [
      svg("defs", {}, [svg("linearGradient", { id: gid, x1: 0, x2: 0, y1: 0, y2: 1 }, stops)]),
      svg("path", { d: line + "L" + W + " " + H + "L0 " + H + "Z", fill: "url(#" + gid + ")" }),
      svg("path", { d: line, fill: "none", stroke: col, "stroke-width": "2", "vector-effect": "non-scaling-stroke", "stroke-linejoin": "round" }),
      cursor
    ]);
    var tip = t("div", "db-tip"); tip.hidden = true;
    host.appendChild(s); host.appendChild(tip);
    function move(e) {
      var r = s.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round((e.clientX - r.left) / r.width * (n - 1))));
      cursor.setAttribute("x1", X(i)); cursor.setAttribute("x2", X(i)); cursor.setAttribute("opacity", 1);
      tip.hidden = false; tip.style.left = Math.max(60, Math.min(r.width - 60, i / (n - 1) * r.width)) + "px";
      tip.replaceChildren(el("b", { text: usd(vals[i]) }), el("span", { text: labelFn(i, n) }));
    }
    s.addEventListener("pointermove", move);
    s.addEventListener("pointerleave", function () { tip.hidden = true; cursor.setAttribute("opacity", 0); });
    return host;
  }
  function donut(items, total) {
    var C = 2 * Math.PI * 15.9155, acc = 0, rings = [svg("circle", { cx: 21, cy: 21, r: 15.9155, fill: "none", stroke: "var(--rk-line)", "stroke-width": 4 })];
    items.forEach(function (it, i) {
      var p = it.value / total * 100;
      rings.push(svg("circle", { cx: 21, cy: 21, r: 15.9155, fill: "none", stroke: COLORS[i % COLORS.length], "stroke-width": 4, "stroke-dasharray": Math.max(p - 0.6, 0.1).toFixed(2) + " " + (100 - Math.max(p - 0.6, 0.1)).toFixed(2), "stroke-dashoffset": (-acc).toFixed(2) }));
      acc += p;
    });
    var legend = t("ul", "db-legend", items.map(function (it, i) {
      return t("li", "", [el("i", { style: "background:" + COLORS[i % COLORS.length] }), it.label, el("span", { text: (it.value / total * 100).toFixed(1) + "%" })]);
    }));
    return t("div", "db-donut", [svg("svg", { viewBox: "0 0 42 42", role: "img", "aria-label": "Allocation" }, rings), legend]);
  }

  /* ---------- Data -> view model ---------- */
  function model(d) {
    var usdBal = 0, holdings = [];
    d.balances.forEach(function (b) {
      var amt = num(b.amount);
      if (b.id === "usd") { usdBal = amt; return; }
      var c = S.byId[b.id], price = c ? c.current_price : 0, ch = c && typeof c.price_change_percentage_24h === "number" ? c.price_change_percentage_24h : 0;
      holdings.push({ id: b.id, symbol: b.symbol, name: c ? c.name : b.symbol, image: c ? RK.safeImg(c.image) : "", amount: amt, price: price, value: amt * price, change: ch, spark: c && c.sparkline_in_7d ? c.sparkline_in_7d.price : null });
    });
    var held = holdings.reduce(function (s, h) { return s + h.value; }, 0), total = held + usdBal;
    var delta = holdings.reduce(function (s, h) { return s + (h.value - h.value / (1 + h.change / 100)); }, 0);
    var series = null;
    var withSpark = holdings.filter(function (h) { return h.spark && h.spark.length > 1; });
    if (withSpark.length) {
      var n = Math.min.apply(0, withSpark.map(function (h) { return h.spark.length; }));
      series = [];
      for (var i = 0; i < n; i++) series.push(usdBal + withSpark.reduce(function (s, h) { return s + h.amount * h.spark[h.spark.length - n + i]; }, 0));
    }
    return { cash: usdBal, holdings: holdings, held: held, total: total, delta: delta, pct: total - delta > 0 ? delta / (total - delta) * 100 : 0, series: series };
  }

  /* ---------- Reusable blocks ---------- */
  var aosOn = false;
  function card(title, right, kids, cls) {
    var c = t("section", "db-card " + (cls || ""), [t("div", "db-card-head", [el("h2", { text: title }), right || null])].concat(kids));
    if (aosOn) c.setAttribute("data-aos", "rk-up");
    return c;
  }
  function stat(label, valueNode, sub) {
    var c = t("div", "db-card db-stat", [el("span", { text: label }), el("strong", {}, [valueNode]), sub || null]);
    if (aosOn) c.setAttribute("data-aos", "rk-up");
    return c;
  }
  function coinCell(h) {
    return t("div", "db-coin", [h.image ? el("img", { src: h.image, alt: "", width: 28, height: 28, loading: "lazy" }) : el("i"), t("div", "", [el("b", { text: h.name }), el("span", { text: String(h.symbol).toUpperCase() })])]);
  }
  function table(heads, rows) {
    var thead = el("thead", {}, [el("tr", {}, heads.map(function (h) {
      var r = h.charAt(0) === ">"; return el("th", { scope: "col", class: r ? "r" : false }, [typeof h === "string" ? h.replace(/^>/, "") : h]);
    }))]);
    var tbody = el("tbody", {}, rows);
    return t("div", "db-tablewrap", [el("table", { class: "db-table" }, [thead, tbody])]);
  }
  function td(kids, right) { return el("td", { class: right ? "r" : false }, [].concat(kids)); }
  function btn(label, cls, fn) { var b = el("button", { class: "db-btn " + cls, type: "button", text: label }); b.addEventListener("click", fn); return b; }
  function countUp(node, to) {
    if (reduce) { node.textContent = usd(to); return; }
    var t0 = performance.now(), dur = 800;
    (function step(now) {
      var p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      node.textContent = usd(to * e);
      if (p < 1) requestAnimationFrame(step);
    })(t0);
  }
  function holdingsTable(hs, limit, withActions) {
    var rows = hs.slice(0, limit || hs.length).map(function (h) {
      var cells = [td(coinCell(h)), td(RK.fmt.qty(h.amount) + " " + h.symbol, true), td(h.price ? usd(h.price) : "-", true), td(usd(h.value), true), td(pctNode(h.change), true), td(sparkline(h.spark, 90, 28), true)];
      if (withActions) cells.push(td(t("div", "db-actions", [el("a", { class: "db-btn db-btn-sm", href: "buy.html?asset=" + h.id, text: "Buy" }), el("a", { class: "db-btn db-btn-sm", href: "sell.html?asset=" + h.id, text: "Sell" })]), true));
      return el("tr", {}, cells);
    });
    return table(["Asset", ">Amount", ">Price", ">Value", ">24h", ">7 days"].concat(withActions ? [">"] : []), rows);
  }
  function txTable(txs) {
    return table(["Type", "Asset", ">Amount", ">Price", ">Total", "Date", "Status"], txs.map(function (x) {
      var cashTx = x.type === "deposit" || x.type === "withdraw", fiat = (cashTx || x.type === "purchase") && x.asset_id === "usd";
      var mm = cashTx && x.method ? (x.type === "withdraw" ? WMETHODS : METHODS)[x.method] || WMETHODS[x.method] : null;
      var label = x.type === "purchase" && x.reference ? x.reference : (fiat ? "USD" : String(x.symbol).toUpperCase()) + (mm ? " · " + mm.name.split(" (")[0] : "");
      return el("tr", {}, [td(el("span", { class: "db-pill " + x.type, text: x.type.replace("_", " ") })), td(label), td(fiat ? "-" : RK.fmt.qty(num(x.amount)), true), td(fiat ? "-" : usd(num(x.price_usd)), true), td(usd(num(x.total_usd)), true), td(when(x.created_at)), td(el("span", { class: "db-pill st-" + x.status, text: x.status, title: x.review_note || false }))]);
    }));
  }
  function empty(msg, actions) { return t("div", "db-empty", [el("p", { text: msg }), actions ? t("div", "", actions) : null]); }

  /* ---------- Pages ---------- */
  var pages = {};

  pages.overview = function (d, m) {
    var big = el("span", { text: usd(0) }), recent = d.txs.slice(0, 5);
    main.appendChild(t("div", "db-toolbar", [t("div", "", [el("h2", { text: "Welcome back, " + String(S.user.name).split(" ")[0] }), el("p", { class: "db-msg", text: "Here is how your portfolio is doing." })])]));
    var waiting = d.txs.filter(function (x) { return x.status === "pending"; }).length;
    if (waiting) main.appendChild(t("div", "db-note", [waiting + (waiting === 1 ? " request is" : " requests are") + " waiting for approval. You can follow " + (waiting === 1 ? "it" : "them") + " on the Transactions page."]));
    main.firstChild.querySelector("h2").style.cssText = "font-size:1.5rem;font-weight:500;letter-spacing:-.02em";
    main.firstChild.querySelector("p").style.color = "var(--rk-muted)";
    main.appendChild(t("div", "db-grid-stats", [
      stat("Total balance", big, null),
      stat("24h change", el("span", { class: "rk-num " + RK.dirClass(m.delta), text: (m.delta >= 0 ? "+" : "-") + usd(Math.abs(m.delta)) }), el("small", { class: RK.dirClass(m.delta), text: RK.fmt.pct(m.pct) })),
      stat("Assets held", el("span", { text: String(m.holdings.length) }), el("small", { text: usd(m.held) + " invested" })),
      stat("Cash (USD)", el("span", { text: usd(m.cash) }), canFund() ? el("div", { style: "display:flex;flex-wrap:wrap;gap:6px" }, [el("a", { class: "db-btn db-btn-sm", href: "deposit.html", text: "Add funds" }), el("a", { class: "db-btn db-btn-sm", href: "withdraw.html", text: "Withdraw" })]) : el("small", { text: "Available to trade" }))
    ]));
    countUp(big, m.total);
    var chartBody = m.series ? lineChart(m.series, function (i, n) { return new Date(Date.now() - (n - 1 - i) * 7 * 864e5 / (n - 1)).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric" }); }) : empty("Buy your first asset to see your portfolio chart.");
    var alloc = m.holdings.slice().sort(function (a, b) { return b.value - a.value; }).map(function (h) { return { label: h.symbol, value: h.value }; });
    if (m.cash > 0) alloc.push({ label: "USD", value: m.cash });
    alloc = alloc.filter(function (a) { return a.value > 0; });
    main.appendChild(t("div", "db-grid-2", [
      card("Portfolio value (7 days)", null, [chartBody]),
      card("Allocation", null, [alloc.length ? donut(alloc, m.total) : empty("Nothing to show yet.")])
    ]));
    main.appendChild(card("Your assets", el("a", { class: "db-link", href: "dashboard-assets.html", text: "View all" }), [m.holdings.length ? holdingsTable(m.holdings.slice().sort(function (a, b) { return b.value - a.value; }), 5, true) : empty("You do not hold any assets yet.", [el("a", { class: "db-btn db-btn-primary", href: "buy.html", text: "Buy crypto" })])]));
    var wl = d.watch.map(function (id) { return S.byId[id]; }).filter(Boolean).slice(0, 5);
    main.appendChild(t("div", "db-grid-even", [
      card("Recent activity", el("a", { class: "db-link", href: "dashboard-transactions.html", text: "View all" }), [recent.length ? txTable(recent) : empty("No transactions yet.")]),
      card("Watchlist", el("a", { class: "db-link", href: "dashboard-watchlist.html", text: "Manage" }), [wl.length ? table(["Asset", ">Price", ">24h"], wl.map(function (c) {
        return el("tr", {}, [td(coinCell({ image: RK.safeImg(c.image), name: c.name, symbol: c.symbol })), td(usd(c.current_price), true), td(pctNode(c.price_change_percentage_24h), true)]);
      })) : empty("Star assets on the watchlist page to follow them here.")])
    ]));
  };

  pages.assets = function (d, m) {
    var sort = "value", dir = -1, host = t("div"), hs = m.holdings;
    main.appendChild(t("div", "db-grid-stats", [
      stat("Total balance", el("span", { text: usd(m.total) })),
      stat("Invested in assets", el("span", { text: usd(m.held) })),
      stat("Cash (USD)", el("span", { text: usd(m.cash) })),
      stat("24h change", el("span", { class: "rk-num " + RK.dirClass(m.delta), text: RK.fmt.pct(m.pct) }))
    ]));
    var seg = t("div", "db-seg"); seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Sort by");
    [["value", "Value"], ["change", "24h change"], ["name", "Name"]].forEach(function (o) {
      var b = el("button", { type: "button", "aria-pressed": String(o[0] === sort), text: o[1] });
      b.addEventListener("click", function () { sort = o[0]; dir = o[0] === "name" ? 1 : -1; Array.prototype.forEach.call(seg.children, function (x) { x.setAttribute("aria-pressed", String(x === b)); }); draw(); });
      seg.appendChild(b);
    });
    function draw() {
      var s = hs.slice().sort(function (a, b) { return sort === "name" ? dir * a.name.localeCompare(b.name) : dir * (a[sort] - b[sort]); });
      host.replaceChildren(s.length ? holdingsTable(s, 0, true) : empty("You do not hold any assets yet.", [el("a", { class: "db-btn db-btn-primary", href: "buy.html", text: "Buy crypto" })]));
    }
    draw();
    main.appendChild(card("Holdings", seg, [host]));
  };

  pages.transactions = function (d) {
    var type = "all", q = "", pg = 0, PER = 12, host = t("div");
    var seg = t("div", "db-seg"); seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Filter by type");
    ["all", "buy", "sell", "deposit", "withdraw", "purchase"].forEach(function (k) {
      var b = el("button", { type: "button", "aria-pressed": String(k === type), text: k === "all" ? "All" : k === "purchase" ? "Bots" : k.charAt(0).toUpperCase() + k.slice(1) });
      b.addEventListener("click", function () { type = k; pg = 0; Array.prototype.forEach.call(seg.children, function (x) { x.setAttribute("aria-pressed", String(x === b)); }); draw(); });
      seg.appendChild(b);
    });
    var search = el("input", { class: "db-input", type: "search", placeholder: "Search asset", "aria-label": "Search asset", style: "width:180px" });
    search.addEventListener("input", function () { q = search.value.trim().toLowerCase(); pg = 0; draw(); });
    var exp = btn("Export CSV", "db-btn-sm", function () {
      var rows = [["id", "type", "asset", "amount", "price_usd", "total_usd", "status", "date"]].concat(filtered().map(function (x) { return [x.id, x.type, x.symbol, x.amount, x.price_usd, x.total_usd, x.status, x.created_at]; }));
      var csv = rows.map(function (r) { return r.map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(","); }).join("\n");
      var a = el("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: "bullvest-globals-transactions.csv" });
      doc.body.appendChild(a); a.click(); a.remove();
    });
    function filtered() { return d.txs.filter(function (x) { return (type === "all" || x.type === type) && (!q || String(x.symbol).toLowerCase().indexOf(q) > -1 || String(x.asset_id).indexOf(q) > -1); }); }
    function draw() {
      var all = filtered(), pages_ = Math.max(1, Math.ceil(all.length / PER)); pg = Math.min(pg, pages_ - 1);
      if (!all.length) { host.replaceChildren(empty("No transactions match.")); return; }
      var prev = btn("Previous", "db-btn-sm", function () { pg--; draw(); }), next = btn("Next", "db-btn-sm", function () { pg++; draw(); });
      prev.disabled = pg === 0; next.disabled = pg >= pages_ - 1;
      host.replaceChildren(txTable(all.slice(pg * PER, pg * PER + PER)), t("div", "db-pager", [el("span", { text: all.length + " transactions · page " + (pg + 1) + " of " + pages_ }), t("div", "db-actions", [prev, next])]));
    }
    draw();
    var go = t("div", "db-actions", [
      el("a", { class: "db-btn db-btn-primary", href: "buy.html", text: "Buy crypto" }),
      el("a", { class: "db-btn", href: "sell.html", text: "Sell crypto" })
    ]);
    go.style.justifyContent = "flex-start";
    main.appendChild(t("div", "db-toolbar", [t("div", "", [el("h2", { text: "Transactions", style: "font-size:1.5rem;font-weight:500;letter-spacing:-.02em" }), el("p", { class: "db-msg", style: "color:var(--rk-muted)", text: "Your buys, sells, deposits and withdrawals." })]), go]));
    main.appendChild(card("All transactions", t("div", "db-actions", [seg, search, exp]), [host]));
  };

  pages.watchlist = function (d) {
    var ids = d.watch.slice(), host = t("div"), sel = el("select", { class: "db-input", "aria-label": "Add asset", style: "width:200px" });
    function draw() {
      sel.replaceChildren(el("option", { value: "", text: "Add an asset…" }));
      S.coins.filter(function (c) { return ids.indexOf(c.id) < 0; }).forEach(function (c) { sel.appendChild(el("option", { value: c.id, text: c.name + " (" + String(c.symbol).toUpperCase() + ")" })); });
      var rows = ids.map(function (id) { return S.byId[id]; }).filter(Boolean).map(function (c) {
        var rm = el("button", { class: "db-star", type: "button", "aria-label": "Remove " + c.name, title: "Remove", text: "✕" });
        rm.addEventListener("click", function () { Api.watch(c.id, false).then(function () { ids = ids.filter(function (x) { return x !== c.id; }); draw(); }).catch(function (e) { toast(e.message); }); });
        return el("tr", {}, [td(coinCell({ image: RK.safeImg(c.image), name: c.name, symbol: c.symbol })), td(usd(c.current_price), true), td(pctNode(c.price_change_percentage_24h), true), td(RK.fmt.compact(c.market_cap || 0), true), td(sparkline(c.sparkline_in_7d && c.sparkline_in_7d.price, 90, 28), true), td(t("div", "db-actions", [el("a", { class: "db-btn db-btn-sm", href: "buy.html?asset=" + c.id, text: "Buy" }), rm]), true)]);
      });
      host.replaceChildren(rows.length ? table(["Asset", ">Price", ">24h", ">Market cap", ">7 days", ">"], rows) : empty("Your watchlist is empty. Add an asset above."));
    }
    sel.addEventListener("change", function () {
      var id = sel.value; if (!id) return;
      Api.watch(id, true).then(function () { ids.push(id); draw(); }).catch(function (e) { toast(e.message); });
    });
    draw();
    main.appendChild(card("Watchlist", sel, [host]));
  };

  pages.settings = function () {
    function field(id, label, type, val, ph) {
      return t("div", "db-field", [el("label", { for: id, text: label }), el("input", { class: "db-input", id: id, type: type, value: val || false, placeholder: ph || false, autocomplete: type === "password" ? "new-password" : "off" })]);
    }
    var msg1 = t("p", "db-msg"), name = field("s-name", "Display name", "text", S.user.name), mail = field("s-mail", "Email", "email", S.user.email);
    mail.querySelector("input").disabled = true;
    var f1 = el("form", { class: "db-form" }, [name, mail, msg1, btn("Save changes", "db-btn-primary", function () {})]);
    f1.lastChild.type = "submit";
    f1.addEventListener("submit", function (e) {
      e.preventDefault(); msg1.className = "db-msg";
      Api.saveName(name.querySelector("input").value.trim()).then(function (r) { S.user = r.user || S.user; fillUser(); msg1.className = "db-msg ok"; msg1.textContent = "Saved."; }).catch(function (er) { msg1.className = "db-msg err"; msg1.textContent = er.message; });
    });
    var msg2 = t("p", "db-msg"), cur = field("s-cur", "Current password", "password"), nw = field("s-new", "New password", "password", "", "8+ characters, include a number");
    var f2 = el("form", { class: "db-form" }, [cur, nw, msg2, btn("Update password", "db-btn-primary", function () {})]);
    f2.lastChild.type = "submit";
    f2.addEventListener("submit", function (e) {
      e.preventDefault(); msg2.className = "db-msg";
      Api.savePassword(cur.querySelector("input").value, nw.querySelector("input").value).then(function () { msg2.className = "db-msg ok"; msg2.textContent = S.demo ? "Demo mode: nothing was changed." : "Password updated."; f2.reset(); }).catch(function (er) { msg2.className = "db-msg err"; msg2.textContent = er.message; });
    });
    main.appendChild(t("div", "db-grid-even", [card("Profile", null, [f1]), card("Password", null, [f2])]));
    var acct = [t("p", "db-msg", ["Sign out of this device."]), t("div", "db-actions", [btn("Sign out", "db-btn-danger", signOut)])];
    acct[1].style.justifyContent = "flex-start";
    if (S.demo) acct.push(t("p", "db-msg", ["Demo mode: data lives only in this browser."]), t("div", "db-actions", [btn("Reset demo data", "", function () { localStorage.removeItem(DKEY); render(false); toast("Demo data reset"); })]));
    acct[acct.length - 1].style.justifyContent = "flex-start";
    main.appendChild(card("Account", null, acct));
  };

  /* ---------- Deposit & withdraw flow ----------
     Demo only: no card, bank or wallet is ever connected and no real money or crypto moves.
     Both pages share this one flow. Method > Details > Review > Receipt.
     Cash (USD) moves the USD balance; "Crypto transfer" moves a coin balance at the live price. */
  function canFund() { return S.demo || S.testDeposits; }
  var MIN_USD = 10;
  var IC_CRYPTO = "M12 3 4 7.5v9L12 21l8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9";
  var IC_BANK = "M3 10 12 4l9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18", IC_WIRE = "M4 12h13M13 6l6 6-6 6";
  var METHODS = {
    card: { name: "Debit or credit card", sub: "Visa, Mastercard or Amex. Instant", time: "Instant", icon: "M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18M7 15h3" },
    crypto: { name: "Crypto transfer", sub: "Send crypto, it is converted to USD automatically", time: "Minutes", icon: IC_CRYPTO }
  };
  var WMETHODS = {
    bank: { name: "Bank transfer (ACH)", sub: "To your bank account, 1-3 business days", time: "1-3 business days", icon: IC_BANK },
    wire: { name: "Wire transfer", sub: "Same day, best for large amounts", time: "Same day", icon: IC_WIRE },
    crypto: { name: "Crypto transfer", sub: "Send crypto to an external wallet", time: "Minutes", icon: IC_CRYPTO }
  };
  var NETS = { bitcoin: "Bitcoin network", ethereum: "Ethereum (ERC-20)", solana: "Solana", ripple: "XRP Ledger", dogecoin: "Dogecoin network", cardano: "Cardano", litecoin: "Litecoin network", tron: "TRON" };
  function netName(a) { return NETS[a.id] || (a.symbol + " network"); }
  /* Loose check for the demo. A real integration must validate per network (checksums, memo/tag). Keep in sync with api/transactions.js. */
  function validAddr(id, a) {
    if (!/^[A-Za-z0-9:_.-]{14,120}$/.test(a)) return false;
    if (id === "ethereum") return /^0x[a-fA-F0-9]{40}$/.test(a);
    if (id === "bitcoin") return /^(bc1[a-z0-9]{20,90}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(a);
    return true;
  }
  function luhn(n) { var sum = 0, alt = false; for (var i = n.length - 1; i >= 0; i--) { var d = +n.charAt(i); if (alt) { d *= 2; if (d > 9) d -= 9; } sum += d; alt = !alt; } return n.length > 0 && sum % 10 === 0; }
  function cardBrand(n) { return /^4/.test(n) ? "Visa" : /^(5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d\d|27[01]\d|2720)/.test(n) ? "Mastercard" : /^3[47]/.test(n) ? "Amex" : /^6/.test(n) ? "Discover" : "Card"; }
  function moneyFlow(kind) {
    aosOn = false;
    var dep = kind === "deposit", MM = dep ? METHODS : WMETHODS, Word = dep ? "Deposit" : "Withdrawal", word = Word.toLowerCase();
    var M = model(S.data), step = 1, method = null, amount = 0, asset = null, address = "", det = blankDet(), walletId = null, txid = "", err = "", busy = false, receipt = null, muted = "color:var(--rk-muted)";
    var qs = new URLSearchParams(location.search), host = t("div", "db-flow-host"), sumBody = t("div", "db-sum"), side_ = card(Word + " summary", null, [sumBody]);
    /* Card and bank details live only in this closure: they are checked here and never sent, stored or logged. Only a label and the last 4 characters go to the API. */
    function blankDet() { return { name: "", number: "", exp: "", cvv: "", zip: "", holder: "", bank: "", routing: "", account: "", swift: "", iban: "" }; }
    function digits(v) { return String(v || "").replace(/\D/g, ""); }
    var FIELDS = {
      card: [
        { k: "name", label: "Name on card", ac: "cc-name", ph: "As shown on the card", check: function (v) { return v.trim().length < 2 ? "Enter the name on the card." : ""; } },
        { k: "number", label: "Card number", ac: "cc-number", mode: "numeric", ph: "1234 5678 9012 3456", max: 23, fmt: function (v) { return digits(v).slice(0, 19).replace(/(.{4})/g, "$1 ").trim(); },
          check: function (v) { var n = digits(v); return n.length < 13 || n.length > 19 ? "Enter a card number with 13 to 19 digits." : ""; } },
        { k: "exp", label: "Expiry (MM/YY)", ac: "cc-exp", mode: "numeric", ph: "MM/YY", max: 5, half: true, fmt: function (v) { var d = digits(v).slice(0, 4); return d.length > 2 ? d.slice(0, 2) + "/" + d.slice(2) : d; },
          check: function (v) { var m = /^(\d\d)\/(\d\d)$/.exec(v), now = new Date(); if (!m || +m[1] < 1 || +m[1] > 12) return "Enter the expiry as MM/YY."; return (2000 + +m[2]) * 12 + +m[1] - 1 < now.getFullYear() * 12 + now.getMonth() ? "That card has expired." : ""; } },
        { k: "cvv", label: "CVV", ac: "cc-csc", type: "password", mode: "numeric", ph: "123", max: 4, half: true, fmt: function (v) { return digits(v).slice(0, 4); },
          check: function (v) { var need = cardBrand(digits(det.number)) === "Amex" ? 4 : 3; return digits(v).length !== need ? "Enter the " + need + "-digit CVV." : ""; } },
        { k: "zip", label: "Billing postal code", ac: "postal-code", ph: "Postal or ZIP code", max: 10, check: function (v) { return !/^[A-Za-z0-9 -]{3,10}$/.test(v.trim()) ? "Enter your billing postal code." : ""; } }
      ],
      bank: [
        { k: "holder", label: "Account holder name", ac: "name", ph: "Name on the bank account", check: function (v) { return v.trim().length < 2 ? "Enter the account holder name." : ""; } },
        { k: "bank", label: "Bank name", ph: "e.g. Chase", max: 40, check: function (v) { return v.trim().length < 2 ? "Enter your bank name." : ""; } },
        { k: "routing", label: "Routing number (9 digits)", mode: "numeric", ph: "123456789", max: 9, fmt: function (v) { return digits(v).slice(0, 9); }, check: function (v) { return digits(v).length !== 9 ? "A routing number has 9 digits." : ""; } },
        { k: "account", label: "Account number", mode: "numeric", ph: "Account number", max: 17, fmt: function (v) { return digits(v).slice(0, 17); }, check: function (v) { return digits(v).length < 6 ? "Enter a valid account number (6 to 17 digits)." : ""; } }
      ],
      wire: [
        { k: "holder", label: "Beneficiary name", ac: "name", ph: "Name on the receiving account", check: function (v) { return v.trim().length < 2 ? "Enter the beneficiary name." : ""; } },
        { k: "bank", label: "Bank name", ph: "e.g. Barclays", max: 40, check: function (v) { return v.trim().length < 2 ? "Enter the bank name." : ""; } },
        { k: "swift", label: "SWIFT / BIC code", ph: "e.g. BARCGB22", max: 11, fmt: function (v) { return v.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 11); }, check: function (v) { return !/^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v) ? "A SWIFT/BIC code is 8 or 11 characters." : ""; } },
        { k: "iban", label: "IBAN or account number", ph: "IBAN or account number", max: 40, fmt: function (v) { return v.replace(/[^A-Za-z0-9 ]/g, "").toUpperCase().slice(0, 40); }, check: function (v) { var c = v.replace(/\s/g, ""); return c.length < 8 || c.length > 34 ? "Enter a valid IBAN or account number." : ""; } }
      ]
    };
    function dest() {
      if (!method || method === "crypto") return null;
      if (method === "card") { var n = digits(det.number); return n.length >= 13 ? { label: cardBrand(n), last4: n.slice(-4) } : null; }
      var acct = (method === "bank" ? det.account : det.iban).replace(/\s/g, "");
      return det.bank.trim() && acct.length >= 4 ? { label: det.bank.trim().slice(0, 40), last4: acct.slice(-4) } : null;
    }
    function destStr() { var x = dest(); return x ? x.label + " \u2022\u2022\u2022\u2022 " + x.last4 : ""; }
    function isCrypto() { return method === "crypto"; }
    function sumRow(k, v, strong) { return t("div", "db-sum-row" + (strong ? " strong" : ""), [el("span", { text: k }), el("b", { text: v })]); }
    function reload() { return Api.portfolio().then(function (r) { S.data.balances = r.balances; M = model(S.data); }).catch(function () {}); }
    function list() {
      return dep ? S.coins.filter(function (c) { return walletsFor(c.id).length; }).map(function (c) { return { id: c.id, symbol: String(c.symbol).toUpperCase(), name: c.name, image: RK.safeImg(c.image), price: c.current_price, change: c.price_change_percentage_24h || 0, amount: 0 }; })
        : M.holdings.filter(function (h) { return h.price > 0; }).sort(function (a, b) { return b.value - a.value; });
    }
    function info(id) { return list().filter(function (x) { return x.id === id; })[0]; }
    function walletsFor(id) { return S.wallets.filter(function (w) { return w.asset_id === id; }); }
    function curWallet() { var ws = asset ? walletsFor(asset) : []; var w = ws.filter(function (x) { return x.id === walletId; })[0] || ws[0] || null; walletId = w ? w.id : null; return w; }
    function tm() { return MM[method].time; }
    function approvalOn() { var f = S.features || {}; return !S.demo && (dep ? f.depositApproval !== "auto" : f.withdrawApproval !== "auto"); }
    function worth() { var a = isCrypto() && info(asset); return a ? amount * a.price : amount; }
    function short(a) { return a.length > 22 ? a.slice(0, 10) + "…" + a.slice(-8) : a; }
    function fillSum() {
      var a = isCrypto() && asset ? info(asset) : null, has = amount > 0, rows = [sumRow("Method", method ? MM[method].name : "-")];
      if (isCrypto()) {
        rows.push(sumRow("Asset", a ? a.name + " (" + a.symbol + ")" : "-"));
        rows.push(sumRow(dep ? "You send" : "You withdraw", has && a ? RK.fmt.qty(amount) + " " + a.symbol : "-", true));
        rows.push(sumRow("Value (est.)", has && a ? usd(amount * a.price) : "-"));
        if (!dep) rows.push(sumRow("To", address ? short(address) : "-"));
        rows.push(sumRow(dep ? "Arrives" : "Sent in", method ? tm() : "-"));
        if (a && has) rows.push(dep ? sumRow("Credited as USD (est.)", usd(amount * a.price)) : sumRow("Holding after", RK.fmt.qty(Math.max(0, a.amount - amount)) + " " + a.symbol));
        if (a && has && dep) rows.push(sumRow("Cash after deposit", usd(M.cash + amount * a.price)));
      } else {
        rows.push(sumRow("Amount", has ? usd(amount) : "-", true));
        if (step >= 3 && destStr()) rows.push(sumRow(dep ? "Card" : "To", destStr()));
        rows.push(sumRow(dep ? "Arrives" : "Arrives in your bank", method ? tm() : "-"));
        rows.push(sumRow("Cash balance", usd(M.cash)));
        if (has) rows.push(sumRow("Cash after " + word, usd(M.cash + (dep ? amount : -amount))));
      }
      sumBody.replaceChildren.apply(sumBody, rows);
    }
    function stepper() {
      return t("ol", "db-steps", ["Method", "Details", "Review"].map(function (l, i) {
        var n = i + 1, st = step > n ? "done" : step === n ? "now" : "todo";
        var inner = [el("i", { text: st === "done" ? "✓" : String(n) }), el("span", { text: l })], li = el("li", { class: st, "aria-current": st === "now" ? "step" : false });
        if (st === "done") { var b = el("button", { type: "button" }, inner); b.addEventListener("click", function () { step = n; err = ""; draw(); }); li.appendChild(b); }
        else inner.forEach(function (c) { li.appendChild(c); });
        return li;
      }));
    }
    function viewMethod() {
      var rows = Object.keys(MM).map(function (k) {
        var m = MM[k], ic = el("i", { class: "db-ico" });
        ic.appendChild(svg("svg", { viewBox: "0 0 24 24", width: 20, height: 20, fill: "none", stroke: "currentColor", "stroke-width": 1.75, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, [svg("path", { d: m.icon })]));
        var b = el("button", { type: "button", class: "db-pick" }, [t("div", "db-coin", [ic, t("div", "", [el("b", { text: m.name }), el("span", { text: m.sub })])]), el("span", { class: "db-chev", "aria-hidden": "true", text: "›" })]);
        b.addEventListener("click", function () { if (method !== k) { amount = 0; address = ""; asset = null; } method = k; err = ""; step = 2; draw(); });
        return b;
      });
      return card(dep ? "How do you want to pay?" : "Where do you want to send it?", null, [t("div", "db-picklist", rows)]);
    }
    function detailsBlock() {
      var defs = FIELDS[method], wrap = t("div", "db-details"), row = null;
      wrap.appendChild(el("p", { class: "db-details-h", text: method === "card" ? "Card details" : method === "bank" ? "Bank account to receive the money" : "Wire transfer details" }));
      defs.forEach(function (f) {
        var inp = el("input", { class: "db-input", id: "d-" + f.k, type: f.type || "text", inputmode: f.mode || false, autocomplete: f.ac || "off", placeholder: f.ph || false, maxlength: f.max || false, spellcheck: "false", value: det[f.k] || false });
        inp.addEventListener("input", function () { if (f.fmt) inp.value = f.fmt(inp.value); det[f.k] = inp.value; });
        var fld = t("div", "db-field", [el("label", { for: "d-" + f.k, text: f.label }), inp]);
        if (f.half) { if (!row) { row = t("div", "db-row2"); wrap.appendChild(row); } row.appendChild(fld); } else { row = null; wrap.appendChild(fld); }
      });
      wrap.appendChild(t("div", "db-note", [method === "card" ? "Only the card brand and last 4 digits are kept on your receipt."
        : "Only the bank name and last 4 digits are kept on your receipt."]));
      return wrap;
    }
    function checkDetails() {
      var defs = FIELDS[method];
      for (var i = 0; i < defs.length; i++) { var e = defs[i].check(det[defs[i].k] || ""); if (e) { var n = doc.getElementById("d-" + defs[i].k); if (n) n.focus(); return e; } }
      return "";
    }
    function viewDetails() {
      var crypto = isCrypto(), a = crypto ? info(asset) : null, fiatMax = dep ? Infinity : Math.floor(M.cash * 100) / 100;
      if (crypto && !list().length) {
        return card(dep ? "Deposit crypto" : "Withdraw crypto", null, [empty(dep ? "No crypto deposit addresses are available right now. Please pay by card or check back later." : "You do not hold any crypto to withdraw yet.", [dep ? btn("Choose another method", "", function () { step = 1; draw(); }) : el("a", { class: "db-btn db-btn-primary", href: "buy.html", text: "Buy crypto" })])]);
      }
      if (crypto && !a) { asset = list()[0].id; a = info(asset); }
      var inp = el("input", { class: "db-input db-input-lg", id: "f-amt", type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "0", value: amount > 0 ? String(amount) : false });
      var estEl = t("p", "db-est"), warn = t("div", "db-warn"), bad = false, addrInp = null, kids = [];
      warn.setAttribute("role", "alert");
      var head = t("div", "db-asset-head", [t("div", "db-coin", [t("div", "", [el("b", { text: MM[method].name }), el("span", { text: MM[method].sub })])]), btn("Change", "db-btn-sm db-btn-ghost", function () { step = 1; draw(); })]);
      kids.push(head);
      if (crypto) {
        var sel = el("select", { class: "db-input", id: "f-asset", "aria-label": "Asset" });
        list().forEach(function (x) { sel.appendChild(el("option", { value: x.id, text: x.name + " (" + x.symbol + ")" + (dep ? "" : " · " + RK.fmt.qty(x.amount) + " held") })); });
        sel.value = asset;
        sel.addEventListener("change", function () { asset = sel.value; amount = 0; err = ""; draw(); });
        kids.push(t("div", "db-field", [el("label", { for: "f-asset", text: "Asset" }), sel]));
        if (dep) {
          var ws = walletsFor(a.id), w = curWallet(), net = w.network || netName(a);
          if (ws.length > 1) {
            var nsel = el("select", { class: "db-input", id: "f-net", "aria-label": "Network" });
            ws.forEach(function (x) { nsel.appendChild(el("option", { value: String(x.id), text: x.network || netName(a) })); });
            nsel.value = String(w.id);
            nsel.addEventListener("change", function () { walletId = Number(nsel.value); draw(); });
            kids.push(t("div", "db-field", [el("label", { for: "f-net", text: "Network" }), nsel]));
          }
          var ad = el("input", { class: "db-input db-mono", id: "f-addr", type: "text", readonly: true, value: w.address, "aria-label": "Deposit address" });
          var cp = el("button", { type: "button", class: "db-btn db-btn-sm", text: "Copy" });
          cp.addEventListener("click", function () { ad.select(); try { navigator.clipboard.writeText(ad.value); toast("Address copied"); } catch (e) {} });
          kids.push(t("div", "db-field", [el("label", { for: "f-addr", text: "Deposit address · " + net }), t("div", "db-addr", [ad, cp])]));
          if (w.memo) {
            var mm_ = el("input", { class: "db-input db-mono", id: "f-memo", type: "text", readonly: true, value: w.memo, "aria-label": "Memo or tag" });
            kids.push(t("div", "db-field", [el("label", { for: "f-memo", text: "Memo / tag (required, include it or the deposit may be lost)" }), mm_]));
          }
          kids.push(t("div", "db-note", ["Send only " + a.symbol + " on the " + net + " network to this address. Anything else, or the wrong network, can be lost for good. Enter what you sent below. Once our team confirms it, it is converted to USD and added to your balance."]));
          var tx_ = el("input", { class: "db-input db-mono", id: "f-txid", type: "text", autocomplete: "off", spellcheck: "false", placeholder: "Optional, helps us confirm faster", value: txid || false });
          tx_.addEventListener("input", function () { txid = tx_.value.trim(); });
          kids.push(t("div", "db-field", [el("label", { for: "f-txid", text: "Transaction ID (optional)" }), tx_]));
        } else {
          addrInp = el("input", { class: "db-input db-mono", id: "f-addr", type: "text", autocomplete: "off", spellcheck: "false", placeholder: a.id === "ethereum" ? "0x…" : "Paste the destination address", value: address || false });
          kids.push(t("div", "db-field", [el("label", { for: "f-addr", text: "Destination address · " + netName(a) }), addrInp]));
          kids.push(t("div", "db-note", ["Only send to an address on the " + netName(a) + ". A wrong network or address means the funds are lost."]));
        }
      }
      kids.push(t("div", "db-field", [el("label", { for: "f-amt", text: crypto ? (dep ? "Amount you send (" + a.symbol + ")" : "Amount to withdraw (" + a.symbol + ")") : "Amount (USD)" }), inp]));
      function update() {
        amount = num(inp.value); if (addrInp) address = addrInp.value.trim(); warn.replaceChildren(); bad = false;
        var v = crypto ? amount * a.price : amount;
        estEl.textContent = crypto ? (amount > 0 ? "≈ " + usd(v) + " at " + usd(a.price) + " per " + a.symbol : (dep ? "Minimum deposit: $10." : "Available: " + RK.fmt.qty(a.amount) + " " + a.symbol + " (" + usd(a.value) + ")"))
          : (dep ? "Minimum deposit: $10. Cash balance: " + usd(M.cash) : "Available to withdraw: " + usd(M.cash) + ". Minimum $10.");
        function problem(m) { bad = true; warn.appendChild(el("span", { text: m })); }
        if (!dep && !crypto && amount > M.cash + 1e-9) problem("You only have " + usd(M.cash) + " available.");
        if (!dep && crypto && amount > a.amount * (1 + 1e-12)) problem("You only hold " + RK.fmt.qty(a.amount) + " " + a.symbol + ".");
        fillSum();
      }
      inp.addEventListener("input", update);
      if (addrInp) addrInp.addEventListener("input", update);
      var chips = t("div", "db-chips", []);
      function chip(label, fn) { var c = el("button", { type: "button", class: "db-chip", text: label }); c.addEventListener("click", function () { inp.value = String(fn()); update(); }); chips.appendChild(c); }
      if (!crypto) { [100, 500, 1000, dep ? 5000 : 0].filter(Boolean).forEach(function (n) { chip("$" + n.toLocaleString("en-US"), function () { return n; }); }); if (!dep) chip("Max", function () { return fiatMax; }); }
      else if (dep) [100, 500, 1000].forEach(function (n) { chip("$" + n.toLocaleString("en-US"), function () { return +(n / a.price).toPrecision(6); }); });
      else { [25, 50, 75].forEach(function (n) { chip(n + "%", function () { return +(a.amount * n / 100).toPrecision(8); }); }); chip("Max", function () { return a.amount; }); }
      kids.push(chips, estEl);
      if (!crypto) kids.push(detailsBlock());
      kids.push(warn);
      var next = el("button", { class: "db-btn db-btn-primary", type: "submit", text: "Review " + word });
      kids.push(next);
      var form = el("form", { novalidate: true }, kids);
      form.addEventListener("submit", function (e) {
        e.preventDefault(); update(); if (bad) return;
        if (!(amount > 0)) { warn.appendChild(el("span", { text: "Enter an amount greater than zero." })); return; }
        if (crypto && dep && txid && !/^(0x)?[A-Za-z0-9]{8,100}$/.test(txid)) { warn.appendChild(el("span", { text: "That transaction ID does not look right." })); return; }
        if (crypto && !dep && !validAddr(a.id, address)) { warn.appendChild(el("span", { text: "That does not look like a valid " + netName(a) + " address." })); return; }
        if (!crypto) {
          if (amount < MIN_USD) { warn.appendChild(el("span", { text: "The minimum " + word + " is $10." })); return; }
          var de = checkDetails(); if (de) { warn.appendChild(el("span", { text: de })); return; }
          step = 3; err = ""; draw(); return;
        }
        next.disabled = true; next.textContent = "Getting latest price…";
        freshPrices().then(function () {
          M = model(S.data); var f = info(asset);
          if (!f || amount * f.price < MIN_USD) { next.disabled = false; next.textContent = "Review " + word; warn.appendChild(el("span", { text: "The minimum " + word + " is $10 worth of " + a.symbol + "." })); return; }
          step = 3; err = ""; draw();
        });
      });
      update();
      return card(dep ? "How much do you want to deposit?" : "How much do you want to withdraw?", null, [form]);
    }
    function viewReview() {
      var crypto = isCrypto(), a = crypto ? info(asset) : null;
      if (!method || !(amount > 0) || (crypto && !a)) { step = 1; return viewMethod(); }
      var errEl = t("p", "db-msg err", [err]); errEl.setAttribute("role", "alert");
      var go = el("button", { class: "db-btn db-btn-primary", type: "button", text: "Confirm " + word }); 
      go.addEventListener("click", function () {
        if (busy) return; busy = true; go.disabled = true; go.textContent = "Processing…"; err = "";
        var p = { type: kind, assetId: crypto ? a.id : "usd", symbol: crypto ? a.symbol : "USD", value: amount, method: method };
        if (crypto) { p.expectedPrice = a.price; if (!dep) p.address = address; else { var cw = curWallet(); p.walletId = cw ? cw.id : 0; p.txid = txid || undefined; } }
        else { var x = dest(); if (!x) { busy = false; step = 2; err = ""; return draw(); } p.label = x.label; p.last4 = x.last4; }
        Api.trade(p)
          .then(function (r) { receipt = r.transaction; step = 4; det = blankDet(); return reload(); })
          .then(function () { busy = false; draw(); })
          .catch(function (e) {
            busy = false;
            if (/price moved/i.test(e.message)) return freshPrices().then(function () { M = model(S.data); err = e.message; draw(); });
            err = e.message; draw();
          });
      });
      var rows = [sumRow("Method", MM[method].name)];
      if (crypto) rows.push(sumRow("Asset", a.name + " (" + a.symbol + ")"), sumRow(dep ? "You send" : "You withdraw", RK.fmt.qty(amount) + " " + a.symbol, true), sumRow("Price per " + a.symbol, usd(a.price)), sumRow("Value (est.)", usd(amount * a.price)));
      else {
        rows.push(sumRow("Amount", usd(amount), true), sumRow(dep ? "Card" : "To", destStr()));
        rows.push(dep ? sumRow("Name on card", det.name.trim()) : sumRow(method === "wire" ? "Beneficiary" : "Account holder", det.holder.trim()));
      }
      if (crypto && !dep) rows.push(sumRow("To", short(address)), sumRow("Network", netName(a)));
      rows.push(sumRow(dep || !crypto ? "Arrives" : "Sent in", tm()));
      if (crypto && dep) rows.push(sumRow("Credited as USD (est.)", usd(amount * a.price), true), sumRow("Cash after deposit", usd(M.cash + amount * a.price)));
      else if (crypto) rows.push(sumRow("Holding after", RK.fmt.qty(Math.max(0, a.amount - amount)) + " " + a.symbol));
      else rows.push(sumRow("Cash after " + word, usd(M.cash + (dep ? amount : -amount))));
      var note = approvalOn() ? (dep ? "Your deposit will be credited once our team has reviewed and approved it. " + (crypto ? "It is converted to USD at the live price when approved." : "Your card details are not saved.")
        : "The amount is held from your balance now and sent once our team approves it. If it is declined, it goes straight back to your balance.") : dep ? (crypto ? "It is converted to USD at the live price and added to your cash balance. If the price moves more than 1.5% before you confirm, you will be asked to review again." : "Your card details are not saved.")
        : (crypto ? "If the price moves more than 1.5% before you confirm, you will be asked to review again." : "Your bank details are not saved.");
      return card("Review your " + word, null, [t("div", "db-sum", rows), el("p", { class: "db-msg", style: muted + ";margin-top:14px", text: note }), errEl, t("div", "db-actions", [btn("Back", "", function () { step = 2; err = ""; draw(); }), go])]);
    }
    function viewDone() {
      var r = receipt || {}, mm = MM[r.method] || MM[Object.keys(MM)[0]], crypto = r.method === "crypto", sym = String(r.symbol || "").toUpperCase();
      var rows = [sumRow("Reference", "TX-" + String(r.id || "").padStart(6, "0")), sumRow("Type", Word), sumRow("Method", mm.name)];
      if (crypto) rows.push(sumRow(dep ? "Received" : "Sent", RK.fmt.qty(num(r.amount)) + " " + sym, true), sumRow(dep ? (r.status === "pending" ? "Value (est.)" : "Credited as USD") : "Value", usd(num(r.total_usd))));
      else rows.push(sumRow("Amount", usd(num(r.total_usd)), true));
      if (crypto && !dep && r.reference) rows.push(sumRow("To", short(r.reference)));
      if (!crypto && r.reference) rows.push(sumRow(dep ? "Card" : "To", r.reference));
      rows.push(sumRow("Time", when(r.created_at)), sumRow("Cash balance now", usd(M.cash)));
      var pend = r.status === "pending";
      if (pend) rows.splice(rows.length - 1, 0, sumRow("Status", "Pending approval"));
      var msg = pend ? (dep ? "Thanks. We will credit " + usd(num(r.total_usd)) + " to your USD balance once our team approves it. Follow it on the Transactions page." : usd(num(r.total_usd)) + " is held from your balance while our team reviews it. Follow it on the Transactions page.")
        : crypto ? (dep ? RK.fmt.qty(num(r.amount)) + " " + sym + " was converted to " + usd(num(r.total_usd)) + " and added to your USD balance." : RK.fmt.qty(num(r.amount)) + " " + sym + " was withdrawn from your balance.")
        : (dep ? usd(num(r.total_usd)) + " was added to your USD balance." : usd(num(r.total_usd)) + " was withdrawn from your USD balance.");
      var again = btn(dep ? "Deposit more" : "Withdraw more", "", function () { step = 1; method = null; asset = null; amount = 0; address = ""; receipt = null; err = ""; draw(); });
      return t("section", "db-card db-success db-step-in", [checkIcon(), el("h2", { text: pend ? (dep ? "Deposit submitted" : "Withdrawal requested") : Word + " complete" }), el("p", { class: "db-msg", style: muted, text: msg }), t("div", "db-sum", rows),
        t("div", "db-actions", [again, el("a", { class: "db-btn", href: "dashboard-transactions.html", text: "View transactions" }), dep ? el("a", { class: "db-btn db-btn-primary", href: "buy.html", text: "Buy crypto" }) : el("a", { class: "db-btn db-btn-primary", href: "dashboard-assets.html", text: "View assets" })])]);
    }
    var sub = el("p", { class: "db-msg", style: muted });
    function draw() {
      sub.textContent = (dep ? "Add USD or crypto to your balance, then use it to trade. " : "Withdraw USD or crypto from your balance. ") + "Cash balance: " + usd(M.cash);
      if (step === 4) { host.replaceChildren(viewDone()); return; }
      var v = step === 1 ? viewMethod() : step === 2 ? viewDetails() : viewReview();
      fillSum(); v.classList.add("db-step-in");
      host.replaceChildren(stepper(), t("div", "db-flow", [v, side_]));
      if (step === 2) { var f = host.querySelector("#f-amt"); if (f) f.focus({ preventScroll: true }); }
    }
    main.appendChild(t("div", "", [el("h2", { text: dep ? "Deposit funds" : "Withdraw funds", style: "font-size:1.5rem;font-weight:500;letter-spacing:-.02em" }), sub]));
    var feat = S.features || {};
    if (canFund() && !S.demo && (dep ? feat.deposits === false : feat.withdrawals === false)) {
      main.appendChild(card(Word + "s are paused", null, [empty(Word + "s are paused right now. Please check back later.", [el("a", { class: "db-btn", href: "dashboard.html", text: "Back to overview" })])]));
      return;
    }
    if (!canFund()) {
      main.appendChild(card(Word + "s are not available yet", null, [empty(Word + "s are turned off on this site. Once a payment provider is connected, this is where you will " + (dep ? "add" : "withdraw") + " money.", [el("a", { class: "db-btn", href: "dashboard.html", text: "Back to overview" })])]));
      return;
    }
    /* Optional prefill: ?method=bank|wire|card|crypto&amount=500&asset=ethereum */
    var pm = qs.get("method"), pa = num(qs.get("amount")), passet = qs.get("asset");
    var loaded = dep ? Api.wallets().then(function (r) { S.wallets = r.wallets || []; }).catch(function () { S.wallets = []; }) : Promise.resolve();
    main.appendChild(host);
    loaded.then(function () {
      if (pm && MM[pm]) {
        method = pm;
        if (pm === "crypto") { if (passet && info(passet)) asset = passet; }
        else if (pa >= MIN_USD && true) amount = Math.round(pa * 100) / 100;
        step = 2;
      }
      draw();
    });
  }
  pages.deposit = function () { moneyFlow("deposit"); };
  pages.withdraw = function () { moneyFlow("withdraw"); };

  /* ---------- Buy / Sell checkout flow ---------- */
  function freshPrices() {
    return RK.api(RK.URL.markets100, 0).then(function (c) {
      S.coins = c.filter(function (x) { return typeof x.current_price === "number"; }); S.byId = {};
      S.coins.forEach(function (x) { S.byId[x.id] = x; });
    }).catch(function () {});
  }
  function checkIcon() {
    return svg("svg", { viewBox: "0 0 48 48", width: 56, height: 56, "aria-hidden": "true" }, [svg("circle", { cx: 24, cy: 24, r: 22, fill: "none", stroke: "var(--rk-pos)", "stroke-width": 2.5 }), svg("path", { d: "M14 25l7 7 13-15", fill: "none", stroke: "var(--rk-pos)", "stroke-width": 3, "stroke-linecap": "round", "stroke-linejoin": "round" })]);
  }
  function flow(side) {
    aosOn = false;
    var buy = side === "buy", M = model(S.data), step = 1, asset = null, amount = 0, q = "", err = "", busy = false, receipt = null;
    var host = t("div", "db-flow-host"), sumBody = t("div", "db-sum"), side_ = card("Order summary", null, [sumBody]);
    var qs = new URLSearchParams(location.search), pre = qs.get("asset");
    function reload() { return Api.portfolio().then(function (r) { S.data.balances = r.balances; M = model(S.data); }).catch(function () {}); }
    function list() {
      return buy ? S.coins.map(function (c) { return { id: c.id, symbol: String(c.symbol).toUpperCase(), name: c.name, image: RK.safeImg(c.image), price: c.current_price, change: c.price_change_percentage_24h || 0 }; })
        : M.holdings.filter(function (h) { return h.price > 0; });
    }
    function info(id) { return list().filter(function (x) { return x.id === id; })[0]; }
    var muted = "color:var(--rk-muted)";
    function sumRow(k, v, strong) { return t("div", "db-sum-row" + (strong ? " strong" : ""), [el("span", { text: k }), el("b", { text: v })]); }
    function fillSum() {
      var a = asset && info(asset);
      if (!a) { sumBody.replaceChildren(el("p", { class: "db-msg", style: muted, text: "Choose an asset to see your order summary." })); return; }
      var has = amount > 0, units = buy ? amount / a.price : amount, total = buy ? amount : amount * a.price;
      sumBody.replaceChildren(sumRow("Asset", a.name + " (" + a.symbol + ")"), sumRow("Price", usd(a.price)),
        sumRow(buy ? "You pay" : "You sell", has ? (buy ? usd(amount) : RK.fmt.qty(amount) + " " + a.symbol) : "-"),
        sumRow("You receive (est.)", has ? (buy ? RK.fmt.qty(units) + " " + a.symbol : usd(total)) : "-", true),
        sumRow("Cash balance", usd(M.cash)), has ? sumRow("Cash after order", usd(buy ? M.cash - total : M.cash + total)) : "");
    }
    function stepper() {
      return t("ol", "db-steps", ["Asset", "Amount", "Review"].map(function (l, i) {
        var n = i + 1, st = step > n ? "done" : step === n ? "now" : "todo";
        var inner = [el("i", { text: st === "done" ? "✓" : String(n) }), el("span", { text: l })], li = el("li", { class: st, "aria-current": st === "now" ? "step" : false });
        if (st === "done" && asset) { var b = el("button", { type: "button" }, inner); b.addEventListener("click", function () { step = n; err = ""; draw(); }); li.appendChild(b); }
        else inner.forEach(function (c) { li.appendChild(c); });
        return li;
      }));
    }
    function viewAsset() {
      var items = list(), title = buy ? "Choose an asset to buy" : "Choose an asset to sell";
      if (!items.length) {
        return card(title, null, [buy ? empty("Prices are unavailable right now. Check your connection and try again.", [btn("Retry", "", function () { freshPrices().then(function () { M = model(S.data); draw(); }); })])
          : empty("You do not hold any assets to sell yet.", [el("a", { class: "db-btn db-btn-primary", href: "buy.html", text: "Buy crypto" })])]);
      }
      var input = el("input", { class: "db-input", type: "search", placeholder: "Search by name or symbol", "aria-label": "Search assets", value: q || false, autocomplete: "off" }), rows = t("div", "db-picklist");
      function fill() {
        var f = q ? items.filter(function (x) { return (x.name + " " + x.symbol).toLowerCase().indexOf(q) > -1; }) : items;
        rows.replaceChildren.apply(rows, f.map(function (x) {
          var b = el("button", { type: "button", class: "db-pick" }, [coinCell(x), t("div", "db-pick-r", [el("b", { text: usd(x.price) }), buy ? pctNode(x.change) : el("span", { class: "db-msg", style: muted, text: RK.fmt.qty(x.amount) + " " + x.symbol + " · " + usd(x.value) })])]);
          b.addEventListener("click", function () { asset = x.id; amount = 0; err = ""; step = 2; draw(); });
          return b;
        }));
        if (!f.length) rows.appendChild(empty("No assets match your search."));
      }
      input.addEventListener("input", function () { q = input.value.trim().toLowerCase(); fill(); });
      fill();
      return card(title, null, [input, rows]);
    }
    function viewAmount() {
      var a = info(asset);
      if (!a) { step = 1; return viewAsset(); }
      var head = t("div", "db-asset-head", [coinCell(a), t("div", "db-pick-r", [el("b", { text: usd(a.price) }), pctNode(a.change)]), btn("Change", "db-btn-sm db-btn-ghost", function () { step = 1; draw(); })]);
      var inp = el("input", { class: "db-input db-input-lg", id: "f-amt", type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "0", value: amount > 0 ? String(amount) : false });
      var estEl = t("p", "db-est"), warn = t("div", "db-warn"), over = false;
      warn.setAttribute("role", "alert");
      function update() {
        amount = num(inp.value); warn.replaceChildren();
        estEl.textContent = buy ? (amount > 0 && a.price ? "You will receive ≈ " + RK.fmt.qty(amount / a.price) + " " + a.symbol : "Available cash: " + usd(M.cash))
          : (amount > 0 ? "You will receive ≈ " + usd(amount * a.price) : "You hold " + RK.fmt.qty(a.amount) + " " + a.symbol);
        over = false;
        if (buy && amount > M.cash + 1e-9) { over = true; warn.appendChild(el("span", { text: "Not enough cash. You have " + usd(M.cash) + "." })); if (canFund()) warn.appendChild(el("a", { class: "db-btn db-btn-sm", href: "deposit.html?amount=" + Math.max(10, Math.ceil(amount - M.cash)), text: "Add funds" })); }
        if (!buy && amount > a.amount * (1 + 1e-12)) { over = true; warn.appendChild(el("span", { text: "You only hold " + RK.fmt.qty(a.amount) + " " + a.symbol + "." })); }
        fillSum();
      }
      inp.addEventListener("input", update);
      var chips = t("div", "db-chips", (buy ? [25, 100, 250, 500] : [25, 50, 75]).map(function (n) {
        var c = el("button", { type: "button", class: "db-chip", text: buy ? "$" + n : n + "%" });
        c.addEventListener("click", function () { inp.value = buy ? String(n) : String(+(a.amount * n / 100).toPrecision(8)); update(); }); return c;
      }));
      var max = el("button", { type: "button", class: "db-chip", text: "Max" });
      max.addEventListener("click", function () { inp.value = buy ? String(Math.floor(M.cash * 100) / 100) : String(a.amount); update(); });
      chips.appendChild(max);
      var next = el("button", { class: "db-btn db-btn-primary", type: "submit", text: "Review order" });
      var form = el("form", { novalidate: true }, [head, t("div", "db-field", [el("label", { for: "f-amt", text: buy ? "You pay (USD)" : "You sell (" + a.symbol + ")" }), inp]), chips, estEl, warn, next]);
      form.addEventListener("submit", function (e) {
        e.preventDefault(); update(); if (over) return;
        if (!(amount > 0)) { warn.appendChild(el("span", { text: "Enter an amount greater than zero." })); return; }
        if (buy && amount < 1) { warn.appendChild(el("span", { text: "The minimum purchase is $1." })); return; }
        next.disabled = true; next.textContent = "Getting latest price…";
        freshPrices().then(function () { M = model(S.data); step = 3; err = ""; draw(); });
      });
      update();
      return card(buy ? "How much do you want to buy?" : "How much do you want to sell?", null, [form]);
    }
    function viewReview() {
      var a = info(asset);
      if (!a || !(amount > 0)) { step = 1; return viewAsset(); }
      var units = buy ? amount / a.price : amount, total = buy ? amount : amount * a.price, short = buy && total > M.cash + 1e-9;
      var errEl = t("p", "db-msg err", [short ? "Your cash balance is too low for this order." : err]); errEl.setAttribute("role", "alert");
      var go = el("button", { class: "db-btn db-btn-primary", type: "button", text: buy ? "Confirm purchase" : "Confirm sale" }); go.disabled = short;
      go.addEventListener("click", function () {
        if (busy) return; busy = true; go.disabled = true; go.textContent = "Placing order…"; err = "";
        Api.trade({ type: side, assetId: asset, symbol: a.symbol, value: amount, expectedPrice: a.price })
          .then(function (r) { receipt = r.transaction; step = 4; return reload(); })
          .then(function () { busy = false; draw(); })
          .catch(function (e) {
            busy = false;
            if (/price moved/i.test(e.message)) return freshPrices().then(function () { M = model(S.data); err = e.message; draw(); });
            err = e.message; draw();
          });
      });
      var rows = [sumRow("Asset", a.name + " (" + a.symbol + ")"), sumRow("Price per " + a.symbol, usd(a.price)), sumRow(buy ? "You pay" : "You sell", buy ? usd(total) : RK.fmt.qty(units) + " " + a.symbol), sumRow("You receive (est.)", buy ? RK.fmt.qty(units) + " " + a.symbol : usd(total), true), sumRow("Cash after order", usd(buy ? M.cash - total : M.cash + total))];
      var note = "Orders run at the live market price. If it moves more than 1.5% before your order is placed, you will be asked to review it again." + (S.demo ? " Demo mode: this only changes sample data stored in your browser." : "");
      return card("Review your order", null, [t("div", "db-sum", rows), el("p", { class: "db-msg", style: muted + ";margin-top:14px", text: note }), errEl, t("div", "db-actions", [btn("Back", "", function () { step = 2; err = ""; draw(); }), go])]);
    }
    function viewDone() {
      var r = receipt || {}, sym = String(r.symbol || "").toUpperCase();
      var rows = [sumRow("Reference", "TX-" + String(r.id || "").padStart(6, "0")), sumRow("Type", buy ? "Buy" : "Sell"), sumRow("Asset", sym), sumRow("Amount", RK.fmt.qty(num(r.amount)) + " " + sym), sumRow("Price", usd(num(r.price_usd))), sumRow("Total", usd(num(r.total_usd)), true), sumRow("Time", when(r.created_at)), sumRow("Cash balance now", usd(M.cash))];
      var again = btn(buy ? "Buy more" : "Sell more", "", function () { step = 1; asset = null; amount = 0; receipt = null; err = ""; draw(); });
      var c = t("section", "db-card db-success db-step-in", [checkIcon(), el("h2", { text: buy ? "Purchase complete" : "Sale complete" }), el("p", { class: "db-msg", style: muted, text: buy ? "You bought " + RK.fmt.qty(num(r.amount)) + " " + sym + "." : "You sold " + RK.fmt.qty(num(r.amount)) + " " + sym + "." }), t("div", "db-sum", rows),
        t("div", "db-actions", [again, el("a", { class: "db-btn db-btn-primary", href: "dashboard-transactions.html", text: "View transactions" })])]);
      return c;
    }
    function draw() {
      fillSub();
      if (step === 4) { host.replaceChildren(viewDone()); return; }
      var v = step === 1 ? viewAsset() : step === 2 ? viewAmount() : viewReview();
      fillSum(); v.classList.add("db-step-in");
      host.replaceChildren(stepper(), t("div", "db-flow", [v, side_]));
      if (step === 2) { var f = host.querySelector("#f-amt"); if (f) f.focus({ preventScroll: true }); }
    }
    if (pre && info(pre)) { asset = pre; step = 2; var pa = num(qs.get("amount")); if (buy && pa > 0) amount = pa; }
    var sub = el("p", { class: "db-msg", style: muted });
    function fillSub() { sub.textContent = buy ? "Pick an asset, enter an amount and confirm. Cash balance: " + usd(M.cash) : "Sell what you hold and the proceeds go to your USD balance. Cash balance: " + usd(M.cash); }
    main.appendChild(t("div", "", [el("h2", { text: buy ? "Buy crypto" : "Sell crypto", style: "font-size:1.5rem;font-weight:500;letter-spacing:-.02em" }), sub]));
    main.appendChild(host); draw();
  }
  pages.buy = function () { flow("buy"); };
  pages.sell = function () { flow("sell"); };

  /* ---------- Shell + boot ---------- */
  function fillUser() {
    var n = String(S.user.name || "?");
    var a = doc.getElementById("db-avatar"), nm = doc.getElementById("db-uname"), em = doc.getElementById("db-uemail");
    if (a) a.textContent = n.charAt(0).toUpperCase(); if (nm) nm.textContent = n; if (em) em.textContent = S.user.email || "";
    var b = doc.getElementById("db-badge"); if (b) b.hidden = !S.demo;
  }
  /* Admins get a link to the admin panel at the bottom of the sidebar. */
  function addAdminLink() {
    if (!S.user || S.user.role !== "admin") return;
    var nav = doc.querySelector(".db-nav");
    if (nav && !nav.querySelector('a[href="admin.html"]')) {
      var a = el("a", { href: "admin.html" }, [svg("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.75, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, [svg("path", { d: "M12 3 4 6v6c0 4.5 3.2 7.7 8 9 4.8-1.3 8-4.5 8-9V6zM9 12l2 2 4-4" })]), document.createTextNode("Admin")]);
      nav.appendChild(t("span", "db-group", ["Manage"])); nav.appendChild(a);
    }
    /* Same link in the mobile tab bar. */
    var tabs = doc.querySelector(".db-tabbar");
    if (tabs && !tabs.querySelector('a[href="admin.html"]')) {
      var m = el("a", { href: "admin.html" }, [svg("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.75, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, [svg("path", { d: "M12 3 4 6v6c0 4.5 3.2 7.7 8 9 4.8-1.3 8-4.5 8-9V6zM9 12l2 2 4-4" })]), t("span", "", ["Admin"])]);
      tabs.appendChild(m); tabs.classList.add("has-admin");
    }
  }
  function signOut() { Api.logout().then(function () { location.href = S.demo ? "index.html" : "login.html"; }); }
  function refreshAos() {
    if (!aosOn || !window.AOS) return;
    AOS.refreshHard();
    setTimeout(function () { Array.prototype.forEach.call(doc.querySelectorAll("[data-aos]:not(.aos-animate)"), function (n) { if (n.getBoundingClientRect().top < innerHeight) n.classList.add("aos-animate"); }); }, 1500);
  }
  function render(first) {
    aosOn = !!first && !reduce && doc.documentElement.classList.contains("rk-aos");
    return Promise.all([Api.portfolio(), Api.transactions(), Api.watchlist()]).then(function (r) {
      var d = { balances: r[0].balances, txs: r[1].transactions, watch: r[2].ids };
      S.data = d;
      main.replaceChildren();
      pages[page](d, model(d));
      fillUser(); refreshAos();
    }).catch(function (e) {
      main.replaceChildren(empty("Could not load your data: " + (e && e.message ? e.message : "unknown error")));
    });
  }
  function boot() {
    var ready = RK.api(RK.URL.markets100, 90000).then(function (c) { S.coins = c.filter(function (x) { return typeof x.current_price === "number"; }); S.coins.forEach(function (x) { S.byId[x.id] = x; }); }).catch(function () {});
    Api.me().then(function (r) { S.user = r.user; S.testDeposits = !!r.testDeposits; S.features = r.features || {}; addAdminLink(); return ready; }).then(function () { return render(true); });
    Array.prototype.forEach.call(doc.querySelectorAll("[data-signout]"), function (b) { b.addEventListener("click", signOut); });
  }
  boot();
})();
