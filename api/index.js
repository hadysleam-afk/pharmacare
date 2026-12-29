'use strict';
/*
  Vercel entry point for the PharmaCare demo. Every request is routed to this function
  (see build.js), so the app behaves exactly as it does on a normal Node host.

  Vercel's filesystem is read-only except /tmp, and /tmp belongs to one instance and is
  thrown away when that instance stops. So each instance gets its own SQLite file: the
  first request an instance handles creates /tmp/pharmacare/pharmacare.db and fills it
  with the demo data (the same seed.js the Render demo used). That is the "the demo data
  comes back on every restart" behaviour the Render demo already had, so no screen or API
  changes.

  Everything this file calls is the unchanged app: app.js is the HTTP layer, db.js owns the
  schema, seed.js writes the demo data, public/ is the UI.
*/
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('../db');
const { createApp } = require('../app');
const { seed } = require('../seed');

const DB_FILE = process.env.DB_FILE || '/tmp/pharmacare/pharmacare.db';
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
/* There is no built-in password here. A default written into this repository is a password
   anyone can read, so this entry point refuses to start without ADMIN_PASSWORD instead of
   falling back to a published one. DEMO_PASSWORD (the cashier account) stays optional:
   seed.js generates a random password for it when the variable is not set. */
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || '';
if (!ADMIN_PASSWORD) {
  throw new Error('ADMIN_PASSWORD is required (the demo admin password) — there is no default.');
}

/* The router sends the real path in a header (and in __path), because a routed request
   reaches the function as /index instead of the URL the browser asked for. */
function realUrl(req) {
  const raw = req.url || '/';
  const mark = raw.indexOf('?');
  const params = new URLSearchParams(mark < 0 ? '' : raw.slice(mark + 1));
  const target = req.headers['x-original-path'] || params.get('__path');
  params.delete('__path');
  const query = params.toString();
  if (!target) return query ? raw.split('?')[0] + '?' + query : raw;
  return target + (query ? '?' + query : '');
}

let server = null;

function build() {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  const db = openDb(DB_FILE);
  if (process.env.DEMO_MODE === '1') {
    try {
      seed(db, { adminUser: ADMIN_USER, adminPassword: ADMIN_PASSWORD, cashierPassword: DEMO_PASSWORD });
    } catch (e) {
      // A half-seeded file would look "already seeded" to the next attempt, so drop it.
      try { db.close(); } catch {}
      try { fs.unlinkSync(DB_FILE); } catch {}
      throw e;
    }
  }
  return createApp({ db, adminUser: ADMIN_USER, adminPassword: ADMIN_PASSWORD });
}

function app() {
  if (!server) server = build();
  return server;
}

/* Vercel hands us a Node (req, res) pair; the app is an http.Server, so its request
   listener is all we need to run it. */
module.exports = function handler(req, res) {
  req.url = realUrl(req);
  app().emit('request', req, res);
};
module.exports.app = app;

/* `node api/index.js` runs the same entry locally, which is how this was tested. */
if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  app().listen(port, '0.0.0.0', () => console.log(`PharmaCare (Vercel entry) on http://localhost:${port}`));
}
