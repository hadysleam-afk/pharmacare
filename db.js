'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS medicines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      generic TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      barcode TEXT UNIQUE,
      price REAL NOT NULL CHECK (price >= 0),
      min_stock INTEGER NOT NULL DEFAULT 10 CHECK (min_stock >= 0),
      active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      batch_no TEXT NOT NULL,
      expiry TEXT NOT NULL,
      qty INTEGER NOT NULL CHECK (qty >= 0),
      cost REAL NOT NULL DEFAULT 0,
      supplier TEXT NOT NULL DEFAULT '',
      received_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      opened_at TEXT NOT NULL,
      closed_at TEXT,
      opening_float REAL NOT NULL DEFAULT 0,
      expected_cash REAL,
      counted_cash REAL,
      difference REAL,
      note TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      total REAL NOT NULL,
      discount REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      paid REAL,
      change_due REAL NOT NULL DEFAULT 0,
      shift_id INTEGER REFERENCES shifts(id),
      customer TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS sale_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL REFERENCES sales(id),
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      batch_id INTEGER NOT NULL REFERENCES batches(id),
      qty INTEGER NOT NULL,
      price REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      pass_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'seller' CHECK (role IN ('admin','seller')),
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL DEFAULT '',
      company TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS customer_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      user_id INTEGER REFERENCES users(id),
      shift_id INTEGER REFERENCES shifts(id),
      amount REAL NOT NULL,
      method TEXT NOT NULL DEFAULT 'cash',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id INTEGER REFERENCES suppliers(id),
      user_id INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      total REAL NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS purchase_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL REFERENCES purchases(id),
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      batch_id INTEGER NOT NULL REFERENCES batches(id),
      qty INTEGER NOT NULL,
      cost REAL NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS returns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL REFERENCES sales(id),
      user_id INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      total REAL NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS return_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      return_id INTEGER NOT NULL REFERENCES returns(id),
      sale_item_id INTEGER NOT NULL REFERENCES sale_items(id),
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      batch_id INTEGER NOT NULL REFERENCES batches(id),
      qty INTEGER NOT NULL,
      price REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS writeoffs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id INTEGER NOT NULL REFERENCES batches(id),
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      qty INTEGER NOT NULL CHECK (qty > 0),
      cost REAL NOT NULL DEFAULT 0,
      reason TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      user_id INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      reversed_at TEXT,
      reversed_by INTEGER REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_batches_med ON batches(medicine_id, expiry);
    CREATE INDEX IF NOT EXISTS idx_writeoffs_batch ON writeoffs(batch_id);
    CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
    CREATE INDEX IF NOT EXISTS idx_return_items_sale_item ON return_items(sale_item_id);
    CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id);
    CREATE INDEX IF NOT EXISTS idx_shifts_user ON shifts(user_id, closed_at);
    CREATE INDEX IF NOT EXISTS idx_customer_payments ON customer_payments(customer_id);
  `);
  // Migrate databases created by v1: add the columns introduced in v2.
  const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  if (!cols('sales').includes('user_id')) db.exec('ALTER TABLE sales ADD COLUMN user_id INTEGER REFERENCES users(id)');
  if (!cols('sales').includes('customer_id')) db.exec('ALTER TABLE sales ADD COLUMN customer_id INTEGER REFERENCES customers(id)');
  if (!cols('batches').includes('supplier_id')) db.exec('ALTER TABLE batches ADD COLUMN supplier_id INTEGER REFERENCES suppliers(id)');
  if (!cols('batches').includes('purchase_id')) db.exec('ALTER TABLE batches ADD COLUMN purchase_id INTEGER REFERENCES purchases(id)');
  // v3: invoice discount, payment method, and cash-drawer shifts.
  if (!cols('sales').includes('discount')) db.exec('ALTER TABLE sales ADD COLUMN discount REAL NOT NULL DEFAULT 0');
  if (!cols('sales').includes('payment_method')) db.exec("ALTER TABLE sales ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'cash'");
  if (!cols('sales').includes('shift_id')) db.exec('ALTER TABLE sales ADD COLUMN shift_id INTEGER REFERENCES shifts(id)');
  // v4: what the customer actually paid (partial payment / change) and their running account.
  if (!cols('sales').includes('paid')) db.exec('ALTER TABLE sales ADD COLUMN paid REAL');
  if (!cols('sales').includes('change_due')) db.exec('ALTER TABLE sales ADD COLUMN change_due REAL NOT NULL DEFAULT 0');
  migrateToCairoTime(db, file);
  return db;
}

/* ---------- one-off Cairo time migration ----------
   Databases created before v3 stamped rows with SQLite's datetime('now'), which is UTC.
   v3 writes Cairo wall-clock time instead, and every screen reads the stored text as Cairo
   local. So a database that still holds UTC rows has to be converted once, or its history
   reads two hours late (three in Egypt's summer time).

   The conversion is not a flat +2: each stored UTC instant is converted with the real
   Africa/Cairo rules, so a July row moves three hours and a December row two.

   A fresh database is marked 'cairo' the first time it is opened, so only a database that
   already holds data is migrated, and the settings flag makes the migration run exactly once. */
const CAIRO_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const TIME_COLUMNS = [
  ['users', ['created_at']],
  ['customers', ['created_at']],
  ['suppliers', ['created_at']],
  ['batches', ['received_at']],
  ['purchases', ['created_at']],
  ['sales', ['created_at']],
  ['returns', ['created_at']],
  ['writeoffs', ['created_at']],
  ['customer_payments', ['created_at']],
  ['shifts', ['opened_at', 'closed_at']],
];
function utcToCairo(stamp) {
  const s = String(stamp || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s)) return null; // dates and free text stay as they are
  const d = new Date(s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return null;
  const p = {};
  for (const { type, value } of CAIRO_TIME.formatToParts(d)) p[type] = value;
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}
function migrateToCairoTime(db, file) {
  const mode = db.prepare("SELECT value FROM settings WHERE key = 'tz_mode'").get();
  if (mode) return { migrated: false, rows: 0 };
  const counted = (t) => { try { return db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n; } catch { return 0; } };
  const hasData = counted('users') + counted('sales') + counted('batches') + counted('purchases') > 0;
  if (!hasData) {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('tz_mode', 'cairo')").run();
    return { migrated: false, rows: 0, fresh: true };
  }
  let backup = null;
  if (file && file !== ':memory:' && fs.existsSync(file)) {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    backup = `${file}.pre-cairo-${stamp}.bak`;
    fs.copyFileSync(file, backup);
  }
  let rows = 0;
  db.exec('BEGIN');
  try {
    for (const [table, columns] of TIME_COLUMNS) {
      for (const col of columns) {
        let list = [];
        try { list = db.prepare(`SELECT id, ${col} AS ts FROM ${table} WHERE ${col} IS NOT NULL`).all(); } catch { continue; }
        const upd = db.prepare(`UPDATE ${table} SET ${col} = ? WHERE id = ?`);
        for (const r of list) {
          const fixed = utcToCairo(r.ts);
          if (fixed && fixed !== r.ts) { upd.run(fixed, r.id); rows++; }
        }
      }
    }
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('tz_mode', 'cairo')").run();
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return { migrated: true, rows, backup };
}

module.exports = { openDb, utcToCairo, migrateToCairoTime };
