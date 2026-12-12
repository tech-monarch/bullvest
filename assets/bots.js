/* Trading bot store (user page). Lists the bots the admin created, and pays for them from the USD balance.
   With a backend it talks to /api/bots. Without one (static preview) it runs in demo mode on localStorage,
   sharing the catalogue with admin.html so the whole flow can be tried with zero setup. */
(function () {
  "use strict";
  var RK = window.RK, doc = document;
  if (!RK) return;
  var el = RK.el, main = doc.getElementById("db-main");
  var S = { demo: false, user: null, bots: [], owned: [], usd: 0 };

  var usdFmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  var usd = function (n) { return usdFmt.format(isFinite(n) ? n : 0); };
  var num = function (v) { var n = parseFloat(v); return isFinite(n) ? n : 0; };
  var t = function (tag, cls, kids) { return el(tag, cls ? { class: cls } : {}, kids); };
  var NS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs, kids) { var e = doc.createElementNS(NS, tag); for (var k in attrs || {}) e.setAttribute(k, attrs[k]); (kids || []).forEach(function (c) { e.appendChild(c); }); return e; }
  function toast(msg) { var n = t("div", "db-toast", [msg]); n.setAttribute("role", "status"); doc.body.appendChild(n); setTimeout(function () { n.remove(); }, 3200); }
  function btn(label, cls, fn) { var b = el("button", { class: "db-btn " + (cls || ""), type: "button", text: label }); if (fn) b.addEventListener("click", fn); return b; }
  function botIcon() { return svg("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.75, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, [svg("rect", { x: 4, y: 8, width: 16, height: 11, rx: 3 }), svg("path", { d: "M12 8V4M9 13h.01M15 13h.01M9 16.5h6" })]); }

  /* ---------- Demo backend (localStorage) ---------- */
  var DKEY = "rk:demo:v1", BKEY = "rk:demo:bots", OKEY = "rk:demo:botsowned";
  function jget(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function jset(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function dload() {
    var d = jget(DKEY);
    if (d && d.balances) return d;
    d = { user: { id: "demo", name: "Demo User", email: "demo@bullvestglobals.test" }, balances: { usd: { symbol: "USD", amount: 12500 } }, watch: ["bitcoin", "ethereum", "solana"], tx: [], nextId: 1 };
    jset(DKEY, d); return d;
  }
  function demoBots() {
    var b = jget(BKEY);
    if (Array.isArray(b)) return b;
    var iso = new Date().toISOString();
    b = [
      ["Gold Scalper", "Fast scalping on gold during the London and New York sessions.", 149, [["Platform", "MetaTrader 5"], ["Instruments", "XAUUSD"], ["Timeframe", "M5"], ["Min. deposit", "$300"]]],
      ["Trend Rider", "Follows strong daily trends on major forex pairs with a tight stop.", 249, [["Platform", "MetaTrader 5"], ["Instruments", "EURUSD, GBPUSD, USDJPY"], ["Timeframe", "H4"], ["Risk per trade", "1%"]]],
      ["Grid Master", "Places a grid of orders around price and closes in small profit.", 399, [["Platform", "MetaTrader 4"], ["Instruments", "Any forex pair"], ["Timeframe", "M15"], ["Min. deposit", "$1000"]]],
      ["Crypto Swing", "Swing trades the top coins using momentum and volume filters.", 599, [["Platform", "Binance API"], ["Instruments", "BTC, ETH, SOL"], ["Timeframe", "H1"], ["Support", "Setup guide"]]]
    ].map(function (x, i) { return { id: i + 1, name: x[0], description: x[1], price_usd: x[2], specs: x[3].map(function (s) { return { label: s[0], value: s[1] }; }), delivery: "Download link and setup steps appear here after purchase.", active: true, created_at: iso, updated_at: iso }; });
    jset(BKEY, b); return b;
  }
  var Demo = {
    list: function () { var own = jget(OKEY) || []; var bots = demoBots(); return { bots: bots.filter(function (b) { return b.active; }).sort(function (a, c) { return a.price_usd - c.price_usd; }), owned: own, usd: dload().balances.usd.amount }; },
    buy: function (id) {
      var bot = demoBots().filter(function (b) { return b.id === id; })[0], own = jget(OKEY) || [], d = dload();
      if (!bot || !bot.active) throw new Error("This bot is not available.");
      if (own.some(function (o) { return o.bot_id === id; })) throw new Error("You already own this bot.");
      if (d.balances.usd.amount < bot.price_usd) throw new Error("Not enough USD balance. Deposit funds and try again.");
      d.balances.usd.amount -= bot.price_usd;
      var now = new Date().toISOString(), p = { purchase_id: Date.now(), bot_id: id, name: bot.name, paid_usd: bot.price_usd, created_at: now, description: bot.description, specs: bot.specs, delivery: bot.delivery };
      own.unshift(p); jset(OKEY, own);
      d.tx.unshift({ id: d.nextId++, type: "purchase", asset_id: "usd", symbol: "USD", amount: bot.price_usd, price_usd: 1, total_usd: bot.price_usd, status: "completed", method: null, reference: "Bot: " + bot.name, created_at: now });
      jset(DKEY, d);
      return { ok: true, purchase: p, balance_usd: d.balances.usd.amount };
    }
  };

  /* ---------- API ---------- */
  var NOBACKEND = { nobackend: true };
  function raw(method, url, data) {
    return fetch(url, { method: method, credentials: "same-origin", headers: data ? { "Content-Type": "application/json" } : {}, body: data ? JSON.stringify(data) : undefined })
      .catch(function () { throw NOBACKEND; })
      .then(function (r) {
        var json = /json/.test(r.headers.get("content-type") || "");
        if (r.status === 404 || (!json && r.ok)) throw NOBACKEND;
        return (json ? r.json() : Promise.resolve({})).then(function (j) {
          if (r.status === 401 && !S.demo) { location.href = "login.html?next=bots.html"; throw new Error("Not signed in"); }
          if (!r.ok) throw new Error(j.error || "Request failed (" + r.status + ")");
          return j;
        });
      });
  }
  function load() {
    if (S.demo) return Promise.resolve(Demo.list());
    return Promise.all([raw("GET", "/api/bots"), raw("GET", "/api/portfolio")]).then(function (r) {
      var cash = (r[1].balances || []).filter(function (b) { return b.id === "usd"; })[0];
      return { bots: r[0].bots, owned: r[0].owned, usd: cash ? num(cash.amount) : 0 };
    });
  }
  function buy(id) {
    if (S.demo) return new Promise(function (ok, no) { try { ok(Demo.buy(id)); } catch (e) { no(e); } });
    return raw("POST", "/api/bots", { botId: id });
  }

  /* ---------- UI ---------- */
  function modal(title, body, actions) {
    var d = el("dialog", { class: "db-modal" }), x = el("button", { class: "db-x", type: "button", "aria-label": "Close", text: "×" });
    function close() { try { d.close(); } catch (e) {} d.remove(); }
    var form = el("form", { novalidate: true }, [t("header", "", [el("h2", { text: title }), x]), body, t("div", "bt-modal-actions", actions(close))]);
    x.addEventListener("click", close); d.addEventListener("cancel", function () { d.remove(); }); form.addEventListener("submit", function (e) { e.preventDefault(); });
    d.appendChild(form); doc.body.appendChild(d);
    if (d.showModal) d.showModal(); else d.setAttribute("open", "");
    return close;
  }
  function specList(specs) { return (specs && specs.length) ? el("ul", { class: "bt-specs" }, specs.map(function (s) { return el("li", {}, [el("span", { text: s.label }), el("b", { text: s.value })]); })) : null; }
  function deliveryNode(text) {
    var s = String(text || "").trim();
    if (!s) return el("p", { class: "bt-deliver", text: "No download details yet. Contact support." });
    var box = t("div", "bt-deliver");
    s.split(/(https?:\/\/[^\s]+)/g).forEach(function (part) {
      if (/^https?:\/\//.test(part)) box.appendChild(el("a", { href: part, target: "_blank", rel: "noopener noreferrer", text: part }));
      else if (part) box.appendChild(doc.createTextNode(part));
    });
    return box;
  }
  function showBalance() { var c = doc.getElementById("bt-balance"); if (c) { c.hidden = false; c.querySelector("b").textContent = usd(S.usd); } }

  function showAccess(o) {
    modal(o.name, t("div", "", [el("p", { class: "bt-desc", text: "Your download and setup details:" }), deliveryNode(o.delivery)]), function (close) { return [btn("Close", "db-btn-primary", close)]; });
  }

  function confirmBuy(bot) {
    var after = S.usd - num(bot.price_usd), short = after < 0, err = t("p", "bt-err");
    err.setAttribute("role", "alert");
    var sum = t("div", "bt-sum", [
      t("div", "", [el("span", { text: "Bot" }), el("b", { text: bot.name })]),
      t("div", "", [el("span", { text: "Your balance" }), el("b", { text: usd(S.usd) })]),
      t("div", "", [el("span", { text: "Price" }), el("b", { text: usd(num(bot.price_usd)) })]),
      t("div", "bt-total" + (short ? " bt-short" : ""), [el("span", { text: "Balance after" }), el("b", { text: short ? "Not enough funds" : usd(after) })])
    ]);
    modal("Confirm purchase", t("div", "", [sum, err]), function (close) {
      if (short) return [btn("Cancel", "db-btn-ghost", close), el("a", { class: "db-btn db-btn-primary", href: "deposit.html", text: "Deposit funds" })];
      var ok = btn("Pay " + usd(num(bot.price_usd)), "db-btn-primary", function () {
        ok.disabled = true; err.textContent = "";
        buy(bot.id).then(function (r) { S.usd = r.balance_usd; close(); toast(bot.name + " is yours"); return refresh().then(function () { showAccess(r.purchase); }); })
          .catch(function (e) { err.textContent = e.message; ok.disabled = false; });
      });
      return [btn("Cancel", "db-btn-ghost", close), ok];
    });
  }

  function botCard(bot, owned) {
    var price = num(bot.price_usd);
    var foot = owned
      ? t("div", "bt-foot", [el("span", { class: "bt-owned", text: "✓ Owned" }), btn("View access", "db-btn-sm", function () { showAccess(owned); })])
      : t("div", "bt-foot", [t("div", "bt-price", [price > 0 ? usd(price) : "Free", el("small", { text: "one-time, paid from balance" })]), btn("Buy", "db-btn-primary", function () { confirmBuy(bot); })]);
    return t("article", "bt-card", [
      t("div", "bt-top", [t("div", "bt-ico", [botIcon()]), el("h3", { text: bot.name })]),
      bot.description ? el("p", { class: "bt-desc", text: bot.description }) : null,
      specList(bot.specs), foot
    ]);
  }

  function draw() {
    var ownedBy = {}; S.owned.forEach(function (o) { ownedBy[o.bot_id] = o; });
    main.replaceChildren(
      t("div", "bt-hero", [el("h2", { text: "Trading bots" }), el("p", { text: "Automated strategies you pay for once with your account balance." })]),
      S.bots.length ? t("div", "bt-grid", S.bots.map(function (b) { return botCard(b, ownedBy[b.id]); }))
        : t("div", "db-empty", [el("p", { text: "No bots are listed yet. Check back soon." })])
    );
    showBalance();
  }
  function refresh() { return load().then(function (r) { S.bots = r.bots; S.owned = r.owned; S.usd = r.usd; draw(); }); }

  function fillUser() {
    var n = String(S.user.name || "?"), a = doc.getElementById("db-avatar"), nm = doc.getElementById("db-uname"), em = doc.getElementById("db-uemail"), b = doc.getElementById("db-badge");
    if (a) a.textContent = n.charAt(0).toUpperCase(); if (nm) nm.textContent = n; if (em) em.textContent = S.user.email || ""; if (b) b.hidden = !S.demo;
    if (S.user.role === "admin") {
      var nav = doc.querySelector(".db-nav");
      if (nav && !nav.querySelector('a[href="admin.html"]')) nav.appendChild(el("a", { href: "admin.html", text: "Admin" }));
    }
  }
  function boot() {
    raw("GET", "/api/me").catch(function (e) { if (e !== NOBACKEND) throw e; S.demo = true; return { user: { name: "Demo User", email: "demo@bullvestglobals.test", role: "admin" } }; })
      .then(function (r) { S.user = r.user; fillUser(); return refresh(); })
      .catch(function (e) { main.replaceChildren(t("div", "db-empty", [el("p", { text: "Could not load trading bots: " + (e && e.message || "unknown error") })])); });
    Array.prototype.forEach.call(doc.querySelectorAll("[data-signout]"), function (b) { b.addEventListener("click", function () { (S.demo ? Promise.resolve() : raw("POST", "/api/auth/logout", {}).catch(function () {})).then(function () { location.href = S.demo ? "index.html" : "login.html"; }); }); });
  }
  boot();
})();
