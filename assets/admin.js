/* Bullvest Globals admin panel. Vanilla JS on top of site.js, same approach as dashboard.js.
   Talks to ONE endpoint: /api/admin (see api/admin.js). With no backend reachable it runs against
   a clearly-labelled sandbox in localStorage (fake users, requests and wallets) so every screen can be tried. */
(function () {
  "use strict";
  var RK = window.RK, doc = document;
  if (!RK) return;
  var el = RK.el, main = doc.getElementById("db-main");
  var S = { demo: false, me: null, coins: [], byId: {}, pending: 0 };
  var PER = 20;

  /* ---------- helpers ---------- */
  var usdFmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  var usd = function (n) { return usdFmt.format(isFinite(n) ? n : 0); };
  var num = function (v) { var n = parseFloat(v); return isFinite(n) ? n : 0; };
  var t = function (tag, cls, kids) { return el(tag, cls ? { class: cls } : {}, kids); };
  var qty = function (n) { return RK.fmt.qty(num(n)); };
  var NS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs, kids) { var e = doc.createElementNS(NS, tag); for (var k in attrs || {}) e.setAttribute(k, attrs[k]); (kids || []).forEach(function (c) { e.appendChild(c); }); return e; }
  function when(iso) { var d = new Date(iso); return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + ", " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); }
  function ago(iso) { var m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 6e4)); return m < 60 ? m + "m" : m < 1440 ? Math.round(m / 60) + "h" : Math.round(m / 1440) + "d"; }
  function toast(msg, bad) { var n = t("div", "db-toast", [msg]); n.setAttribute("role", "status"); if (bad) n.style.background = "var(--rk-neg)"; doc.body.appendChild(n); setTimeout(function () { n.remove(); }, 3200); }
  function btn(label, cls, fn) { var b = el("button", { class: "db-btn " + (cls || ""), type: "button", text: label }); if (fn) b.addEventListener("click", fn); return b; }
  function link(label, fn) { var b = el("button", { class: "ad-link", type: "button", text: label }); b.addEventListener("click", fn); return b; }
  function pill(text, cls) { return el("span", { class: "db-pill " + (cls || ""), text: text }); }
  function empty(msg) { return t("div", "db-empty", [el("p", { text: msg })]); }
  function card(title, right, kids, cls) { return t("section", "db-card" + (cls ? " " + cls : ""), [title || right ? t("div", "db-card-head", [el("h2", { text: title || "" }), right || null]) : null].concat(kids || [])); }
  function td(c, right) { var x = el("td", right ? { class: "r" } : {}); (Array.isArray(c) ? c : [c]).forEach(function (k) { if (k == null) return; x.appendChild(typeof k === "object" ? k : doc.createTextNode(String(k))); }); return x; }
  function table(head, rows) {
    var tr = el("tr", {}, head.map(function (h) { var r = h.charAt(0) === ">"; return el("th", r ? { class: "r", text: h.slice(1) } : { text: h }); }));
    return t("div", "db-tablewrap", [el("table", { class: "db-table" }, [el("thead", {}, [tr]), el("tbody", {}, rows)])]);
  }
  function userCell(name, email, id) {
    var b = el("b"); if (id) b.appendChild(link(name || email, function () { location.hash = "#user/" + id; })); else b.textContent = name || email;
    return t("div", "ad-user", [b, el("span", { text: email })]);
  }
  function seg(opts, cur, fn) {
    var box = t("div", "db-seg");
    opts.forEach(function (o) { var b = el("button", { type: "button", "aria-pressed": o[0] === cur ? "true" : "false", text: o[1] }); b.addEventListener("click", function () { fn(o[0]); }); box.appendChild(b); });
    return box;
  }
  function pager(p, total, per, go) {
    var pages = Math.max(1, Math.ceil(total / per)), prev = btn("Previous", "db-btn-sm", function () { go(p - 1); }), next = btn("Next", "db-btn-sm", function () { go(p + 1); });
    prev.disabled = p <= 0; next.disabled = p + 1 >= pages;
    var acts = t("div", "db-actions", [prev, next]); acts.style.marginTop = "0";
    return t("div", "db-pager", [el("span", { text: total + (total === 1 ? " result" : " results") + " · page " + (p + 1) + " of " + pages }), acts]);
  }
  function typePill(x) { return pill(String(x).replace("_", " "), x); }
  function statusPill(x) { return pill(x, "st-" + x); }
  function details(x) { return x.reference || (x.method ? x.method : ""); }
  function clip(s, cls) { return el("span", { class: "ad-clip " + (cls || ""), title: s || false, text: s || "-" }); }
  function fail(e) { return empty((e && e.message) || "Something went wrong."); }
  function price(id) { var c = S.byId[id]; return c ? c.current_price : 0; }

  /* Used when the live market list cannot be loaded (rate limit, blocked network, offline), so asset pickers are never empty. */
  var FALLBACK_COINS = [["bitcoin", "BTC", "Bitcoin"], ["ethereum", "ETH", "Ethereum"], ["tether", "USDT", "Tether"], ["usd-coin", "USDC", "USDC"], ["binancecoin", "BNB", "BNB"], ["solana", "SOL", "Solana"], ["ripple", "XRP", "XRP"], ["dogecoin", "DOGE", "Dogecoin"], ["cardano", "ADA", "Cardano"], ["tron", "TRX", "TRON"], ["litecoin", "LTC", "Litecoin"], ["chainlink", "LINK", "Chainlink"], ["polkadot", "DOT", "Polkadot"], ["avalanche-2", "AVAX", "Avalanche"], ["matic-network", "MATIC", "Polygon"], ["stellar", "XLM", "Stellar"], ["bitcoin-cash", "BCH", "Bitcoin Cash"], ["shiba-inu", "SHIB", "Shiba Inu"], ["the-open-network", "TON", "Toncoin"]].map(function (x) { return { id: x[0], symbol: x[1].toLowerCase(), name: x[2] }; });
  var NETS = { bitcoin: "Bitcoin", ethereum: "Ethereum (ERC-20)", solana: "Solana", ripple: "XRP Ledger", dogecoin: "Dogecoin", cardano: "Cardano", litecoin: "Litecoin", tron: "TRON", tether: "Ethereum (ERC-20)", "usd-coin": "Ethereum (ERC-20)" };
  /* Same rule as api/_lib/validate.js. DEMO- addresses are only accepted in the sandbox. */
  function validAddr(id, a) {
    if (S.demo && /^DEMO-[A-Za-z0-9-]{8,}$/.test(a)) return true;
    if (!/^[A-Za-z0-9:_.-]{14,120}$/.test(a)) return false;
    if (id === "ethereum") return /^0x[a-fA-F0-9]{40}$/.test(a);
    if (id === "bitcoin") return /^(bc1[a-z0-9]{20,90}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(a);
    return true;
  }

  /* ---------- modal ---------- */
  function modal(title, body, actions) {
    var d = el("dialog", { class: "db-modal ad-modal" }), x = el("button", { class: "db-x", type: "button", "aria-label": "Close", text: "×" });
    var form = el("form", { novalidate: true }, [t("header", "", [el("h2", { text: title }), x]), body, t("div", "ad-modal-actions", actions(function () { close(); }))]);
    function close() { try { d.close(); } catch (e) {} d.remove(); }
    x.addEventListener("click", close); d.addEventListener("cancel", function () { d.remove(); }); form.addEventListener("submit", function (e) { e.preventDefault(); });
    d.appendChild(form); doc.body.appendChild(d);
    if (d.showModal) d.showModal(); else d.setAttribute("open", "");
    return { close: close, el: d };
  }
  function field(id, label, input) { return t("div", "db-field", [el("label", { for: id, text: label }), input]); }
  function input(id, type, val, ph) { return el("input", { class: "db-input", id: id, type: type || "text", value: val == null || val === "" ? false : String(val), placeholder: ph || false, autocomplete: "off" }); }
  function area(id, ph) { return el("textarea", { class: "db-input", id: id, placeholder: ph || false }); }
  function errLine() { var e = t("p", "db-msg err"); e.setAttribute("role", "alert"); return e; }

  /* ---------- API ---------- */
  var NOBACKEND = { nobackend: true };
  function rawFetch(method, r, params) {
    var url = "/api/admin", opts = { method: method, credentials: "same-origin", headers: {} };
    if (method === "GET") { var q = new URLSearchParams({ r: r }); Object.keys(params || {}).forEach(function (k) { if (params[k] !== undefined && params[k] !== null && params[k] !== "") q.set(k, params[k]); }); url += "?" + q; }
    else { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(Object.assign({ r: r }, params || {})); }
    return fetch(url, opts).then(function (res) {
      if (res.status === 404 && !/json/.test(res.headers.get("content-type") || "")) throw NOBACKEND;
      if (res.status === 401) { location.href = "login.html?next=admin.html"; throw new Error("Signed out."); }
      if (!/json/.test(res.headers.get("content-type") || "")) throw NOBACKEND;
      return res.json().catch(function () { return {}; }).then(function (j) { if (!res.ok) throw new Error(j.error || "Something went wrong."); return j; });
    });
  }
  function call(method, r, params) {
    if (S.demo) return new Promise(function (ok, no) { try { ok(Demo[r](params || {})); } catch (e) { no(e); } });
    return rawFetch(method, r, params);
  }
  var get = function (r, p) { return call("GET", r, p); };
  var post = function (r, p) { return call("POST", r, p); };

  /* ---------- Sandbox backend (localStorage). Mirrors api/admin.js route by route. ---------- */
  var AKEY = "rk:admin:v1", WKEY = "rk:demo:wallets";
  function aseed() {
    var now = Date.now(), day = 864e5, iso = function (ago) { return new Date(now - ago * day).toISOString(); };
    var users = [
      ["Amaka Obi", "amaka.obi@example.com", 1840, { bitcoin: ["BTC", 0.04], ethereum: ["ETH", 1.1] }, 40],
      ["Tunde Bello", "tunde.bello@example.com", 5200, { solana: ["SOL", 35] }, 33],
      ["Chioma Eze", "chioma.eze@example.com", 320, {}, 27],
      ["Ibrahim Musa", "ibrahim.musa@example.com", 12750, { bitcoin: ["BTC", 0.22], ripple: ["XRP", 4000] }, 21],
      ["Ngozi Okafor", "ngozi.okafor@example.com", 90, { ethereum: ["ETH", 0.6] }, 12],
      ["David Adeyemi", "david.adeyemi@example.com", 2400, {}, 9],
      ["Fatima Yusuf", "fatima.yusuf@example.com", 760, { bitcoin: ["BTC", 0.01] }, 4],
      ["Emeka Nwosu", "emeka.nwosu@example.com", 3100, {}, 2]
    ].map(function (u, i) {
      var b = { usd: { symbol: "USD", amount: u[2] } }; Object.keys(u[3]).forEach(function (k) { b[k] = { symbol: u[3][k][0], amount: u[3][k][1] }; });
      return { id: "u" + (i + 1), name: u[0], email: u[1], role: "user", status: i === 5 ? "suspended" : "active", created_at: iso(u[4]), balances: b };
    });
    users.push({ id: "admin-demo", name: "You (admin)", email: "admin@bullvestglobals.test", role: "admin", status: "active", created_at: iso(60), balances: { usd: { symbol: "USD", amount: 0 } } });
    var tx = [], id = 1;
    function T(u, type, asset, sym, amt, px, status, method, ref, ago, note) {
      var total = asset === "usd" ? amt : amt * px;
      tx.push({ id: id++, user_id: "u" + u, type: type, asset_id: asset, symbol: sym, amount: amt, price_usd: px, total_usd: +total.toFixed(2), status: status, method: method || null, reference: ref || null, created_at: iso(ago), reviewed_at: status === "pending" ? null : iso(Math.max(0, ago - 0.1)), review_note: note || null });
    }
    // completed history, spread over two weeks so the chart has something to show
    [[13, 1, 800], [12, 4, 5000], [11, 2, 1500], [9, 5, 300], [8, 1, 1200], [7, 4, 8000], [6, 7, 600], [5, 2, 2200], [4, 3, 450], [3, 8, 3100], [2, 4, 4000], [1, 7, 400]].forEach(function (x) { T(x[1], "deposit", "usd", "USD", x[2], 1, "completed", "card", "Visa \u2022\u2022\u2022\u2022 4242", x[0]); });
    [[10, 4, 1500], [7, 2, 900], [4, 1, 350], [2, 4, 2000]].forEach(function (x) { T(x[1], "withdraw", "usd", "USD", x[2], 1, "completed", "bank", "Chase \u2022\u2022\u2022\u2022 6789", x[0]); });
    T(4, "buy", "bitcoin", "BTC", 0.22, 61000, "completed", null, null, 9); T(2, "buy", "solana", "SOL", 35, 142, "completed", null, null, 6); T(1, "buy", "ethereum", "ETH", 1.1, 2900, "completed", null, null, 5);
    T(3, "deposit", "usd", "USD", 600, 1, "rejected", "card", "Mastercard \u2022\u2022\u2022\u2022 5521", 6, "Card was declined by the issuer");
    // waiting for a decision
    T(1, "deposit", "usd", "USD", 500, 1, "pending", "card", "Visa \u2022\u2022\u2022\u2022 4242", 0.08);
    T(2, "deposit", "bitcoin", "BTC", 0.02, 60000, "pending", "crypto", "txid 3f9a1c7d52e8b04a6d1f \u00b7 to Bitcoin DEMO-BTC-7f3a9c21d4e8b05a6c1f", 0.15);
    T(3, "deposit", "usd", "USD", 1500, 1, "pending", "card", "Mastercard \u2022\u2022\u2022\u2022 5521", 0.3);
    T(4, "deposit", "ethereum", "ETH", 1.2, 3000, "pending", "crypto", "to Ethereum (ERC-20) DEMO-ETH-2b81e04c9a7d35f6e0b2", 0.6);
    T(5, "deposit", "usd", "USD", 250, 1, "pending", "card", "Visa \u2022\u2022\u2022\u2022 1881", 1.1);
    T(7, "withdraw", "usd", "USD", 800, 1, "pending", "bank", "Chase \u2022\u2022\u2022\u2022 6789", 0.2);
    T(8, "withdraw", "usd", "USD", 2500, 1, "pending", "wire", "Barclays \u2022\u2022\u2022\u2022 8819", 0.5);
    T(1, "withdraw", "ethereum", "ETH", 0.5, 3000, "pending", "crypto", "0x71C7656EC7ab88b098defB751B7401B5f6d8976F", 0.9);
    tx.sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); });
    var d = {
      users: users, tx: tx, nextTx: id, nextAudit: 3,
      settings: { depositApproval: "manual", withdrawApproval: "manual", autoBelow: 0, depositsEnabled: true, withdrawalsEnabled: true, tradingEnabled: true, registrationsEnabled: true, investEnabled: true },
      audit: [{ id: 2, admin_email: "admin@bullvestglobals.test", action: "settings.update", target_type: "settings", target_id: null, detail: "deposit_approval=manual, withdraw_approval=manual", created_at: iso(3) }, { id: 1, admin_email: "admin@bullvestglobals.test", action: "wallet.add", target_type: "wallet", target_id: "1", detail: "BTC Bitcoin DEMO-BTC-7f3a9c21d4e8b05a6c1f", created_at: iso(3) }]
    };
    asave(d); return d;
  }
  function aload() { try { var d = JSON.parse(localStorage.getItem(AKEY)); if (d && d.users) return d; } catch (e) {} return aseed(); }
  function asave(d) { try { localStorage.setItem(AKEY, JSON.stringify(d)); } catch (e) {} }
  function wload() {
    try { var w = JSON.parse(localStorage.getItem(WKEY)); if (Array.isArray(w)) return w; } catch (e) {}
    var iso = new Date().toISOString();
    var w2 = [["bitcoin", "BTC", "Bitcoin", "DEMO-BTC-7f3a9c21d4e8b05a6c1f", ""], ["ethereum", "ETH", "Ethereum (ERC-20)", "DEMO-ETH-2b81e04c9a7d35f6e0b2", ""], ["solana", "SOL", "Solana", "DEMO-SOL-c40d1f98a3e27b6504ad", ""], ["ripple", "XRP", "XRP Ledger", "DEMO-XRP-91e5a7c3d20b48f6a1c9", "104529"], ["tether", "USDT", "Ethereum (ERC-20)", "DEMO-USDT-5d2c8e41b9f07a3c6e18", ""]]
      .map(function (x, i) { return { id: i + 1, asset_id: x[0], symbol: x[1], network: x[2], address: x[3], memo: x[4], label: "Demo wallet", active: true, created_at: iso, updated_at: iso }; });
    wsave(w2); return w2;
  }
  function wsave(w) { try { localStorage.setItem(WKEY, JSON.stringify(w)); } catch (e) {} }
  /* Bot catalogue shared with bots.html in demo mode. */
  function bload() {
    try { var b = JSON.parse(localStorage.getItem("rk:demo:bots")); if (Array.isArray(b)) return b; } catch (e) {}
    var iso = new Date().toISOString();
    var b2 = [["Gold Scalper", "Fast scalping on gold during the London and New York sessions.", 149, [["Platform", "MetaTrader 5"], ["Instruments", "XAUUSD"], ["Timeframe", "M5"], ["Min. deposit", "$300"]]], ["Trend Rider", "Follows strong daily trends on major forex pairs with a tight stop.", 249, [["Platform", "MetaTrader 5"], ["Instruments", "EURUSD, GBPUSD, USDJPY"], ["Timeframe", "H4"], ["Risk per trade", "1%"]]], ["Grid Master", "Places a grid of orders around price and closes in small profit.", 399, [["Platform", "MetaTrader 4"], ["Instruments", "Any forex pair"], ["Timeframe", "M15"], ["Min. deposit", "$1000"]]], ["Crypto Swing", "Swing trades the top coins using momentum and volume filters.", 599, [["Platform", "Binance API"], ["Instruments", "BTC, ETH, SOL"], ["Timeframe", "H1"], ["Support", "Setup guide"]]]]
      .map(function (x, i) { return { id: i + 1, name: x[0], description: x[1], price_usd: x[2], specs: x[3].map(function (s) { return { label: s[0], value: s[1] }; }), delivery: "Download link and setup steps appear here after purchase.", active: true, created_at: iso, updated_at: iso }; });
    bsave(b2); return b2;
  }
  function bsave(b) { try { localStorage.setItem("rk:demo:bots", JSON.stringify(b)); } catch (e) {} }
  var safe = function (s, n) { return String(s == null ? "" : s).replace(/[^A-Za-z0-9 .,&'()@:/_#+-]/g, "").trim().slice(0, n); };
  function pageOf(rows, b) { var p = Math.max(0, Math.floor(num(b.page))); return { rows: rows.slice(p * PER, p * PER + PER), page: p, per: PER, total: rows.length }; }
  function uBy(d, id) { return d.users.filter(function (u) { return u.id === id; })[0]; }
  function txView(d, x) { var u = uBy(d, x.user_id) || {}; return Object.assign({}, x, { user_email: u.email, user_name: u.name }); }
  function bal(u, id, sym) { return u.balances[id] || (u.balances[id] = { symbol: sym, amount: 0 }); }
  function log(d, action, type, target, detail) { d.audit.unshift({ id: d.nextAudit++, admin_email: S.me.email, action: action, target_type: type, target_id: target == null ? null : String(target), detail: detail || null, created_at: new Date().toISOString() }); }
  function match(q, vals) { q = String(q || "").trim().toLowerCase(); return !q || vals.some(function (v) { return String(v || "").toLowerCase().indexOf(q) > -1; }); }

  var Demo = {
    overview: function () {
      var d = aload(), now = Date.now(), day = 864e5, sum = function (a) { return a.reduce(function (s, x) { return s + x.total_usd; }, 0); };
      var pend = function (type) { var r = d.tx.filter(function (x) { return x.status === "pending" && x.type === type; }); return { n: r.length, usd: sum(r) }; };
      var done = function (type, days) { return sum(d.tx.filter(function (x) { return x.status === "completed" && x.type === type && now - new Date(x.created_at) < days * day; })); };
      var daily = {}; d.tx.forEach(function (x) { if (x.status !== "completed" || (x.type !== "deposit" && x.type !== "withdraw") || now - new Date(x.created_at) > 14 * day) return; var k = x.created_at.slice(0, 10), o = daily[k] || (daily[k] = { day: k, deposits: 0, withdrawals: 0 }); o[x.type === "deposit" ? "deposits" : "withdrawals"] += x.total_usd; });
      var hold = {}; d.users.forEach(function (u) { Object.keys(u.balances).forEach(function (k) { var b = u.balances[k]; if (b.amount > 0) { var h = hold[k] || (hold[k] = { asset_id: k, symbol: b.symbol, amount: 0, holders: 0 }); h.amount += b.amount; h.holders++; } }); });
      return {
        stats: { users: d.users.length, newUsers7d: d.users.filter(function (u) { return now - new Date(u.created_at) < 7 * day; }).length, suspended: d.users.filter(function (u) { return u.status === "suspended"; }).length,
          pendingDeposits: pend("deposit"), pendingWithdrawals: pend("withdraw"), volume30d: { deposits: done("deposit", 30), withdrawals: done("withdraw", 30), trades: done("buy", 30) + done("sell", 30) } },
        daily: Object.keys(daily).sort().map(function (k) { return daily[k]; }),
        holdings: Object.keys(hold).map(function (k) { return hold[k]; }),
        pending: d.tx.filter(function (x) { return x.status === "pending"; }).sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at); }).slice(0, 8).map(function (x) { return txView(d, x); }),
        signups: d.users.slice().sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); }).slice(0, 5),
        audit: d.audit.slice(0, 6)
      };
    },
    users: function (b) {
      var d = aload(), rows = d.users.filter(function (u) { return match(b.q, [u.name, u.email]) && (!b.status || u.status === b.status) && (!b.role || u.role === b.role); })
        .sort(function (a, c) { return new Date(c.created_at) - new Date(a.created_at); })
        .map(function (u) { return { id: u.id, name: u.name, email: u.email, role: u.role, status: u.status, created_at: u.created_at, usd: u.balances.usd ? u.balances.usd.amount : 0, tx_count: d.tx.filter(function (x) { return x.user_id === u.id; }).length }; });
      var p = pageOf(rows, b); return { users: p.rows, total: p.total, page: p.page, per: p.per };
    },
    user: function (b) {
      var d = aload(), u = uBy(d, b.id); if (!u) throw new Error("User not found.");
      return { user: { id: u.id, name: u.name, email: u.email, role: u.role, status: u.status, created_at: u.created_at },
        balances: Object.keys(u.balances).filter(function (k) { return u.balances[k].amount > 0; }).map(function (k) { return { asset_id: k, symbol: u.balances[k].symbol, amount: u.balances[k].amount }; }),
        transactions: d.tx.filter(function (x) { return x.user_id === u.id; }).slice(0, 100).map(function (x) { return txView(d, x); }),
        audit: d.audit.filter(function (a) { return a.target_type === "user" && a.target_id === u.id; }).slice(0, 20) };
    },
    transactions: function (b) {
      var d = aload(), rows = d.tx.filter(function (x) { var u = uBy(d, x.user_id) || {}; return (!b.type || x.type === b.type) && (!b.status || x.status === b.status) && (!b.userId || x.user_id === b.userId) && match(b.q, [u.email, u.name, x.symbol, x.reference]); }).map(function (x) { return txView(d, x); });
      if (b.order === "oldest") rows.reverse();
      var p = pageOf(rows, b); return { transactions: p.rows, total: p.total, page: p.page, per: p.per };
    },
    bots: function () {
      var own = JSON.parse(localStorage.getItem("rk:demo:botsowned") || "[]");
      return { bots: bload().slice().sort(function (a, b) { return (b.active - a.active) || b.id - a.id; }).map(function (x) { var s = own.filter(function (o) { return o.bot_id === x.id; }); return Object.assign({}, x, { sales: s.length, revenue: s.reduce(function (t, o) { return t + o.paid_usd; }, 0) }); }) };
    },
    wallets: function () { return { wallets: wload().slice().sort(function (a, b) { return a.symbol.localeCompare(b.symbol) || a.id - b.id; }) }; },
    settings: function () { return { settings: aload().settings }; },
    audit: function (b) { var d = aload(), p = pageOf(d.audit, b); return { entries: p.rows, total: p.total, page: p.page, per: p.per }; },

    "tx.review": function (b) {
      var d = aload(), x = d.tx.filter(function (y) { return y.id === Number(b.id) && (y.type === "deposit" || y.type === "withdraw"); })[0], note = safe(b.note, 200);
      if (!x) throw new Error("Transaction not found.");
      if (x.status !== "pending") throw new Error("This request was already " + x.status + ".");
      if (b.decision === "reject" && note.length < 3) throw new Error("Add a short reason so the decision is on record.");
      var u = uBy(d, x.user_id), credited = x.total_usd;
      if (x.type === "deposit" && b.decision === "approve") {
        if (b.creditUsd !== undefined && b.creditUsd !== null && b.creditUsd !== "") {
          credited = num(b.creditUsd); if (!(credited > 0)) throw new Error("Enter a valid amount to credit.");
          if (!note) throw new Error("Add a note explaining why a different amount was credited.");
        }
        bal(u, "usd", "USD").amount += credited; x.total_usd = +credited.toFixed(2); if (x.asset_id === "usd") x.amount = x.total_usd;
      }
      if (x.type === "withdraw" && b.decision === "reject") bal(u, x.asset_id, x.symbol).amount += x.amount;
      x.status = b.decision === "approve" ? "completed" : "rejected"; x.reviewed_at = new Date().toISOString(); x.review_note = note || null;
      log(d, x.type + "." + b.decision, "transaction", x.id, x.symbol + " " + x.type + " of $" + credited.toFixed(2) + " for " + u.email + (note ? " - " + note : ""));
      asave(d); return { ok: true, transaction: txView(d, x) };
    },
    "user.status": function (b) {
      var d = aload(), u = uBy(d, b.id); if (!u) throw new Error("User not found.");
      if (u.id === S.me.id) throw new Error("You cannot change your own account status.");
      if (b.status === "suspended" && u.role === "admin") throw new Error("Remove admin access before suspending this account.");
      u.status = b.status === "suspended" ? "suspended" : "active";
      log(d, u.status === "suspended" ? "user.suspend" : "user.activate", "user", u.id, u.email + (b.note ? " - " + safe(b.note, 200) : "")); asave(d); return { ok: true };
    },
    "user.role": function (b) {
      var d = aload(), u = uBy(d, b.id); if (!u) throw new Error("User not found.");
      if (u.id === S.me.id) throw new Error("You cannot change your own role.");
      if (b.role === "admin" && u.status === "suspended") throw new Error("Activate this account before making it an admin.");
      u.role = b.role === "admin" ? "admin" : "user"; log(d, u.role === "admin" ? "user.promote" : "user.demote", "user", u.id, u.email); asave(d); return { ok: true };
    },
    "user.adjust": function (b) {
      var d = aload(), u = uBy(d, b.id), v = num(b.value), note = safe(b.note, 200), id = String(b.assetId || "").toLowerCase(), isUsd = id === "usd";
      if (!u) throw new Error("User not found.");
      if (!(v > 0)) throw new Error("Enter a valid amount."); if (note.length < 3) throw new Error("A note is required for balance adjustments.");
      var px = isUsd ? 1 : price(id); if (!px) throw new Error("Price unavailable right now. Try again.");
      var sym = isUsd ? "USD" : String(b.symbol || "").toUpperCase(), sign = b.direction === "credit" ? 1 : -1, held = bal(u, id, sym).amount;
      if (sign < 0 && held < v) throw new Error("This user only has " + qty(held) + " " + sym + ".");
      u.balances[id].amount = Math.max(0, held + sign * v);
      d.tx.unshift({ id: d.nextTx++, user_id: u.id, type: "adjustment", asset_id: id, symbol: sym, amount: sign * v, price_usd: px, total_usd: +(sign * v * px).toFixed(2), status: "completed", method: null, reference: note, created_at: new Date().toISOString(), reviewed_at: new Date().toISOString(), review_note: note });
      log(d, "balance." + b.direction, "user", u.id, qty(v) + " " + sym + " - " + note); asave(d); return { ok: true };
    },
    "wallet.save": function (b) {
      var w = wload(), id = b.id ? Number(b.id) : 0, asset = String(b.assetId || "").toLowerCase(), sym = String(b.symbol || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
      var row = { asset_id: asset, symbol: sym, network: safe(b.network, 40), address: String(b.address || "").trim(), memo: safe(b.memo, 64), label: safe(b.label, 60), active: !(b.active === false || b.active === "false"), updated_at: new Date().toISOString() };
      if (!asset || asset === "usd" || !sym) throw new Error("Choose an asset.");
      if (!validAddr(asset, row.address)) throw new Error("That address does not look valid for this asset.");
      if (w.some(function (x) { return x.id !== id && x.asset_id === asset && x.network === row.network && x.address === row.address; })) throw new Error("That address is already listed for this asset and network.");
      var d = aload();
      if (id) { var cur = w.filter(function (x) { return x.id === id; })[0]; if (!cur) throw new Error("Address not found."); Object.assign(cur, row); log(d, "wallet.update", "wallet", id, sym + " " + row.network + " " + row.address); }
      else { id = w.reduce(function (m, x) { return Math.max(m, x.id); }, 0) + 1; w.push(Object.assign({ id: id, created_at: row.updated_at }, row)); log(d, "wallet.add", "wallet", id, sym + " " + row.network + " " + row.address); }
      wsave(w); asave(d); return { ok: true, id: id };
    },
    "wallet.toggle": function (b) { var w = wload(), x = w.filter(function (y) { return y.id === Number(b.id); })[0], d = aload(); if (!x) throw new Error("Address not found."); x.active = b.active === true || b.active === "true"; log(d, x.active ? "wallet.enable" : "wallet.disable", "wallet", x.id, x.symbol + " " + x.network + " " + x.address); wsave(w); asave(d); return { ok: true }; },
    "wallet.delete": function (b) { var w = wload(), x = w.filter(function (y) { return y.id === Number(b.id); })[0], d = aload(); if (!x) throw new Error("Address not found."); log(d, "wallet.delete", "wallet", x.id, x.symbol + " " + x.network + " " + x.address); wsave(w.filter(function (y) { return y !== x; })); asave(d); return { ok: true }; },
    "bot.save": function (b) {
      var free = function (v, n) { return String(v == null ? "" : v).replace(/[<>\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n); }, safe = free;
      var list = bload(), d = aload(), name = safe(b.name, 80), price = num(b.priceUsd);
      if (name.length < 2) throw new Error("Give the bot a name.");
      if (!(price >= 0) || price > 1e7) throw new Error("Enter a valid price in USD (0 or more).");
      var specs = (b.specs || []).slice(0, 12).map(function (x) { return { label: safe(x.label, 40), value: safe(x.value, 80) }; }).filter(function (x) { return x.label && x.value; });
      var iso = new Date().toISOString(), row = b.id ? list.filter(function (x) { return x.id === Number(b.id); })[0] : null;
      if (b.id && !row) throw new Error("Bot not found.");
      if (!row) { row = { id: list.reduce(function (m, x) { return Math.max(m, x.id); }, 0) + 1, created_at: iso }; list.push(row); }
      Object.assign(row, { name: name, description: safe(b.description, 400), price_usd: price, specs: specs, delivery: String(b.delivery || "").trim().slice(0, 1000), active: !(b.active === false || b.active === "false"), updated_at: iso });
      log(d, b.id ? "bot.update" : "bot.add", "bot", row.id, name + " at $" + price.toFixed(2)); bsave(list); asave(d); return { ok: true, id: row.id };
    },
    "bot.toggle": function (b) { var list = bload(), x = list.filter(function (y) { return y.id === Number(b.id); })[0], d = aload(); if (!x) throw new Error("Bot not found."); x.active = b.active === true || b.active === "true"; log(d, x.active ? "bot.show" : "bot.hide", "bot", x.id, x.name); bsave(list); asave(d); return { ok: true }; },
    "bot.delete": function (b) {
      var list = bload(), x = list.filter(function (y) { return y.id === Number(b.id); })[0], d = aload(), own = JSON.parse(localStorage.getItem("rk:demo:botsowned") || "[]");
      if (!x) throw new Error("Bot not found.");
      if (own.some(function (o) { return o.bot_id === x.id; })) throw new Error("This bot has been bought, so it cannot be deleted. Hide it instead and buyers keep access.");
      log(d, "bot.delete", "bot", x.id, x.name); bsave(list.filter(function (y) { return y !== x; })); asave(d); return { ok: true };
    },
    "settings.save": function (b) {
      var d = aload(), s = b.settings || {}, o = d.settings, ch = [];
      if (s.depositApproval !== undefined) { if (["manual", "auto"].indexOf(s.depositApproval) < 0) throw new Error("Invalid deposit approval mode."); o.depositApproval = s.depositApproval; ch.push("deposit_approval=" + s.depositApproval); }
      if (s.withdrawApproval !== undefined) { if (["manual", "auto"].indexOf(s.withdrawApproval) < 0) throw new Error("Invalid withdrawal approval mode."); o.withdrawApproval = s.withdrawApproval; ch.push("withdraw_approval=" + s.withdrawApproval); }
      if (s.autoBelow !== undefined) { var n = num(s.autoBelow); if (n < 0 || n > 1e9) throw new Error("Enter a valid auto-approve amount."); o.autoBelow = n; ch.push("auto_approve_below=" + n); }
      ["depositsEnabled", "withdrawalsEnabled", "tradingEnabled", "registrationsEnabled", "investEnabled"].forEach(function (k) { if (s[k] !== undefined) { o[k] = s[k] === true || s[k] === "true"; ch.push(k + "=" + o[k]); } });
      if (!ch.length) throw new Error("Nothing to save.");
      log(d, "settings.update", "settings", null, ch.join(", ")); asave(d); return { ok: true, settings: o };
    }
  };

  /* ---------- shared pieces ---------- */
  var METHOD = { card: "Card", crypto: "Crypto transfer", bank: "Bank transfer (ACH)", wire: "Wire transfer" };
  function amountCell(x) {
    if (x.asset_id === "usd") return el("b", { text: usd(num(x.total_usd)) });
    var a = num(x.amount);
    return t("div", "ad-user", [el("b", { text: (a < 0 ? "-" : "") + qty(Math.abs(a)) + " " + String(x.symbol).toUpperCase() }), el("span", { text: "≈ " + usd(num(x.total_usd)) })]);
  }
  function refreshBadge() {
    return get("transactions", { status: "pending" }).then(function (r) {
      S.pending = r.total; var b = doc.getElementById("ad-count"); if (b) { b.hidden = !r.total; b.textContent = r.total; }
    }).catch(function () {});
  }

  /* Approve or reject one deposit or withdrawal. The same dialog is used from every screen. */
  function reviewModal(x, done) {
    var dep = x.type === "deposit", crypto = x.method === "crypto", total = num(x.total_usd);
    var credit = dep ? input("rv-credit", "text", total.toFixed(2)) : null, note = area("rv-note", dep ? "Required if you reject or change the amount" : "Required if you reject"), err = errLine();
    var rows = [["Request", "#" + x.id], ["User", x.user_name + " (" + x.user_email + ")"], ["Type", dep ? "Deposit" : "Withdrawal"], ["Method", METHOD[x.method] || x.method || "-"]];
    rows.push([crypto ? "Crypto amount" : "Amount", crypto ? qty(x.amount) + " " + String(x.symbol).toUpperCase() : usd(total)]);
    if (crypto) rows.push(["Value when requested", usd(total)]);
    rows.push([dep ? "Details" : (crypto ? "Send to" : "Payout to"), x.reference || "-"], ["Requested", when(x.created_at)]);
    var sum = t("div", "db-sum", rows.map(function (r) { var b = el("b", { text: r[1] }); if (/^(Details|Send to)$/.test(r[0])) { b.className = "ad-mono"; b.style.wordBreak = "break-all"; } return t("div", "db-sum-row", [el("span", { text: r[0] }), b]); }));
    var tip = dep ? (crypto ? "Check the transaction on the blockchain first: the amount, the network, and that it arrived at your address. Approving converts it to USD and credits the user. You can credit a different amount if less arrived."
      : "Approving adds the amount to the user's USD balance.")
      : "The amount is already held from the user's balance. Approve once the money has been sent. Rejecting gives it back to them.";
    var kids = [sum, el("p", { class: "ad-sub", text: tip })];
    if (dep) kids.push(field("rv-credit", "Amount to credit (USD)", credit));
    kids.push(field("rv-note", "Note to the user and the log", note), err);
    var buttons = [];
    modal((dep ? "Review deposit #" : "Review withdrawal #") + x.id, t("div", "db-form", kids), function (close) {
      function go(decision) {
        err.textContent = ""; var p = { id: x.id, decision: decision, note: note.value.trim() };
        if (dep && decision === "approve") { var c = num(credit.value); if (!(c > 0)) { err.textContent = "Enter a valid amount to credit."; return; } if (Math.abs(c - total) > 0.004) { p.creditUsd = c; if (!p.note) { err.textContent = "Add a note explaining why a different amount is credited."; return; } } }
        if (decision === "reject" && p.note.length < 3) { err.textContent = "Add a short reason so the decision is on record."; return; }
        buttons.forEach(function (b) { b.disabled = true; });
        post("tx.review", p).then(function () { toast(decision === "approve" ? "Approved" : "Rejected"); close(); refreshBadge(); done(); })
          .catch(function (e) { err.textContent = e.message; buttons.forEach(function (b) { b.disabled = false; }); });
      }
      var rej = btn("Reject", "db-btn-danger", function () { go("reject"); }), ok = btn("Approve", "db-btn-primary", function () { go("approve"); });
      buttons = [rej, ok]; return [btn("Cancel", "db-btn-ghost", close), rej, ok];
    });
  }
  function reviewBtn(x, done) { return x.status === "pending" && (x.type === "deposit" || x.type === "withdraw") ? btn("Review", "db-btn-sm db-btn-primary", function () { reviewModal(x, done); }) : null; }
  function txTable(rows, done, opts) {
    opts = opts || {};
    return table(["#", "User", "Type", "Method", ">Amount", "Details", "Requested", "Status", ">"], rows.map(function (x) {
      return el("tr", {}, [td(String(x.id)), td(opts.noUser ? x.user_name : userCell(x.user_name, x.user_email, x.user_id)), td(typePill(x.type)), td(METHOD[x.method] || (x.type === "buy" || x.type === "sell" ? "Trade" : x.type === "adjustment" ? "Manual" : "-")), td(amountCell(x), true),
        td(clip(details(x) === x.method ? "" : details(x) || x.review_note, "ad-mono")), td([when(x.created_at), x.status === "pending" ? " · " + ago(x.created_at) : ""]), td(el("span", { title: x.review_note || false }, [statusPill(x.status)])), td(t("div", "ad-acts", [reviewBtn(x, done)]), true)]);
    }));
  }
  function head(title, sub, right) { return t("div", "ad-head", [t("div", "", [el("h2", { class: "ad-h", text: title }), sub ? el("p", { class: "ad-sub", text: sub }) : null]), right || null]); }
  function debounce(fn, ms) { var h; return function () { var a = arguments; clearTimeout(h); h = setTimeout(function () { fn.apply(null, a); }, ms); }; }

  /* ---------- screens ---------- */
  var views = {};

  views.overview = function (root) {
    return get("overview").then(function (o) {
      var st = o.stats, reload = function () { render(); };
      function stat(label, big, small, href) {
        var c = t("div", "db-card db-stat" + (href ? " ad-stat-link" : ""), [el("span", { text: label }), el("strong", { text: big }), el("small", { text: small })]);
        if (!href) return c; var a = el("a", { href: href, class: "db-card db-stat ad-stat-link" }, [].slice.call(c.childNodes)); return a;
      }
      root.appendChild(head("Overview", "What needs your attention and how the platform is doing."));
      root.appendChild(t("div", "db-grid-stats", [
        stat("Deposits to approve", String(st.pendingDeposits.n), usd(st.pendingDeposits.usd) + " waiting", "#approvals"),
        stat("Withdrawals to approve", String(st.pendingWithdrawals.n), usd(st.pendingWithdrawals.usd) + " waiting", "#approvals"),
        stat("Users", String(st.users), st.newUsers7d + " new this week" + (st.suspended ? " · " + st.suspended + " suspended" : ""), "#users"),
        stat("Last 30 days", usd(st.volume30d.deposits), "in · " + usd(st.volume30d.withdrawals) + " out · " + RK.fmt.compact(st.volume30d.trades) + " traded")
      ]));
      root.appendChild(card("Needs your attention", el("a", { class: "db-link", href: "#approvals", text: "Open approvals" }), [o.pending.length ? txTable(o.pending, reload) : empty("Nothing waiting. All requests have been dealt with.")]));
      // chart
      var map = {}; o.daily.forEach(function (d) { map[d.day] = d; });
      var days = []; for (var i = 13; i >= 0; i--) { var k = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); days.push(map[k] || { day: k, deposits: 0, withdrawals: 0 }); }
      var W = 640, H = 230, L = 52, B = 26, T = 10, max = Math.max.apply(null, days.map(function (d) { return Math.max(d.deposits, d.withdrawals); }).concat([1])), ch = H - B - T, step = (W - L) / days.length, bw = Math.min(14, step / 2 - 2);
      var g = svg("svg", { class: "ad-chart", viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "Deposits and withdrawals, last 14 days" });
      [0, 0.5, 1].forEach(function (f) { var y = T + ch - ch * f; g.appendChild(svg("line", { class: "grid", x1: L, x2: W, y1: y, y2: y })); var tx_ = svg("text", { x: L - 8, y: y + 4, "text-anchor": "end" }); tx_.textContent = RK.fmt.compact(max * f); g.appendChild(tx_); });
      days.forEach(function (d, i) {
        var x0 = L + i * step + step / 2;
        [["deposits", "var(--rk-pos)", -bw - 1], ["withdrawals", "#f5a524", 1]].forEach(function (s) {
          var h = Math.max(d[s[0]] > 0 ? 2 : 0, d[s[0]] / max * ch), r = svg("rect", { x: x0 + s[2], y: T + ch - h, width: bw, height: h, rx: 3, fill: s[1] }), tt = svg("title"); tt.textContent = d.day + " · " + s[0] + " " + usd(d[s[0]]); r.appendChild(tt); g.appendChild(r);
        });
        if (i % 2 === 0) { var lb = svg("text", { x: x0, y: H - 6, "text-anchor": "middle" }); lb.textContent = d.day.slice(5); g.appendChild(lb); }
      });
      // holdings valued at current prices
      var total = 0, rows = [{ id: "usd", symbol: "USD", amount: 0, holders: 0 }].concat([]);
      var hold = o.holdings.slice().map(function (h) { var px = h.asset_id === "usd" ? 1 : price(h.asset_id), v = num(h.amount) * px; total += v; return { h: h, v: v, known: h.asset_id === "usd" || px > 0 }; }).sort(function (a, b) { return b.v - a.v; });
      var holdTable = hold.length ? table(["Asset", ">Held", ">Value", ">Users"], hold.map(function (x) { return el("tr", {}, [td(el("b", { text: String(x.h.symbol).toUpperCase() })), td(qty(x.h.amount), true), td(x.known ? usd(x.v) : "n/a", true), td(String(x.h.holders), true)]); })) : empty("No balances yet.");
      root.appendChild(t("div", "db-grid-2", [
        card("Deposits and withdrawals", t("div", "ad-legend", [el("span", {}, [el("i", { style: "background:var(--rk-pos)" }), doc.createTextNode("Deposits")]), el("span", {}, [el("i", { style: "background:#f5a524" }), doc.createTextNode("Withdrawals")])]), [g]),
        card("Platform balances", el("small", { class: "ad-muted", text: usd(total) + " total" }), [holdTable])
      ]));
      root.appendChild(t("div", "db-grid-even", [
        card("New users", el("a", { class: "db-link", href: "#users", text: "All users" }), [o.signups.length ? table(["User", "Joined", "Status"], o.signups.map(function (u) { return el("tr", {}, [td(userCell(u.name, u.email, u.id)), td(when(u.created_at)), td(statusPill(u.status))]); })) : empty("No users yet.")]),
        card("Recent admin activity", el("a", { class: "db-link", href: "#audit", text: "Full log" }), [o.audit.length ? t("ul", "ad-list", o.audit.map(function (a) { return el("li", {}, [el("b", { text: a.action }), el("small", { text: (a.admin_email || "system") + " · " + when(a.created_at) }), el("small", { text: a.detail || "" })]); })) : empty("No activity yet.")])
      ]));
    });
  };

  views.approvals = function (root) {
    var kind = "deposit", page = 0, box = t("div"), info = t("div");
    function load() {
      box.replaceChildren(t("div", "db-loading", ["Loading…"]));
      return get("transactions", { status: "pending", type: kind, page: page, order: "oldest" }).then(function (r) {
        box.replaceChildren(card(kind === "deposit" ? "Deposits waiting for approval" : "Withdrawals waiting for approval", null, [r.transactions.length ? txTable(r.transactions, function () { load(); }) : empty("Nothing waiting here."), pager(r.page, r.total, r.per, function (p) { page = p; load(); })]));
      }).catch(function (e) { box.replaceChildren(fail(e)); });
    }
    root.appendChild(head("Approvals", "Deposits and withdrawals that need a decision. Oldest first.", seg([["deposit", "Deposits"], ["withdraw", "Withdrawals"]], kind, function (k) { kind = k; page = 0; paint(); })));
    root.appendChild(info); root.appendChild(box);
    function paint() { var s = root.querySelector(".db-seg"); s.replaceWith(seg([["deposit", "Deposits"], ["withdraw", "Withdrawals"]], kind, function (k) { kind = k; page = 0; paint(); })); load(); }
    return get("settings").then(function (r) {
      var s = r.settings, notes = [];
      if (s.depositApproval === "auto") notes.push("Deposits are set to auto-approve");
      if (s.withdrawApproval === "auto") notes.push("Withdrawals are set to auto-approve");
      if (s.autoBelow > 0) notes.push("Requests under " + usd(s.autoBelow) + " skip review");
      if (notes.length) info.appendChild(t("div", "ad-warn", [notes.join(". ") + ". Change this in Settings."]));
    }).catch(function () {}).then(load);
  };

  views.users = function (root) {
    var f = { q: "", status: "", role: "", page: 0 }, box = t("div"), tools = t("div", "ad-tools");
    function load() {
      return get("users", f).then(function (r) {
        box.replaceChildren(card(null, null, [r.users.length ? table(["User", "Role", "Status", ">USD balance", ">Activity", "Joined", ">"], r.users.map(function (u) {
          return el("tr", {}, [td(userCell(u.name, u.email, u.id)), td(pill(u.role, u.role === "admin" ? "role-admin" : "")), td(statusPill(u.status)), td(usd(num(u.usd)), true), td(u.tx_count + " tx", true), td(when(u.created_at)), td(t("div", "ad-acts", [btn("View", "db-btn-sm", function () { location.hash = "#user/" + u.id; })]), true)]);
        })) : empty("No users match."), pager(r.page, r.total, r.per, function (p) { f.page = p; load(); })]));
      }).catch(function (e) { box.replaceChildren(fail(e)); });
    }
    function bar() {
      var q = input("u-q", "search", f.q, "Search name or email"); q.setAttribute("aria-label", "Search users");
      q.addEventListener("input", debounce(function () { f.q = q.value; f.page = 0; load(); }, 250));
      tools.replaceChildren(q, seg([["", "All"], ["active", "Active"], ["suspended", "Suspended"]], f.status, function (v) { f.status = v; f.page = 0; bar(); load(); }), seg([["", "Everyone"], ["admin", "Admins"]], f.role, function (v) { f.role = v; f.page = 0; bar(); load(); }));
    }
    root.appendChild(head("Users", "Everyone who has signed up.", tools)); bar(); root.appendChild(box); return load();
  };

  views.user = function (root, id) {
    return get("user", { id: id }).then(function (r) {
      var u = r.user, self = S.me && u.id === S.me.id, reload = function () { render(); };
      var acts = t("div", "ad-tools", [btn("Back to users", "db-btn-ghost", function () { location.hash = "#users"; })]);
      if (!self) {
        acts.appendChild(btn(u.status === "suspended" ? "Activate account" : "Suspend account", u.status === "suspended" ? "" : "db-btn-danger", function () { statusModal(u, reload); }));
        acts.appendChild(btn(u.role === "admin" ? "Remove admin" : "Make admin", "", function () {
          if (!confirm((u.role === "admin" ? "Remove admin access from " : "Give admin access to ") + u.email + "?")) return;
          post("user.role", { id: u.id, role: u.role === "admin" ? "user" : "admin" }).then(function () { toast("Role updated"); reload(); }).catch(function (e) { toast(e.message, true); });
        }));
      }
      root.appendChild(t("div", "ad-head", [t("div", "ad-profile", [el("div", { class: "db-avatar", text: String(u.name || "?").charAt(0).toUpperCase() }), t("div", "", [el("h2", { text: u.name }), el("p", { text: u.email + " · joined " + when(u.created_at) })]), pill(u.role, u.role === "admin" ? "role-admin" : ""), statusPill(u.status)]), acts]));
      if (u.status === "suspended") root.appendChild(t("div", "ad-warn", ["This account is suspended. The user cannot sign in or move money."]));
      var cash = r.balances.filter(function (b) { return b.asset_id === "usd"; })[0];
      root.appendChild(card("Balances", btn("Adjust balance", "db-btn-sm", function () { adjustModal(u, r.balances, reload); }), [r.balances.length ? table(["Asset", ">Amount", ">Value"], r.balances.map(function (b) { var px = b.asset_id === "usd" ? 1 : price(b.asset_id); return el("tr", {}, [td(el("b", { text: String(b.symbol).toUpperCase() })), td(qty(b.amount), true), td(px ? usd(num(b.amount) * px) : "n/a", true)]); })) : empty("No balances."), cash ? null : null]));
      root.appendChild(card("Transactions", null, [r.transactions.length ? txTable(r.transactions, reload, { noUser: true }) : empty("No transactions yet.")]));
      root.appendChild(card("Admin history for this user", null, [r.audit.length ? t("ul", "ad-list", r.audit.map(function (a) { return el("li", {}, [el("b", { text: a.action }), el("small", { text: (a.admin_email || "system") + " · " + when(a.created_at) }), el("small", { text: a.detail || "" })]); })) : empty("Nothing yet.")]));
      return u.name;
    });
  };
  function statusModal(u, done) {
    var suspend = u.status !== "suspended", note = area("st-note", "Reason (kept in the log)"), err = errLine();
    modal(suspend ? "Suspend " + u.name : "Activate " + u.name, t("div", "db-form", [el("p", { class: "ad-sub", text: suspend ? "They will be signed out of every request straight away and will not be able to log in or move money until you activate the account." : "They will be able to sign in and use their account again." }), field("st-note", "Reason", note), err]), function (close) {
      var ok = btn(suspend ? "Suspend" : "Activate", suspend ? "db-btn-danger" : "db-btn-primary", function () {
        ok.disabled = true; post("user.status", { id: u.id, status: suspend ? "suspended" : "active", note: note.value.trim() }).then(function () { toast(suspend ? "Account suspended" : "Account activated"); close(); done(); }).catch(function (e) { err.textContent = e.message; ok.disabled = false; });
      });
      return [btn("Cancel", "db-btn-ghost", close), ok];
    });
  }
  function adjustModal(u, balances, done) {
    var opts = [{ id: "usd", symbol: "USD", name: "US Dollar" }], seen = { usd: 1 };
    balances.forEach(function (b) { if (!seen[b.asset_id]) { seen[b.asset_id] = 1; opts.push({ id: b.asset_id, symbol: String(b.symbol).toUpperCase(), name: b.symbol }); } });
    S.coins.forEach(function (c) { if (!seen[c.id]) { seen[c.id] = 1; opts.push({ id: c.id, symbol: String(c.symbol).toUpperCase(), name: c.name }); } });
    var sel = el("select", { class: "db-input", id: "aj-asset" }); opts.forEach(function (o) { sel.appendChild(el("option", { value: o.id, text: o.name + " (" + o.symbol + ")" })); });
    var dir = "credit", amt = input("aj-amt", "text", "", "0"), note = area("aj-note", "Required, e.g. refund, promo bonus, correction"), err = errLine(), dirBox = t("div");
    function paintDir() { dirBox.replaceChildren(seg([["credit", "Add to balance"], ["debit", "Remove from balance"]], dir, function (v) { dir = v; paintDir(); })); }
    paintDir();
    modal("Adjust balance · " + u.name, t("div", "db-form", [el("p", { class: "ad-sub", text: "The user sees this in their transactions as an adjustment with your note." }), dirBox, field("aj-asset", "Asset", sel), field("aj-amt", "Amount (units of the asset)", amt), field("aj-note", "Note", note), err]), function (close) {
      var ok = btn("Apply", "db-btn-primary", function () {
        var o = opts.filter(function (x) { return x.id === sel.value; })[0], v = num(amt.value);
        if (!(v > 0)) { err.textContent = "Enter an amount greater than zero."; return; }
        ok.disabled = true; post("user.adjust", { id: u.id, assetId: o.id, symbol: o.symbol, direction: dir, value: v, note: note.value.trim() }).then(function () { toast("Balance updated"); close(); done(); }).catch(function (e) { err.textContent = e.message; ok.disabled = false; });
      });
      return [btn("Cancel", "db-btn-ghost", close), ok];
    });
  }

  views.transactions = function (root) {
    var f = { type: "", status: "", q: "", page: 0 }, box = t("div"), tools = t("div", "ad-tools"), last = [];
    function load() {
      return get("transactions", f).then(function (r) {
        last = r.transactions;
        box.replaceChildren(card(null, null, [r.transactions.length ? txTable(r.transactions, load) : empty("No transactions match."), pager(r.page, r.total, r.per, function (p) { f.page = p; load(); })]));
      }).catch(function (e) { box.replaceChildren(fail(e)); });
    }
    function csv() {
      var cell = function (v) { v = String(v == null ? "" : v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
      var lines = [["id", "created", "user", "type", "asset", "amount", "total_usd", "status", "method", "details", "note"].join(",")].concat(last.map(function (x) { return [x.id, x.created_at, x.user_email, x.type, x.symbol, x.amount, x.total_usd, x.status, x.method, x.reference, x.review_note].map(cell).join(","); }));
      var a = el("a", { href: URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" })), download: "transactions.csv" }); doc.body.appendChild(a); a.click(); a.remove();
    }
    function bar() {
      var q = input("t-q", "search", f.q, "Search user, asset or details"); q.setAttribute("aria-label", "Search transactions");
      q.addEventListener("input", debounce(function () { f.q = q.value; f.page = 0; load(); }, 250));
      tools.replaceChildren(q, seg([["", "All"], ["deposit", "Deposits"], ["withdraw", "Withdrawals"], ["buy", "Buys"], ["sell", "Sells"], ["adjustment", "Adjustments"], ["purchase", "Bot purchases"], ["invest_buy", "Invest buys"], ["invest_sell", "Invest sells"]], f.type, function (v) { f.type = v; f.page = 0; bar(); load(); }),
        seg([["", "Any status"], ["pending", "Pending"], ["completed", "Completed"], ["rejected", "Rejected"]], f.status, function (v) { f.status = v; f.page = 0; bar(); load(); }), btn("Export this page", "db-btn-sm", csv));
    }
    root.appendChild(head("Transactions", "Every deposit, withdrawal, trade and adjustment.", null)); root.appendChild(tools); bar(); root.appendChild(box); return load();
  };

  views.wallets = function (root) {
    var box = t("div");
    function load() {
      return get("wallets").then(function (r) {
        box.replaceChildren(card(null, null, [r.wallets.length ? table(["Asset", "Network", "Address", "Memo / tag", "Label", "Status", ">"], r.wallets.map(function (w) {
          var c = S.byId[w.asset_id], copy = btn("Copy", "db-btn-sm db-btn-ghost", function () { try { navigator.clipboard.writeText(w.address); toast("Address copied"); } catch (e) {} });
          return el("tr", {}, [td(t("div", "db-coin", [c && c.image ? el("img", { src: RK.safeImg(c.image), alt: "", width: 28, height: 28 }) : el("i"), t("div", "", [el("b", { text: w.symbol }), el("span", { text: w.asset_id })])])), td(w.network || "-"), td([clip(w.address, "ad-mono"), copy]), td(w.memo || "-"), td(w.label || "-"), td(pill(w.active ? "Active" : "Off", w.active ? "st-on" : "st-off")),
            td(t("div", "ad-acts", [btn("Edit", "db-btn-sm", function () { walletModal(w, load); }), btn(w.active ? "Disable" : "Enable", "db-btn-sm", function () { post("wallet.toggle", { id: w.id, active: !w.active }).then(function () { toast(w.active ? "Address disabled" : "Address enabled"); load(); }).catch(function (e) { toast(e.message, true); }); }),
              btn("Delete", "db-btn-sm db-btn-danger", function () { if (confirm("Delete this address? Users will no longer be shown it.")) post("wallet.delete", { id: w.id }).then(function () { toast("Address deleted"); load(); }).catch(function (e) { toast(e.message, true); }); })]), true)]);
        })) : empty("No addresses yet. Users cannot deposit crypto until you add one and switch it on.")]));
      }).catch(function (e) { box.replaceChildren(fail(e)); });
    }
    root.appendChild(head("Wallet addresses", "The deposit addresses users are shown on the crypto deposit page.", btn("Add address", "db-btn-primary", function () { walletModal(null, load); })));
    root.appendChild(t("div", "ad-warn", [S.demo ? "Sandbox addresses are fake. The deposit page in demo mode reads this same list." : "Only add addresses you control. Users send real funds to whatever is listed here, and deposits are not detected automatically: check each one on the blockchain before you approve it. Only active addresses are shown to users. If an asset has several active addresses on different networks, users pick the network."]));
    root.appendChild(box); return load();
  };
  function walletModal(w, done) {
    var coins = S.coins.slice(), sel = el("select", { class: "db-input", id: "w-asset" });
    if (w && !coins.some(function (c) { return c.id === w.asset_id; })) coins.unshift({ id: w.asset_id, symbol: w.symbol, name: w.asset_id });
    coins.forEach(function (c) { sel.appendChild(el("option", { value: c.id, text: c.name + " (" + String(c.symbol).toUpperCase() + ")" })); });
    if (w) sel.value = w.asset_id;
    var net = input("w-net", "text", w ? w.network : "", "e.g. Ethereum (ERC-20)"), addr = input("w-addr", "text", w ? w.address : "", "Paste the address"), memo = input("w-memo", "text", w ? w.memo : "", "Only if the network needs one (XRP, XLM...)"), lab = input("w-label", "text", w ? w.label : "", "e.g. Cold wallet 1");
    var on = el("input", { type: "checkbox", id: "w-on" }); on.checked = w ? w.active : true; var err = errLine();
    function suggest() { if (!net.value.trim() || net.dataset.auto === "1") { net.value = NETS[sel.value] || ""; net.dataset.auto = "1"; } }
    net.addEventListener("input", function () { net.dataset.auto = "0"; }); sel.addEventListener("change", suggest); if (!w) suggest();
    addr.className += " ad-mono";
    modal(w ? "Edit address" : "Add address", t("div", "db-form", [field("w-asset", "Asset", sel), field("w-net", "Network", net), field("w-addr", "Address", addr), field("w-memo", "Memo / tag (optional)", memo), field("w-label", "Label (optional, only you see it)", lab), t("label", "ad-seg-row", [on, el("span", { text: "Active: show this address to users" })]), err]), function (close) {
      var ok = btn(w ? "Save changes" : "Add address", "db-btn-primary", function () {
        var c = coins.filter(function (x) { return x.id === sel.value; })[0], a = addr.value.trim();
        if (!c) { err.textContent = "Choose an asset."; return; }
        if (!validAddr(c.id, a)) { err.textContent = "That address does not look valid for " + c.name + "."; return; }
        ok.disabled = true; post("wallet.save", { id: w ? w.id : undefined, assetId: c.id, symbol: String(c.symbol).toUpperCase(), network: net.value.trim(), address: a, memo: memo.value.trim(), label: lab.value.trim(), active: on.checked })
          .then(function () { toast(w ? "Address updated" : "Address added"); close(); done(); }).catch(function (e) { err.textContent = e.message; ok.disabled = false; });
      });
      return [btn("Cancel", "db-btn-ghost", close), ok];
    });
  }

  views.bots = function (root) {
    var box = t("div");
    function load() {
      return get("bots").then(function (r) {
        box.replaceChildren(card(null, null, [r.bots.length ? table(["Bot", ">Price", "Specs", ">Sold", "Status", ">"], r.bots.map(function (b) {
          return el("tr", {}, [td(t("div", "", [el("b", { text: b.name }), b.description ? el("span", { class: "ad-sub", style: "display:block", text: b.description.slice(0, 70) + (b.description.length > 70 ? "…" : "") }) : null])), td(usd(num(b.price_usd)), true), td((b.specs || []).length + " rows"), td(b.sales + " · " + usd(num(b.revenue)), true), td(pill(b.active ? "Listed" : "Hidden", b.active ? "st-on" : "st-off")),
            td(t("div", "ad-acts", [btn("Edit", "db-btn-sm", function () { botModal(b, load); }), btn(b.active ? "Hide" : "Show", "db-btn-sm", function () { post("bot.toggle", { id: b.id, active: !b.active }).then(function () { toast(b.active ? "Bot hidden" : "Bot listed"); load(); }).catch(function (e) { toast(e.message, true); }); }),
              btn("Delete", "db-btn-sm db-btn-danger", function () { if (confirm("Delete this bot?")) post("bot.delete", { id: b.id }).then(function () { toast("Bot deleted"); load(); }).catch(function (e) { toast(e.message, true); }); })]), true)]);
        })) : empty("No bots yet. Add one and it appears on the Trading bots page straight away.")]));
      }).catch(function (e) { box.replaceChildren(fail(e)); });
    }
    root.appendChild(head("Trading bots", "Bots users can buy with their balance. Only listed bots are shown.", btn("Add bot", "db-btn-primary", function () { botModal(null, load); })));
    root.appendChild(box); return load();
  };
  function botModal(b, done) {
    var name = input("b-name", "text", b ? b.name : "", "e.g. Gold Scalper"), price = input("b-price", "text", b ? b.price_usd : "", "e.g. 149"), desc = area("b-desc", "One or two lines shown on the card"), deliv = area("b-deliv", "Download link and setup steps. Only people who bought the bot see this.");
    desc.value = b ? b.description || "" : ""; deliv.value = b ? b.delivery || "" : "";
    var on = el("input", { type: "checkbox", id: "b-on" }); on.checked = b ? b.active : true; var err = errLine();
    var rows = t("div", ""); rows.style.cssText = "display:grid;gap:8px";
    function specRow(s) {
      var l = el("input", { class: "db-input", type: "text", placeholder: "Label (e.g. Win rate)", "aria-label": "Spec label", value: s ? s.label : false }), v = el("input", { class: "db-input", type: "text", placeholder: "Value (e.g. 68%)", "aria-label": "Spec value", value: s ? s.value : false });
      var x = btn("×", "db-btn-sm db-btn-ghost", function () { r.remove(); }); x.setAttribute("aria-label", "Remove spec");
      var r = t("div", ""); r.style.cssText = "display:grid;grid-template-columns:1fr 1fr auto;gap:8px"; r.appendChild(l); r.appendChild(v); r.appendChild(x); r._get = function () { return { label: l.value, value: v.value }; }; rows.appendChild(r);
    }
    (b && b.specs && b.specs.length ? b.specs : [{ label: "Platform", value: "" }, { label: "Instruments", value: "" }, { label: "Timeframe", value: "" }]).forEach(specRow);
    var add = btn("Add spec", "db-btn-sm", function () { specRow(null); });
    modal(b ? "Edit bot" : "Add bot", t("div", "db-form", [field("b-name", "Name", name), field("b-price", "Price (USD)", price), field("b-desc", "Description", desc), t("div", "db-field", [el("label", { text: "Specs (shown as a list on the card)" }), rows, add]), field("b-deliv", "Delivery: link or instructions", deliv), t("label", "ad-seg-row", [on, el("span", { text: "Listed: show this bot on the store" })]), err]), function (close) {
      var ok = btn(b ? "Save changes" : "Add bot", "db-btn-primary", function () {
        var specs = Array.prototype.map.call(rows.children, function (r) { return r._get(); }).filter(function (x) { return x.label.trim() && x.value.trim(); });
        ok.disabled = true; err.textContent = "";
        post("bot.save", { id: b ? b.id : undefined, name: name.value, priceUsd: num(price.value), description: desc.value, specs: specs, delivery: deliv.value, active: on.checked })
          .then(function () { toast(b ? "Bot updated" : "Bot added"); close(); done(); }).catch(function (e) { err.textContent = e.message; ok.disabled = false; });
      });
      return [btn("Cancel", "db-btn-ghost", close), ok];
    });
  }

  views.settings = function (root) {
    return get("settings").then(function (r) {
      var s = r.settings, msg = t("p", "db-msg");
      function sel(id, val) { var x = el("select", { class: "db-input", id: id }, [el("option", { value: "manual", text: "Manual: an admin approves each request" }), el("option", { value: "auto", text: "Automatic: approved straight away" })]); x.value = val; return x; }
      var dep = sel("s-dep", s.depositApproval), wd = sel("s-wd", s.withdrawApproval), below = input("s-below", "text", s.autoBelow || "", "0"), boxes = {};
      function sw(k, title, sub) { var c = el("input", { type: "checkbox", id: "s-" + k }); c.checked = !!s[k]; boxes[k] = c; return t("label", "ad-switch", [t("div", "", [el("b", { text: title }), el("span", { text: sub })]), c]); }
      var save = btn("Save settings", "db-btn-primary", function () {
        save.disabled = true; msg.className = "db-msg"; msg.textContent = "";
        post("settings.save", { settings: { depositApproval: dep.value, withdrawApproval: wd.value, autoBelow: num(below.value), depositsEnabled: boxes.depositsEnabled.checked, withdrawalsEnabled: boxes.withdrawalsEnabled.checked, tradingEnabled: boxes.tradingEnabled.checked, registrationsEnabled: boxes.registrationsEnabled.checked, investEnabled: boxes.investEnabled.checked } })
          .then(function () { msg.className = "db-msg ok"; msg.textContent = "Saved."; save.disabled = false; refreshBadge(); }).catch(function (e) { msg.className = "db-msg err"; msg.textContent = e.message; save.disabled = false; });
      });
      root.appendChild(head("Settings", "Approval rules and platform switches. Changes apply immediately."));
      root.appendChild(card("Approvals", null, [t("div", "ad-form", [field("s-dep", "Deposits", dep), field("s-wd", "Withdrawals", wd), field("s-below", "Skip review for requests under (USD, 0 = always review)", below), el("p", { class: "ad-sub", text: "Withdrawals are always held from the user's balance when requested, so approving only confirms them and rejecting returns the money." })])]));
      root.appendChild(card("Platform switches", null, [t("div", "ad-form", [sw("depositsEnabled", "Deposits", "Turn off to pause all new deposits."), sw("withdrawalsEnabled", "Withdrawals", "Turn off to pause all new withdrawals."), sw("tradingEnabled", "Trading", "Turn off to pause buying and selling."), sw("investEnabled", "Invest page", "Turn off to pause trading on the Invest page."), sw("registrationsEnabled", "New registrations", "Turn off to close sign-ups.")])]));
      root.appendChild(t("div", "ad-tools", [save, msg]));
      if (S.demo) root.appendChild(t("div", "ad-warn", ["Sandbox: in demo mode these settings only change this admin sandbox. The user pages in demo mode still complete requests instantly."]));
    });
  };

  views.audit = function (root) {
    var page = 0, box = t("div");
    function load() {
      return get("audit", { page: page }).then(function (r) {
        box.replaceChildren(card(null, null, [r.entries.length ? table(["When", "Admin", "Action", "Target", "Detail"], r.entries.map(function (a) { return el("tr", {}, [td(when(a.created_at)), td(a.admin_email || "system"), td(pill(a.action)), td(a.target_type ? a.target_type + (a.target_id ? " #" + String(a.target_id).slice(0, 8) : "") : "-"), td(clip(a.detail))]); })) : empty("Nothing logged yet."), pager(r.page, r.total, r.per, function (p) { page = p; load(); })]));
      }).catch(function (e) { box.replaceChildren(fail(e)); });
    }
    root.appendChild(head("Activity log", "Every admin action, newest first.")); root.appendChild(box); return load();
  };

  /* ---------- router + boot ---------- */
  var TITLES = { overview: "Overview", approvals: "Approvals", users: "Users", user: "User", transactions: "Transactions", wallets: "Wallets", bots: "Trading bots", settings: "Settings", audit: "Activity log" };
  var TABS = [["overview", "Overview"], ["approvals", "Approvals"], ["users", "Users"], ["transactions", "Transactions"], ["wallets", "Wallets"], ["bots", "Bots"], ["settings", "Settings"], ["audit", "Activity log"]];
  function render() {
    var h = (location.hash || "#overview").slice(1).split("/"), name = views[h[0]] ? h[0] : "overview", cur = name === "user" ? "users" : name;
    doc.getElementById("ad-title").textContent = TITLES[name];
    Array.prototype.forEach.call(doc.querySelectorAll("[data-route]"), function (a) { if (a.getAttribute("data-route") === cur) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    var tabs = t("nav", "ad-tabs", TABS.map(function (x) { var a = el("a", { href: "#" + x[0], text: x[1] }); if (x[0] === cur) a.setAttribute("aria-current", "page"); return a; }));
    var root = t("div", "db-main", []); root.style.padding = "0"; root.style.maxWidth = "none";
    main.replaceChildren(tabs, root);
    root.appendChild(t("div", "db-loading", ["Loading…"]));
    var holder = t("div"); holder.style.cssText = "display:grid;gap:20px";
    Promise.resolve(views[name](holder, decodeURIComponent(h[1] || ""))).then(function () { root.replaceChildren(holder); window.scrollTo(0, 0); refreshBadge(); }).catch(function (e) { root.replaceChildren(fail(e)); });
  }
  function fillMe() {
    var n = String(S.me.name || "?"), a = doc.getElementById("db-avatar"), nm = doc.getElementById("db-uname"), em = doc.getElementById("db-uemail");
    if (a) a.textContent = n.charAt(0).toUpperCase(); if (nm) nm.textContent = n; if (em) em.textContent = S.me.email || "";
    var b = doc.getElementById("db-badge"); if (b) b.hidden = !S.demo;
  }
  function blocked(msg) { main.replaceChildren(t("div", "db-card", [el("h2", { text: "Admin access needed", style: "font-size:1.25rem;font-weight:500" }), el("p", { class: "ad-sub", text: msg }), t("div", "db-actions", [el("a", { class: "db-btn", href: "dashboard.html", text: "Back to dashboard" })])])); }
  function boot() {
    var coins = RK.api(RK.URL.markets100, 90000).then(function (c) { S.coins = c.filter(function (x) { return typeof x.current_price === "number"; }); S.coins.forEach(function (x) { S.byId[x.id] = x; }); }).catch(function () {}).then(function () { if (!S.coins.length) S.coins = FALLBACK_COINS.slice(); });
    fetch("/api/me", { credentials: "same-origin" }).then(function (res) {
      if (res.status === 401) { location.href = "login.html?next=admin.html"; return null; }
      if (res.status === 404 || !/json/.test(res.headers.get("content-type") || "")) return { demo: true };
      return res.json().then(function (j) { if (!res.ok) throw new Error(j.error || "Could not load your account."); return j; });
    }).catch(function (e) { if (e instanceof TypeError) return { demo: true }; throw e; }).then(function (j) {
      if (!j) return;
      if (j.demo) { S.demo = true; S.me = { id: "admin-demo", name: "You (admin)", email: "admin@bullvestglobals.test" }; }
      else { S.me = j.user; if (!j.user || j.user.role !== "admin") { blocked("Your account is not an admin. Ask an existing admin to give you access, or set it in the database."); return; } }
      fillMe();
      return coins.then(function () { window.addEventListener("hashchange", render); render(); });
    }).catch(function (e) { blocked(e.message || "Something went wrong."); });
  }
  boot();
})();
