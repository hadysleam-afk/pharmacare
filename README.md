# PharmaCare — Arabic pharmacy management and point of sale

![Dashboard](docs/screenshots/dashboard.png)

[![Live demo](https://img.shields.io/badge/live%20demo-pharmacare--demo--one.vercel.app-0f766e)](https://pharmacare-demo-one.vercel.app)
[![Node.js](https://img.shields.io/badge/Node.js-22.13%2B-339933)](https://nodejs.org/)
[![SQLite](https://img.shields.io/badge/SQLite-built--in-003b57)](https://sqlite.org/)

A complete small-pharmacy system in one Node.js process: stock by batch with expiry dates, a barcode point of sale that sells first-expiry-first, returns, customers, suppliers, purchase invoices, reports and role-based users.

**Live demo:** [pharmacare-demo-one.vercel.app](https://pharmacare-demo-one.vercel.app) — opens straight into the dashboard as the demo admin (the admin password is set on the deployment with `ADMIN_PASSWORD`; there is no default), sample data only.

---

## The problem

A small pharmacy's stock is not a number, it is a pile of batches: the same medicine bought three times at three prices, each batch with its own expiry date. Sell the wrong box and the pharmacy either loses money on an expired strip or sells a medicine that expires next week. Meanwhile the owner still needs a daily sales figure, a supplier trail, and a record of who sold what.

PharmaCare models the batch as the unit of stock. Selling takes from the batch that expires first, expired batches are never sold, and every alert, write-off and report is computed from real batch quantities rather than from a hand-kept spreadsheet.

---

## What it does

- **Inventory with batches** — each medicine holds batches with expiry date, quantity and cost; the stock list shows both the batch quantity and the medicine's total sound stock.
- **FEFO selling** — the point of sale takes stock from the earliest-expiring batch, blocks overselling, and commits a sale atomically.
- **Point of sale** — search by name, generic name or barcode, build an invoice, print a receipt; a barcode scanner works as a keyboard, so a scan plus Enter adds the item.
- **Returns** — partial or full returns per invoice line; stock goes back only if the batch is still valid, otherwise it is written off.
- **Expiry and low-stock alerts** — expired batches, batches expiring within 60 days, low stock per medicine, with the value at risk.
- **Write-offs** — the admin withdraws all or part of a batch with a reason, the alert clears, the loss is logged, and a mistake can be undone from the log.
- **Customers and suppliers** — customer register with invoices and totals, suppliers with their purchase invoices; purchase invoices create the batches.
- **Users and roles** — admin and seller with hashed passwords; only the admin manages stock, purchases, suppliers, reports, exports and users, and the last admin cannot be locked out.
- **Reports and export** — sales for any date range with returns and estimated profit, top sellers, sales by category, and Excel-friendly CSV exports.
- **Cairo time and a 2 AM accounting day** — a sale at 12:30 AM belongs to the previous day, the way a late-night pharmacy actually works.
- **Local install** — runs on the pharmacy's own PC with a single SQLite file, backups kept for the last 14 days, and one-click Windows start scripts.

### Security

- PBKDF2 password hashing, server sessions that expire after 12 hours, lockout after repeated failures.
- Security headers (CSP, `X-Frame-Options`, `nosniff`), parameterised SQL, escaped output.
- No secrets in the repository; configuration comes from environment variables.
- Automated tests cover the sale, return and purchase flows, batch rules and role enforcement.

---

## Stack

| Layer | Choice |
| --- | --- |
| Server | Node.js 22.13+, built-in `node:sqlite`, **zero npm dependencies** |
| Front end | Hand-written HTML, CSS and JavaScript, Arabic RTL, responsive |
| Storage | One SQLite file next to the app |
| Tests | `node:test` |

---

## Run it locally

Requires Node.js 22.13 or newer (it uses the built-in `node:sqlite`).

```bash
git clone https://github.com/hadysleam-afk/pharmacare.git
cd pharmacare
npm run seed        # optional: demo medicines, sales, suppliers, customers and users
ADMIN_PASSWORD='choose-a-password' npm start
# http://localhost:3000   (admin user: admin)
npm test
```

Environment variables: `PORT` (3000), `DB_FILE` (`data/pharmacare.db`), `ADMIN_USER` (`admin`), `ADMIN_PASSWORD`, `DEMO_PASSWORD` (seed only).

---

## Deploy the demo on Vercel

`build.js` writes the Vercel Build Output: one Node function that runs this app unchanged, with `public/` bundled next to it and every request routed to it.

```bash
node build.js
npx vercel deploy --prebuilt --prod    # first time: npx vercel link
npm run start:vercel                   # same entry point locally, on http://localhost:3000
```

Environment variables on the Vercel project: `DEMO_MODE=1`, `ADMIN_USER`, `ADMIN_PASSWORD` (required — the app refuses to start without it), `DEMO_PASSWORD` (optional; the cashier password is generated when it is unset).

Security: this repository contains no password. `ADMIN_PASSWORD` is set per deployment, and the login hint, the README and the Arabic run guide no longer print one.

Vercel allows writes only in `/tmp`, and `/tmp` belongs to one function instance and disappears with it. So each instance creates its own database on first use and seeds it with the demo data. That is fine for a demo, and wrong for real use: two instances can show different demo data, and a signed-in session lives in one instance's memory, so a request that lands on another instance sends the browser back to the login screen. A real pharmacy installs PharmaCare locally, see `دليل-التشغيل.md`.

---

## Author

**Hady Sleam** — full-stack developer (Node.js, Laravel, SQL).

- GitHub: [@hadysleam-afk](https://github.com/hadysleam-afk)
- Portfolio: [hady-portfolio.pages.dev](https://hady-portfolio.pages.dev)
- LinkedIn: [hady-sleam](https://www.linkedin.com/in/hady-sleam/)

---

## Honest limits

- Single pharmacy, no branches.
- In-memory sessions: a restart means signing in again.
- No HTTPS of its own — put it behind a reverse proxy for real use.
- Demo data resets when the free demo instance restarts; a real install keeps its SQLite file.
- The Windows start scripts have not yet been tested on a real Windows machine.
