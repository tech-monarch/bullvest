# Bullvest Globals

Static front end + Vercel serverless API (`/api`) + Postgres. No server to manage.

## Deploy on Vercel
1. **Create a Postgres database** (Neon, Supabase, or Postgres from the Vercel Marketplace).
   Copy the *pooled* connection string and run `db/schema.sql` in the provider's SQL editor.
   (Already ran an earlier version? Re-run it: it is safe to repeat. It adds the columns and tables the newer features need: transaction method/reference/approval fields, user roles and status, `wallets`, `settings` and `audit_log`.)
2. **Push this folder to GitHub** and import the repo in Vercel (framework preset: *Other*, no build command).
3. **Add environment variables** (Project > Settings > Environment Variables), see `.env.example`:
   - `DATABASE_URL`: your connection string
   - `JWT_SECRET`: a long random string (`openssl rand -hex 32`)
   - `ALLOW_TEST_DEPOSITS`: master switch for ALL deposits and withdrawals. `true` to allow them (admins can still pause them in Settings), `false` to turn them off completely
   - `ADMIN_EMAILS` (optional): comma-separated emails that are always admins, handy for the very first login
4. **Make yourself an admin.** Register on the site, then either put your email in `ADMIN_EMAILS`, or run this once in the SQL editor:
   `UPDATE users SET role = 'admin' WHERE email = 'you@example.com';`
   You will then see an **Admin** link in the dashboard sidebar (or go to `/admin.html`).
5. Deploy. Vercel installs `package.json` dependencies and turns each file in `/api` into a function.

## Run locally
```
npm i -g vercel
npm install
cp .env.example .env.local   # fill in values
vercel dev
```
Opening the HTML files without a backend (plain static server) puts the dashboard in **Demo mode**
(data kept in your browser's localStorage, shown with a "Demo mode" badge).

## Pages
- `deposit.html`: add funds by card or crypto. Card collects name, number (Luhn-checked), expiry, CVV and billing postal code. Crypto shows a clearly fake `DEMO-` address and converts to USD at the live price on arrival. Method > details > review > receipt. Demo only. Accepts `?method=card&amount=500` or `?method=crypto&asset=ethereum`.
- `withdraw.html`: take funds out by bank transfer (holder, bank, routing, account), wire (beneficiary, bank, SWIFT/BIC, IBAN) or crypto (held coin plus destination address). Demo only: nothing is sent anywhere.
- Card and bank details are validated in the browser and never sent, stored or logged. The API only receives a label (card brand or bank name) and the last 4 characters, kept as `transactions.reference`. Do not change this without a PCI-compliant provider.
- Both need `ALLOW_TEST_DEPOSITS=true` and the switches in admin Settings left on; otherwise the pages say they are paused.
- Requests wait for admin approval (see below). Crypto deposits only offer assets that have an active address under admin Wallets, and accept an optional transaction ID.
- `admin.html`: the admin panel (admins only). See below.
- `buy.html`, `sell.html`: checkout flow (asset > amount > review > receipt). Accept `?asset=bitcoin` (and `&amount=100` for buy) to pre-fill.
- `dashboard.html`, `dashboard-assets.html`, `dashboard-transactions.html`, `dashboard-watchlist.html`, `dashboard-settings.html`.

## Trading bot store
- `bots.html`: the store page. Cards for each listed bot (name, description, spec rows, price). **Buy** opens a confirm step showing balance before and after, then pays from the USD balance. Owned bots show "View access" with the delivery link or notes.
- Admin > **Bots**: add, edit, hide or delete bots. Name, description, price, any number of label/value spec rows, and a delivery link or instructions that only buyers see. Hidden bots disappear from the store but buyers keep access. A bot that has been bought cannot be deleted.
- `/api/bots` (GET list + owned, POST `{ botId }` to buy). The price is read from the database, the balance row is locked, one purchase per user per bot, and a `purchase` row lands in transaction history. Admin routes: `bots`, `bot.save`, `bot.toggle`, `bot.delete` in `api/admin.js`.
- Re-run `db/schema.sql` once to create the `bots` and `bot_purchases` tables.

## Invest page
- `invest.html` + `/api/invest`: buy and sell simulated assets (stocks, crypto, commodities, ETFs) with the user's **USD balance**. Positions, trades and realized profit are stored in the database (`sim_positions`, `sim_trades`, `sim_accounts`), and every trade is also written to transaction history as `invest_buy` / `invest_sell`.
- Prices are **simulated**, not real quotes. They come from `assets/market.js`, which the page and the server both load, so they always agree. The server prices every trade itself.
- Admin > Settings > **Invest page** switch pauses trading. Re-run `db/schema.sql` to create the new tables.

## Admin panel (`admin.html`)
| Screen | What it does |
|---|---|
| Overview | Requests waiting, user counts, 30-day volume, a 14-day deposits/withdrawals chart, total platform balances at current prices, newest users, recent admin activity |
| Approvals | Pending deposits and withdrawals, oldest first. **Approve** or **Reject** with a note (a reason is required to reject). A deposit can be credited a different amount than requested (note required) |
| Users | Search and filter. Open a user to see balances, every transaction and the admin history. **Suspend / activate**, **make or remove admin**, and **adjust a balance** (credit or debit, note required, shown to the user as an "adjustment") |
| Transactions | Every deposit, withdrawal, trade and adjustment with filters, search, review buttons and CSV export of the page |
| Wallets | The deposit addresses users are shown. Add, edit, enable/disable, delete. Optional memo/tag (XRP etc). Several networks per asset are supported, users pick the network |
| Settings | Deposits and withdrawals: manual approval or automatic, optional "skip review under $X", and on/off switches for deposits, withdrawals, trading and new registrations |
| Activity log | Every admin action: who, what, when, and why |

**How approvals work**
- *Deposit:* with manual approval the request is saved as `pending` and **nothing is credited**. Approving credits the user's USD balance (crypto deposits are valued in USD at the price when the request was made, unless you change the amount). Rejecting credits nothing.
- *Withdrawal:* the amount is **held from the balance immediately**, so it cannot be spent twice. Approving confirms it (you send the money yourself, outside the app). Rejecting gives the amount back.
- Auto mode (or a request under your threshold) completes instantly, exactly as before.
- Suspending a user, or removing someone's admin role, takes effect on their very next request.

**Important**
- Nothing here moves real money or detects blockchain deposits. If you list a real address under Wallets, users will send real funds to it. You must check each one on the blockchain before approving, and holding customer funds can require licensing and KYC/AML checks. The app does not provide those.
- There is no two-factor login or IP allow-list for admins yet. Add them before real use, and keep the admin list short.
- The admin API is one serverless function (`api/admin.js`) on purpose, because Vercel's free plan limits how many functions a project may have.
- In **demo mode** the admin panel runs on a sandbox of fake users and requests in your browser (shown with the "Demo mode" badge). Wallet addresses are shared with the demo deposit page. Other demo pages still complete deposits and withdrawals instantly.

## API
| Route | Methods | Notes |
|---|---|---|
| `/api/auth/register` | POST | creates user + USD balance row, sets session cookie |
| `/api/auth/login` | POST | bcrypt check, 8 attempts / 15 min per email+IP |
| `/api/auth/logout` | POST | clears cookie |
| `/api/me` | GET, PATCH | profile, role, platform switches, name and password change |
| `/api/wallets` | GET | active deposit addresses (managed in the admin panel) |
| `/api/admin` | GET, POST | admin only. One router: `?r=overview|users|user|transactions|wallets|settings|audit` for reads, JSON `{ r: "tx.review" | "user.status" | "user.role" | "user.adjust" | "wallet.save" | "wallet.toggle" | "wallet.delete" | "settings.save" }` for writes |
| `/api/portfolio` | GET | balances |
| `/api/transactions` | GET, POST | list / buy, sell, test deposit, test withdrawal (USD or crypto). Priced server-side, row-locked, rejects if the price moved >1.5% from the reviewed quote, returns a receipt |
| `/api/watchlist` | GET, POST, DELETE | |

## Before real users or real money
Trading here is a **ledger simulation**: no payments, custody or exchange connection. Moving real funds
needs a licensed payment/custody provider, KYC/AML, and legal review in your jurisdiction. Also add
email verification, password reset, and 2FA before launch.
