/* Simulated market shared by the browser (assets/sim.js) and the server (api/invest.js), so both always agree on prices.
   Prices are made up: a deterministic function of the clock (upward drift + waves + jitter). Not real quotes. */
(function (root, factory) {
  var m = factory();
  if (typeof module === "object" && module.exports) module.exports = m; else root.RKMarket = m;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var TICK = 2000, DAY = 864e5, EPOCH = Date.UTC(2026, 11, 1);

  // type -> volatility of the waves, yearly drift (kept positive so the market trends up over time)
  var TYPES = { stock: { label: "Stocks", vol: 0.05, yr: 0.8 }, crypto: { label: "Crypto", vol: 0.12, yr: 1.5 }, commodity: { label: "Commodities", vol: 0.04, yr: 0.4 }, etf: { label: "ETFs", vol: 0.03, yr: 0.5 } };
  var COLORS = ["#3f6bf2", "#2fd08b", "#f5a524", "#a06bf5", "#14b8a6", "#ef6b6b", "#8a94a8", "#e0529c"];
  var RAW = [
    ["AAPL", "Apple", "stock", 232], ["MSFT", "Microsoft", "stock", 430], ["NVDA", "NVIDIA", "stock", 140], ["TSLA", "Tesla", "stock", 350],
    ["AMZN", "Amazon", "stock", 205], ["GOOGL", "Alphabet", "stock", 175], ["META", "Meta Platforms", "stock", 590],
    ["BTC", "Bitcoin", "crypto", 98000], ["ETH", "Ethereum", "crypto", 3600], ["SOL", "Solana", "crypto", 215], ["BNB", "BNB", "crypto", 650], ["XRP", "XRP", "crypto", 2.4], ["DOGE", "Dogecoin", "crypto", 0.38],
    ["GOLD", "Gold (per oz)", "commodity", 2650], ["SILVER", "Silver (per oz)", "commodity", 31], ["OIL", "Crude oil", "commodity", 71],
    ["SPY", "S&P 500 ETF", "etf", 600], ["QQQ", "Nasdaq 100 ETF", "etf", 520]
  ];
  function hash(a, b) { var x = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0; x = Math.imul(x ^ (x >>> 13), 1274126177); x ^= x >>> 16; return ((x >>> 0) / 4294967296) * 2 - 1; }
  var ASSETS = RAW.map(function (r, i) {
    var ty = TYPES[r[2]], seed = 1000 + i * 37;
    return { sym: r[0], name: r[1], type: r[2], base: r[3], vol: ty.vol, mu: Math.log(1 + ty.yr) / 365, seed: seed, color: COLORS[i % COLORS.length],
      ph: [1, 2, 3, 4].map(function (k) { return (hash(seed, k) + 1) * Math.PI; }) };
  });
  var BY = {}; ASSETS.forEach(function (a) { BY[a.sym] = a; });
  var W = 2 * Math.PI;
  function price(a, ms) {
    var d = (ms - EPOCH) / DAY, x = a.mu * d;
    x += a.vol * (0.5 * Math.sin(W * d / 6.5 + a.ph[0]) + 0.18 * Math.sin(W * d / 0.9 + a.ph[1]) + 0.07 * Math.sin(W * d / 0.045 + a.ph[2]) + 0.012 * Math.sin(W * d / 0.004 + a.ph[3]));
    var k = Math.floor(ms / TICK), f = (ms / TICK) - k, n = hash(a.seed, k) * (1 - f) + hash(a.seed, k + 1) * f;
    x += n * a.vol * 0.02;
    return a.base * Math.exp(x);
  }
  return { TYPES: TYPES, ASSETS: ASSETS, BY: BY, price: price, TICK: TICK, DAY: DAY, EPOCH: EPOCH };
});
