'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
// Baseline security headers for every response (API + static + downloads).
const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
};
const NEAR_DAYS = 60;
const ROLES = ['admin', 'seller'];

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const isInt = (n) => Number.isInteger(n);
const round2 = (n) => Math.round(n * 100) / 100;

const hashPassword = (password, salt) => crypto.pbkdf2Sync(String(password), salt, 100000, 32, 'sha256').toString('hex');
const newSalt = () => crypto.randomBytes(16).toString('hex');

function createApp({ db, adminUser, adminPassword }) {
  const sessions = new Map(); // token -> { user: {id, username, role}, exp: epochMs }
  const SESSION_TTL = 12 * 3600 * 1000; // 12 hours, sliding
  const loginFails = new Map(); // ip -> { n, resetAt }
  const LOGIN_MAX_FAILS = 10, LOGIN_WINDOW = 10 * 60 * 1000;

  function clientIp(req) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return fwd || (req.socket && req.socket.remoteAddress) || 'unknown';
  }
  function loginLimited(ip) {
    const r = loginFails.get(ip);
    if (!r) return false;
    if (Date.now() > r.resetAt) { loginFails.delete(ip); return false; }
    return r.n >= LOGIN_MAX_FAILS;
  }
  function loginFailed(ip) {
    const r = loginFails.get(ip);
    if (!r || Date.now() > r.resetAt) loginFails.set(ip, { n: 1, resetAt: Date.now() + LOGIN_WINDOW });
    else r.n++;
  }
  function getSession(token) {
    const s = sessions.get(token);
    if (!s) return null;
    if (s.exp < Date.now()) { sessions.delete(token); return null; }
    s.exp = Date.now() + SESSION_TTL; // sliding renewal
    return s.user;
  }
  setInterval(() => {
    const now = Date.now();
    for (const [t, s] of sessions) if (s.exp < now) sessions.delete(t);
    for (const [ip, r] of loginFails) if (r.resetAt < now) loginFails.delete(ip);
  }, 10 * 60 * 1000).unref();

  const q = (sql, ...p) => db.prepare(sql).all(...p);
  const one = (sql, ...p) => db.prepare(sql).get(...p);
  const run = (sql, ...p) => db.prepare(sql).run(...p);
  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };

  /* ---------- users & auth ---------- */
  function insertUser(username, password, role) {
    const salt = newSalt();
    const r = run('INSERT INTO users (username, pass_hash, salt, role) VALUES (?,?,?,?)', username, hashPassword(password, salt), salt, role);
    return one('SELECT id, username, role, active, created_at FROM users WHERE id = ?', r.lastInsertRowid);
  }
  // First run: bootstrap the admin account from the environment.
  if (!one('SELECT id FROM users LIMIT 1')) insertUser(adminUser, adminPassword, 'admin');

  function checkLogin(username, password) {
    const u = one('SELECT * FROM users WHERE username = ? AND active = 1', String(username || ''));
    if (!u) return null;
    const a = Buffer.from(hashPassword(password, u.salt), 'hex'), e = Buffer.from(u.pass_hash, 'hex');
    return a.length === e.length && crypto.timingSafeEqual(a, e) ? { id: u.id, username: u.username, role: u.role } : null;
  }

  function validateNewUser(b) {
    const username = String(b.username || '').trim();
    if (username.length < 3 || username.length > 40) throw new HttpError(400, 'اسم المستخدم لازم يكون من 3 إلى 40 حرفًا');
    if (typeof b.password !== 'string' || b.password.length < 6) throw new HttpError(400, 'كلمة المرور 6 أحرف على الأقل');
    if (!ROLES.includes(b.role)) throw new HttpError(400, 'الدور غير صحيح');
    return { username, password: b.password, role: b.role };
  }

  /* ---------- medicines & stock ---------- */
  const medicineSelect = `
    SELECT m.*,
      COALESCE((SELECT SUM(qty) FROM batches b WHERE b.medicine_id = m.id AND b.expiry >= ?), 0) AS stock,
      COALESCE((SELECT SUM(qty) FROM batches b WHERE b.medicine_id = m.id AND b.expiry < ?), 0) AS expired_qty,
      (SELECT MIN(expiry) FROM batches b WHERE b.medicine_id = m.id AND b.qty > 0 AND b.expiry >= ?) AS next_expiry
    FROM medicines m`;

  function listMedicines(search, limit) {
    const t = today();
    let sql = medicineSelect + ' WHERE m.active = 1';
    const params = [t, t, t];
    if (search) {
      sql += ' AND (m.name LIKE ? OR m.generic LIKE ? OR m.barcode = ?)';
      params.push(`%${search}%`, `%${search}%`, search);
    }
    sql += ' ORDER BY m.name';
    if (limit && isInt(limit) && limit > 0) { sql += ' LIMIT ?'; params.push(limit); }
    return q(sql, ...params);
  }
  function findMedicineByBarcode(barcode) {
    const t = today();
    return one(medicineSelect + ' WHERE m.active = 1 AND m.barcode = ?', t, t, t, String(barcode || '').trim());
  }

  function validateMedicine(b) {
    if (!b || typeof b.name !== 'string' || !b.name.trim()) throw new HttpError(400, 'اسم الدواء مطلوب');
    const price = Number(b.price);
    if (!Number.isFinite(price) || price < 0) throw new HttpError(400, 'السعر غير صحيح');
    const min = b.min_stock === undefined || b.min_stock === '' ? 10 : Number(b.min_stock);
    if (!isInt(min) || min < 0) throw new HttpError(400, 'الحد الأدنى للمخزون غير صحيح');
    return {
      name: b.name.trim(), generic: String(b.generic || '').trim(), category: String(b.category || '').trim(),
      barcode: b.barcode ? String(b.barcode).trim() : null, price, min_stock: min,
    };
  }

  function validateBatchInput(medicineId, b) {
    const med = one('SELECT id FROM medicines WHERE id = ? AND active = 1', medicineId);
    if (!med) throw new HttpError(404, 'الدواء غير موجود');
    const qty = Number(b.qty);
    if (!isInt(qty) || qty <= 0) throw new HttpError(400, 'الكمية لازم تكون رقم صحيح أكبر من صفر');
    if (!isDate(b.expiry)) throw new HttpError(400, 'تاريخ الصلاحية غير صحيح (YYYY-MM-DD)');
    if (b.expiry < today()) throw new HttpError(400, 'لا يمكن استلام دفعة منتهية الصلاحية');
    const cost = b.cost === undefined || b.cost === '' ? 0 : Number(b.cost);
    if (!Number.isFinite(cost) || cost < 0) throw new HttpError(400, 'سعر التكلفة غير صحيح');
    return { qty, expiry: b.expiry, cost, batchNo: String(b.batch_no || '').trim() || 'B-' + Date.now().toString(36).toUpperCase() };
  }

  function insertBatch(medicineId, b, { supplierId = null, purchaseId = null } = {}) {
    const v = validateBatchInput(medicineId, b);
    const r = run('INSERT INTO batches (medicine_id, batch_no, expiry, qty, cost, supplier, supplier_id, purchase_id) VALUES (?,?,?,?,?,?,?,?)',
      medicineId, v.batchNo, v.expiry, v.qty, v.cost, String(b.supplier || '').trim(), supplierId, purchaseId);
    return one('SELECT * FROM batches WHERE id = ?', r.lastInsertRowid);
  }

  /* ---------- customers & suppliers (find-or-create by name) ---------- */
  function findOrCreateCustomer(name) {
    const n = String(name || '').trim();
    if (!n) return null;
    const found = one('SELECT id FROM customers WHERE name = ?', n);
    if (found) return found.id;
    try {
      return Number(run('INSERT INTO customers (name) VALUES (?)', n).lastInsertRowid);
    } catch (e) {
      if (/UNIQUE/.test(e.message)) return one('SELECT id FROM customers WHERE name = ?', n).id;
      throw e;
    }
  }
  function findOrCreateSupplier(name) {
    const n = String(name || '').trim();
    if (!n) return null;
    const found = one('SELECT id FROM suppliers WHERE name = ?', n);
    if (found) return found.id;
    try {
      return Number(run('INSERT INTO suppliers (name) VALUES (?)', n).lastInsertRowid);
    } catch (e) {
      if (/UNIQUE/.test(e.message)) return one('SELECT id FROM suppliers WHERE name = ?', n).id;
      throw e;
    }
  }

  /* ---------- sales ---------- */
  // Sell using FEFO (first expiry, first out). Expired batches are never sold.
  function createSale(body, user) {
    const items = body && body.items;
    if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'الفاتورة فاضية');
    const merged = new Map();
    for (const it of items) {
      const id = Number(it.medicine_id), qty = Number(it.qty);
      if (!isInt(id) || !isInt(qty) || qty <= 0) throw new HttpError(400, 'بيانات الصنف غير صحيحة');
      merged.set(id, (merged.get(id) || 0) + qty);
    }
    const customerName = String(body.customer || '').trim();
    return tx(() => {
      const lines = [];
      let total = 0;
      for (const [medId, need] of merged) {
        const med = one('SELECT * FROM medicines WHERE id = ? AND active = 1', medId);
        if (!med) throw new HttpError(404, 'صنف غير موجود');
        const batches = q('SELECT * FROM batches WHERE medicine_id = ? AND qty > 0 AND expiry >= ? ORDER BY expiry, id', medId, today());
        const avail = batches.reduce((s, b) => s + b.qty, 0);
        if (avail < need) throw new HttpError(409, `المخزون غير كاف لـ ${med.name} (المتاح ${avail})`);
        let left = need;
        for (const b of batches) {
          if (left === 0) break;
          const take = Math.min(left, b.qty);
          lines.push({ med, batch: b, take });
          left -= take;
        }
        total += med.price * need;
      }
      total = round2(total);
      const customerId = findOrCreateCustomer(customerName);
      const sale = run('INSERT INTO sales (total, customer, customer_id, user_id) VALUES (?,?,?,?)', total, customerName, customerId, user.id);
      for (const l of lines) {
        run('UPDATE batches SET qty = qty - ? WHERE id = ?', l.take, l.batch.id);
        run('INSERT INTO sale_items (sale_id, medicine_id, batch_id, qty, price) VALUES (?,?,?,?,?)',
          sale.lastInsertRowid, l.med.id, l.batch.id, l.take, l.med.price);
      }
      return getSale(Number(sale.lastInsertRowid));
    });
  }

  function getSale(id) {
    const sale = one(`SELECT s.*, u.username AS cashier,
        COALESCE((SELECT SUM(r.total) FROM returns r WHERE r.sale_id = s.id), 0) AS refunded
      FROM sales s LEFT JOIN users u ON u.id = s.user_id WHERE s.id = ?`, id);
    if (!sale) throw new HttpError(404, 'الفاتورة غير موجودة');
    sale.items = q(`SELECT si.id, si.qty, si.price, m.name, b.batch_no, b.expiry,
        COALESCE((SELECT SUM(ri.qty) FROM return_items ri WHERE ri.sale_item_id = si.id), 0) AS returned
      FROM sale_items si JOIN medicines m ON m.id = si.medicine_id JOIN batches b ON b.id = si.batch_id WHERE si.sale_id = ?`, id);
    return sale;
  }

  function listSales() {
    return q(`SELECT s.*, u.username AS cashier,
        (SELECT SUM(qty) FROM sale_items WHERE sale_id = s.id) AS items,
        COALESCE((SELECT SUM(r.total) FROM returns r WHERE r.sale_id = s.id), 0) AS refunded
      FROM sales s LEFT JOIN users u ON u.id = s.user_id ORDER BY s.id DESC LIMIT 100`);
  }

  /* ---------- returns ---------- */
  function createReturn(saleId, body, user) {
    const sale = one('SELECT * FROM sales WHERE id = ?', saleId);
    if (!sale) throw new HttpError(404, 'الفاتورة غير موجودة');
    const items = body && body.items;
    if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'حدد الأصناف المرتجعة');
    const reason = String(body.reason || '').trim();
    return tx(() => {
      const lines = [];
      let total = 0;
      for (const it of items) {
        const siId = Number(it.sale_item_id), qty = Number(it.qty);
        if (!isInt(siId) || !isInt(qty) || qty <= 0) throw new HttpError(400, 'بيانات المرتجع غير صحيحة');
        const si = one(`SELECT si.*, b.expiry, m.name FROM sale_items si
          JOIN batches b ON b.id = si.batch_id JOIN medicines m ON m.id = si.medicine_id WHERE si.id = ? AND si.sale_id = ?`, siId, saleId);
        if (!si) throw new HttpError(404, 'صنف غير موجود في الفاتورة');
        const already = one('SELECT COALESCE(SUM(qty),0) AS n FROM return_items WHERE sale_item_id = ?', siId).n;
        if (qty > si.qty - already) throw new HttpError(409, `المرتجع من ${si.name} أكبر من المباع المتبقي (${si.qty - already})`);
        lines.push({ si, qty });
        total += qty * si.price;
      }
      total = round2(total);
      const ret = run('INSERT INTO returns (sale_id, user_id, total, reason) VALUES (?,?,?,?)', saleId, user.id, total, reason);
      for (const { si, qty } of lines) {
        run('INSERT INTO return_items (return_id, sale_item_id, medicine_id, batch_id, qty, price) VALUES (?,?,?,?,?,?)',
          ret.lastInsertRowid, si.id, si.medicine_id, si.batch_id, qty, si.price);
        // Restock only if the batch is still valid; expired stock is written off, not resold.
        if (si.expiry >= today()) run('UPDATE batches SET qty = qty + ? WHERE id = ?', qty, si.batch_id);
      }
      return getReturn(Number(ret.lastInsertRowid));
    });
  }

  function getReturn(id) {
    const ret = one(`SELECT r.*, u.username AS cashier FROM returns r LEFT JOIN users u ON u.id = r.user_id WHERE r.id = ?`, id);
    if (!ret) throw new HttpError(404, 'المرتجع غير موجود');
    ret.items = q(`SELECT ri.qty, ri.price, m.name, b.batch_no FROM return_items ri
      JOIN medicines m ON m.id = ri.medicine_id JOIN batches b ON b.id = ri.batch_id WHERE ri.return_id = ?`, id);
    return ret;
  }

  function listReturns() {
    return q(`SELECT r.*, u.username AS cashier, s.customer FROM returns r
      LEFT JOIN users u ON u.id = r.user_id JOIN sales s ON s.id = r.sale_id ORDER BY r.id DESC LIMIT 100`);
  }

  /* ---------- purchases ---------- */
  function createPurchase(body, user) {
    const items = body && body.items;
    if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'فاتورة الشراء فاضية');
    return tx(() => {
      let supplierId = body.supplier_id ? Number(body.supplier_id) : null;
      if (supplierId) {
        if (!one('SELECT id FROM suppliers WHERE id = ?', supplierId)) throw new HttpError(404, 'المورد غير موجود');
      } else {
        supplierId = findOrCreateSupplier(body.supplier);
      }
      const seen = new Set();
      const lines = [];
      for (const it of items) {
        const medId = Number(it.medicine_id);
        if (!isInt(medId)) throw new HttpError(400, 'بيانات الصنف غير صحيحة');
        if (seen.has(medId)) throw new HttpError(400, 'نفس الدواء مكرر في الفاتورة، ادمج الكمية في سطر واحد');
        seen.add(medId);
        const v = validateBatchInput(medId, it);
        lines.push({ medId, v });
      }
      const total = round2(lines.reduce((s, l) => s + l.v.qty * l.v.cost, 0));
      const p = run('INSERT INTO purchases (supplier_id, user_id, total) VALUES (?,?,?)', supplierId, user.id, total);
      const supplierName = supplierId ? one('SELECT name FROM suppliers WHERE id = ?', supplierId).name : '';
      for (const l of lines) {
        const batch = insertBatch(l.medId, { qty: l.v.qty, expiry: l.v.expiry, cost: l.v.cost, batch_no: l.v.batchNo, supplier: supplierName },
          { supplierId, purchaseId: Number(p.lastInsertRowid) });
        run('INSERT INTO purchase_items (purchase_id, medicine_id, batch_id, qty, cost) VALUES (?,?,?,?,?)',
          p.lastInsertRowid, l.medId, batch.id, l.v.qty, l.v.cost);
      }
      return getPurchase(Number(p.lastInsertRowid));
    });
  }

  function getPurchase(id) {
    const p = one(`SELECT p.*, s.name AS supplier_name, u.username AS created_by FROM purchases p
      LEFT JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN users u ON u.id = p.user_id WHERE p.id = ?`, id);
    if (!p) throw new HttpError(404, 'فاتورة الشراء غير موجودة');
    p.items = q(`SELECT pi.qty, pi.cost, m.name, b.batch_no, b.expiry FROM purchase_items pi
      JOIN medicines m ON m.id = pi.medicine_id JOIN batches b ON b.id = pi.batch_id WHERE pi.purchase_id = ?`, id);
    return p;
  }

  function listPurchases() {
    return q(`SELECT p.*, s.name AS supplier_name, u.username AS created_by,
        (SELECT SUM(qty) FROM purchase_items WHERE purchase_id = p.id) AS items
      FROM purchases p LEFT JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN users u ON u.id = p.user_id
      ORDER BY p.id DESC LIMIT 100`);
  }

  /* ---------- alerts & dashboard ---------- */
  function alerts() {
    const t = today();
    const lowStock = q(medicineSelect + ' WHERE m.active = 1', t, t, t).filter((m) => m.stock <= m.min_stock);
    const nearExpiry = q(`SELECT b.id, b.batch_no, b.expiry, b.qty, m.name FROM batches b JOIN medicines m ON m.id = b.medicine_id
      WHERE b.qty > 0 AND b.expiry >= ? AND b.expiry <= ? ORDER BY b.expiry`, t, addDays(NEAR_DAYS));
    const expired = q(`SELECT b.id, b.batch_no, b.expiry, b.qty, m.name FROM batches b JOIN medicines m ON m.id = b.medicine_id
      WHERE b.qty > 0 AND b.expiry < ? ORDER BY b.expiry`, t);
    return { lowStock, nearExpiry, expired, nearDays: NEAR_DAYS };
  }

  function dashboard() {
    const a = alerts();
    const t = today();
    const day = one("SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS total FROM sales WHERE date(created_at) = ?", t);
    const month = one("SELECT COALESCE(SUM(total),0) AS total FROM sales WHERE strftime('%Y-%m', created_at) = ?", t.slice(0, 7));
    const stockValue = one('SELECT COALESCE(SUM(b.qty * m.price),0) AS v FROM batches b JOIN medicines m ON m.id = b.medicine_id WHERE b.expiry >= ?', t).v;
    const expiredLoss = one('SELECT COALESCE(SUM(b.qty * b.cost),0) AS v FROM batches b WHERE b.expiry < ?', t).v;
    const top = q(`SELECT m.name, SUM(si.qty) AS qty FROM sale_items si JOIN medicines m ON m.id = si.medicine_id
      GROUP BY m.id ORDER BY qty DESC LIMIT 5`);
    const rows = q("SELECT date(created_at) AS d, SUM(total) AS total, COUNT(*) AS n FROM sales WHERE date(created_at) >= ? GROUP BY d", addDays(-6));
    const byDay = new Map(rows.map((r) => [r.d, r]));
    const daily = [];
    for (let i = 6; i >= 0; i--) {
      const d = addDays(-i);
      const r = byDay.get(d);
      daily.push({ date: d, total: r ? r.total : 0, invoices: r ? r.n : 0 });
    }
    const totalMeds = one('SELECT COUNT(*) AS n FROM medicines WHERE active = 1').n;
    return {
      daily,
      stockStatus: { ok: Math.max(0, totalMeds - a.lowStock.length), low: a.lowStock.length, expired: a.expired.length },
      medicines: totalMeds,
      todaySales: day.total, todayInvoices: day.n, monthSales: month.total, stockValue, expiredLoss,
      lowStockCount: a.lowStock.length, nearExpiryCount: a.nearExpiry.length, expiredCount: a.expired.length, top,
    };
  }

  /* ---------- reports ---------- */
  function salesReport(from, to) {
    if (!isDate(from) || !isDate(to)) throw new HttpError(400, 'حدد تاريخ البداية والنهاية (YYYY-MM-DD)');
    if (from > to) throw new HttpError(400, 'تاريخ البداية بعد تاريخ النهاية');
    const spanDays = Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
    if (spanDays > 366) throw new HttpError(400, 'الفترة أطول من سنة');
    const totals = one(`SELECT COUNT(*) AS invoices, COALESCE(SUM(total),0) AS revenue FROM sales
      WHERE date(created_at) >= ? AND date(created_at) <= ?`, from, to);
    const returned = one(`SELECT COALESCE(SUM(r.total),0) AS v FROM returns r WHERE date(r.created_at) >= ? AND date(r.created_at) <= ?`, from, to).v;
    const cogs = one(`SELECT COALESCE(SUM(si.qty * b.cost),0) AS v FROM sale_items si
      JOIN sales s ON s.id = si.sale_id JOIN batches b ON b.id = si.batch_id
      WHERE date(s.created_at) >= ? AND date(s.created_at) <= ?`, from, to).v;
    const rows = q(`SELECT date(created_at) AS d, SUM(total) AS total, COUNT(*) AS n FROM sales
      WHERE date(created_at) >= ? AND date(created_at) <= ? GROUP BY d`, from, to);
    const retRows = q(`SELECT date(created_at) AS d, SUM(total) AS total FROM returns
      WHERE date(created_at) >= ? AND date(created_at) <= ? GROUP BY d`, from, to);
    const byDay = new Map(rows.map((r) => [r.d, r]));
    const retByDay = new Map(retRows.map((r) => [r.d, r.total]));
    const daily = [];
    for (let i = 0; i <= spanDays; i++) {
      const d = new Date(Date.parse(from) + i * 86400000).toISOString().slice(0, 10);
      const r = byDay.get(d);
      daily.push({ date: d, total: r ? r.total : 0, invoices: r ? r.n : 0, returned: retByDay.get(d) || 0 });
    }
    const top = q(`SELECT m.name, SUM(si.qty) AS qty, SUM(si.qty * si.price) AS revenue FROM sale_items si
      JOIN sales s ON s.id = si.sale_id JOIN medicines m ON m.id = si.medicine_id
      WHERE date(s.created_at) >= ? AND date(s.created_at) <= ? GROUP BY m.id ORDER BY qty DESC LIMIT 10`, from, to);
    const categories = q(`SELECT COALESCE(NULLIF(m.category,''),'غير مصنف') AS category, SUM(si.qty * si.price) AS revenue, SUM(si.qty) AS qty
      FROM sale_items si JOIN sales s ON s.id = si.sale_id JOIN medicines m ON m.id = si.medicine_id
      WHERE date(s.created_at) >= ? AND date(s.created_at) <= ? GROUP BY category ORDER BY revenue DESC`, from, to);
    return {
      range: { from, to },
      revenue: totals.revenue, invoices: totals.invoices, returned,
      net: round2(totals.revenue - returned),
      profit: round2(totals.revenue - returned - cogs),
      avgInvoice: totals.invoices ? round2(totals.revenue / totals.invoices) : 0,
      daily, top, categories,
    };
  }

  /* ---------- CSV export ---------- */
  const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const toCsv = (header, rows) => '\uFEFF' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

  function exportSales(from, to) {
    if (!isDate(from) || !isDate(to) || from > to) throw new HttpError(400, 'فترة غير صحيحة');
    const rows = q(`SELECT s.id, s.created_at, s.customer, u.username AS cashier, s.total,
        (SELECT SUM(qty) FROM sale_items WHERE sale_id = s.id) AS items,
        COALESCE((SELECT SUM(r.total) FROM returns r WHERE r.sale_id = s.id), 0) AS refunded
      FROM sales s LEFT JOIN users u ON u.id = s.user_id
      WHERE date(s.created_at) >= ? AND date(s.created_at) <= ? ORDER BY s.id`, from, to);
    return toCsv(['رقم الفاتورة', 'التاريخ (UTC)', 'العميل', 'الكاشير', 'عدد الوحدات', 'الإجمالي', 'المرتجع', 'الصافي'],
      rows.map((r) => [r.id, r.created_at, r.customer, r.cashier || '', r.items, r.total, r.refunded, round2(r.total - r.refunded)]));
  }

  function exportInventory() {
    return toCsv(['الصنف', 'الاسم العلمي', 'التصنيف', 'الباركود', 'سعر البيع', 'المخزون الصالح', 'كمية منتهية', 'أقرب انتهاء', 'حد التنبيه'],
      listMedicines().map((m) => [m.name, m.generic, m.category, m.barcode || '', m.price, m.stock, m.expired_qty, m.next_expiry || '', m.min_stock]));
  }

  function exportPurchases() {
    const rows = q(`SELECT p.id, p.created_at, s.name AS supplier, m.name AS medicine, b.batch_no, b.expiry, pi.qty, pi.cost
      FROM purchase_items pi JOIN purchases p ON p.id = pi.purchase_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id JOIN medicines m ON m.id = pi.medicine_id JOIN batches b ON b.id = pi.batch_id
      ORDER BY p.id DESC`);
    return toCsv(['فاتورة الشراء', 'التاريخ (UTC)', 'المورد', 'الصنف', 'التشغيلة', 'الانتهاء', 'الكمية', 'تكلفة الوحدة', 'الإجمالي'],
      rows.map((r) => [r.id, r.created_at, r.supplier || '', r.medicine, r.batch_no, r.expiry, r.qty, r.cost, round2(r.qty * r.cost)]));
  }


  /* ---------- stock import (CSV / Excel) ---------- */
  const IMPORT_HEADERS = ['الاسم', 'الاسم العلمي', 'التصنيف', 'الباركود', 'سعر البيع', 'حد التنبيه', 'الكمية', 'رقم التشغيلة', 'تاريخ الانتهاء', 'تكلفة الوحدة', 'المورد'];
  const IMPORT_EXAMPLE = ['Paracetamol 500mg', 'Paracetamol', 'مسكنات', '6221000000017', '15', '20', '100', 'B-1001', addDays(365), '9.5', 'المتحدة للأدوية'];
  const HEADER_ALIASES = {
    name: ['الاسم', 'اسم الدواء', 'الصنف', 'name'],
    generic: ['الاسم العلمي', 'generic'],
    category: ['التصنيف', 'category'],
    barcode: ['الباركود', 'barcode'],
    price: ['سعر البيع', 'السعر', 'price'],
    min_stock: ['حد التنبيه', 'الحد الأدنى', 'الحد الأدنى للمخزون', 'min_stock'],
    qty: ['الكمية', 'qty', 'quantity'],
    batch_no: ['رقم التشغيلة', 'التشغيلة', 'رقم التشغيله', 'batch', 'batch_no'],
    expiry: ['تاريخ الانتهاء', 'الصلاحية', 'تاريخ الصلاحية', 'expiry'],
    cost: ['تكلفة الوحدة', 'التكلفة', 'cost'],
    supplier: ['المورد', 'supplier'],
  };
  const normHeader = (h) => String(h || '').trim().toLowerCase().replace(/\s+/g, ' ');
  function mapHeaders(headerRow) {
    const idx = {};
    headerRow.forEach((h, i) => {
      const n = normHeader(h);
      for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
        if (idx[key] === undefined && aliases.some((a) => normHeader(a) === n)) idx[key] = i;
      }
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
// Baseline security headers for every response (API + static + downloads).
const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
};
const NEAR_DAYS = 60;
const ROLES = ['admin', 'seller'];

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const isInt = (n) => Number.isInteger(n);
const round2 = (n) => Math.round(n * 100) / 100;

const hashPassword = (password, salt) => crypto.pbkdf2Sync(String(password), salt, 100000, 32, 'sha256').toString('hex');
const newSalt = () => crypto.randomBytes(16).toString('hex');

function createApp({ db, adminUser, adminPassword }) {
  const sessions = new Map(); // token -> { user: {id, username, role}, exp: epochMs }
  const SESSION_TTL = 12 * 3600 * 1000; // 12 hours, sliding
  const loginFails = new Map(); // ip -> { n, resetAt }
  const LOGIN_MAX_FAILS = 10, LOGIN_WINDOW = 10 * 60 * 1000;

  function clientIp(req) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return fwd || (req.socket && req.socket.remoteAddress) || 'unknown';
  }
  function loginLimited(ip) {
    const r = loginFails.get(ip);
    if (!r) return false;
    if (Date.now() > r.resetAt) { loginFails.delete(ip); return false; }
    return r.n >= LOGIN_MAX_FAILS;
  }
  function loginFailed(ip) {
    const r = loginFails.get(ip);
    if (!r || Date.now() > r.resetAt) loginFails.set(ip, { n: 1, resetAt: Date.now() + LOGIN_WINDOW });
    else r.n++;
  }
  function getSession(token) {
    const s = sessions.get(token);
    if (!s) return null;
    if (s.exp < Date.now()) { sessions.delete(token); return null; }
    s.exp = Date.now() + SESSION_TTL; // sliding renewal
    return s.user;
  }
  setInterval(() => {
    const now = Date.now();
    for (const [t, s] of sessions) if (s.exp < now) sessions.delete(t);
    for (const [ip, r] of loginFails) if (r.resetAt < now) loginFails.delete(ip);
  }, 10 * 60 * 1000).unref();

  const q = (sql, ...p) => db.prepare(sql).all(...p);
  const one = (sql, ...p) => db.prepare(sql).get(...p);
  const run = (sql, ...p) => db.prepare(sql).run(...p);
  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };

  /* ---------- users & auth ---------- */
  function insertUser(username, password, role) {
    const salt = newSalt();
    const r = run('INSERT INTO users (username, pass_hash, salt, role) VALUES (?,?,?,?)', username, hashPassword(password, salt), salt, role);
    return one('SELECT id, username, role, active, created_at FROM users WHERE id = ?', r.lastInsertRowid);
  }
  // First run: bootstrap the admin account from the environment.
  if (!one('SELECT id FROM users LIMIT 1')) insertUser(adminUser, adminPassword, 'admin');

  function checkLogin(username, password) {
    const u = one('SELECT * FROM users WHERE username = ? AND active = 1', String(username || ''));
    if (!u) return null;
    const a = Buffer.from(hashPassword(password, u.salt), 'hex'), e = Buffer.from(u.pass_hash, 'hex');
    return a.length === e.length && crypto.timingSafeEqual(a, e) ? { id: u.id, username: u.username, role: u.role } : null;
  }

  function validateNewUser(b) {
    const username = String(b.username || '').trim();
    if (username.length < 3 || username.length > 40) throw new HttpError(400, 'اسم المستخدم لازم يكون من 3 إلى 40 حرفًا');
    if (typeof b.password !== 'string' || b.password.length < 6) throw new HttpError(400, 'كلمة المرور 6 أحرف على الأقل');
    if (!ROLES.includes(b.role)) throw new HttpError(400, 'الدور غير صحيح');
    return { username, password: b.password, role: b.role };
  }

  /* ---------- medicines & stock ---------- */
  const medicineSelect = `
    SELECT m.*,
      COALESCE((SELECT SUM(qty) FROM batches b WHERE b.medicine_id = m.id AND b.expiry >= ?), 0) AS stock,
      COALESCE((SELECT SUM(qty) FROM batches b WHERE b.medicine_id = m.id AND b.expiry < ?), 0) AS expired_qty,
      (SELECT MIN(expiry) FROM batches b WHERE b.medicine_id = m.id AND b.qty > 0 AND b.expiry >= ?) AS next_expiry
    FROM medicines m`;

  function listMedicines(search, limit) {
    const t = today();
    let sql = medicineSelect + ' WHERE m.active = 1';
    const params = [t, t, t];
    if (search) {
      sql += ' AND (m.name LIKE ? OR m.generic LIKE ? OR m.barcode = ?)';
      params.push(`%${search}%`, `%${search}%`, search);
    }
    sql += ' ORDER BY m.name';
    if (limit && isInt(limit) && limit > 0) { sql += ' LIMIT ?'; params.push(limit); }
    return q(sql, ...params);
  }
  function findMedicineByBarcode(barcode) {
    const t = today();
    return one(medicineSelect + ' WHERE m.active = 1 AND m.barcode = ?', t, t, t, String(barcode || '').trim());
  }

  function validateMedicine(b) {
    if (!b || typeof b.name !== 'string' || !b.name.trim()) throw new HttpError(400, 'اسم الدواء مطلوب');
    const price = Number(b.price);
    if (!Number.isFinite(price) || price < 0) throw new HttpError(400, 'السعر غير صحيح');
    const min = b.min_stock === undefined || b.min_stock === '' ? 10 : Number(b.min_stock);
    if (!isInt(min) || min < 0) throw new HttpError(400, 'الحد الأدنى للمخزون غير صحيح');
    return {
      name: b.name.trim(), generic: String(b.generic || '').trim(), category: String(b.category || '').trim(),
      barcode: b.barcode ? String(b.barcode).trim() : null, price, min_stock: min,
    };
  }

  function validateBatchInput(medicineId, b) {
    const med = one('SELECT id FROM medicines WHERE id = ? AND active = 1', medicineId);
    if (!med) throw new HttpError(404, 'الدواء غير موجود');
    const qty = Number(b.qty);
    if (!isInt(qty) || qty <= 0) throw new HttpError(400, 'الكمية لازم تكون رقم صحيح أكبر من صفر');
    if (!isDate(b.expiry)) throw new HttpError(400, 'تاريخ الصلاحية غير صحيح (YYYY-MM-DD)');
    if (b.expiry < today()) throw new HttpError(400, 'لا يمكن استلام دفعة منتهية الصلاحية');
    const cost = b.cost === undefined || b.cost === '' ? 0 : Number(b.cost);
    if (!Number.isFinite(cost) || cost < 0) throw new HttpError(400, 'سعر التكلفة غير صحيح');
    return { qty, expiry: b.expiry, cost, batchNo: String(b.batch_no || '').trim() || 'B-' + Date.now().toString(36).toUpperCase() };
  }

  function insertBatch(medicineId, b, { supplierId = null, purchaseId = null } = {}) {
    const v = validateBatchInput(medicineId, b);
    const r = run('INSERT INTO batches (medicine_id, batch_no, expiry, qty, cost, supplier, supplier_id, purchase_id) VALUES (?,?,?,?,?,?,?,?)',
      medicineId, v.batchNo, v.expiry, v.qty, v.cost, String(b.supplier || '').trim(), supplierId, purchaseId);
    return one('SELECT * FROM batches WHERE id = ?', r.lastInsertRowid);
  }

  /* ---------- customers & suppliers (find-or-create by name) ---------- */
  function findOrCreateCustomer(name) {
    const n = String(name || '').trim();
    if (!n) return null;
    const found = one('SELECT id FROM customers WHERE name = ?', n);
    if (found) return found.id;
    try {
      return Number(run('INSERT INTO customers (name) VALUES (?)', n).lastInsertRowid);
    } catch (e) {
      if (/UNIQUE/.test(e.message)) return one('SELECT id FROM customers WHERE name = ?', n).id;
      throw e;
    }
  }
  function findOrCreateSupplier(name) {
    const n = String(name || '').trim();
    if (!n) return null;
    const found = one('SELECT id FROM suppliers WHERE name = ?', n);
    if (found) return found.id;
    try {
      return Number(run('INSERT INTO suppliers (name) VALUES (?)', n).lastInsertRowid);
    } catch (e) {
      if (/UNIQUE/.test(e.message)) return one('SELECT id FROM suppliers WHERE name = ?', n).id;
      throw e;
    }
  }

  /* ---------- sales ---------- */
  // Sell using FEFO (first expiry, first out). Expired batches are never sold.
  function createSale(body, user) {
    const items = body && body.items;
    if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'الفاتورة فاضية');
    const merged = new Map();
    for (const it of items) {
      const id = Number(it.medicine_id), qty = Number(it.qty);
      if (!isInt(id) || !isInt(qty) || qty <= 0) throw new HttpError(400, 'بيانات الصنف غير صحيحة');
      merged.set(id, (merged.get(id) || 0) + qty);
    }
    const customerName = String(body.customer || '').trim();
    return tx(() => {
      const lines = [];
      let total = 0;
      for (const [medId, need] of merged) {
        const med = one('SELECT * FROM medicines WHERE id = ? AND active = 1', medId);
        if (!med) throw new HttpError(404, 'صنف غير موجود');
        const batches = q('SELECT * FROM batches WHERE medicine_id = ? AND qty > 0 AND expiry >= ? ORDER BY expiry, id', medId, today());
        const avail = batches.reduce((s, b) => s + b.qty, 0);
        if (avail < need) throw new HttpError(409, `المخزون غير كاف لـ ${med.name} (المتاح ${avail})`);
        let left = need;
        for (const b of batches) {
          if (left === 0) break;
          const take = Math.min(left, b.qty);
          lines.push({ med, batch: b, take });
          left -= take;
        }
        total += med.price * need;
      }
      total = round2(total);
      const customerId = findOrCreateCustomer(customerName);
      const sale = run('INSERT INTO sales (total, customer, customer_id, user_id) VALUES (?,?,?,?)', total, customerName, customerId, user.id);
      for (const l of lines) {
        run('UPDATE batches SET qty = qty - ? WHERE id = ?', l.take, l.batch.id);
        run('INSERT INTO sale_items (sale_id, medicine_id, batch_id, qty, price) VALUES (?,?,?,?,?)',
          sale.lastInsertRowid, l.med.id, l.batch.id, l.take, l.med.price);
      }
      return getSale(Number(sale.lastInsertRowid));
    });
  }

  function getSale(id) {
    const sale = one(`SELECT s.*, u.username AS cashier,
        COALESCE((SELECT SUM(r.total) FROM returns r WHERE r.sale_id = s.id), 0) AS refunded
      FROM sales s LEFT JOIN users u ON u.id = s.user_id WHERE s.id = ?`, id);
    if (!sale) throw new HttpError(404, 'الفاتورة غير موجودة');
    sale.items = q(`SELECT si.id, si.qty, si.price, m.name, b.batch_no, b.expiry,
        COALESCE((SELECT SUM(ri.qty) FROM return_items ri WHERE ri.sale_item_id = si.id), 0) AS returned
      FROM sale_items si JOIN medicines m ON m.id = si.medicine_id JOIN batches b ON b.id = si.batch_id WHERE si.sale_id = ?`, id);
    return sale;
  }

  function listSales() {
    return q(`SELECT s.*, u.username AS cashier,
        (SELECT SUM(qty) FROM sale_items WHERE sale_id = s.id) AS items,
        COALESCE((SELECT SUM(r.total) FROM returns r WHERE r.sale_id = s.id), 0) AS refunded
      FROM sales s LEFT JOIN users u ON u.id = s.user_id ORDER BY s.id DESC LIMIT 100`);
  }

  /* ---------- returns ---------- */
  function createReturn(saleId, body, user) {
    const sale = one('SELECT * FROM sales WHERE id = ?', saleId);
    if (!sale) throw new HttpError(404, 'الفاتورة غير موجودة');
    const items = body && body.items;
    if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'حدد الأصناف المرتجعة');
    const reason = String(body.reason || '').trim();
    return tx(() => {
      const lines = [];
      let total = 0;
      for (const it of items) {
        const siId = Number(it.sale_item_id), qty = Number(it.qty);
        if (!isInt(siId) || !isInt(qty) || qty <= 0) throw new HttpError(400, 'بيانات المرتجع غير صحيحة');
        const si = one(`SELECT si.*, b.expiry, m.name FROM sale_items si
          JOIN batches b ON b.id = si.batch_id JOIN medicines m ON m.id = si.medicine_id WHERE si.id = ? AND si.sale_id = ?`, siId, saleId);
        if (!si) throw new HttpError(404, 'صنف غير موجود في الفاتورة');
        const already = one('SELECT COALESCE(SUM(qty),0) AS n FROM return_items WHERE sale_item_id = ?', siId).n;
        if (qty > si.qty - already) throw new HttpError(409, `المرتجع من ${si.name} أكبر من المباع المتبقي (${si.qty - already})`);
        lines.push({ si, qty });
        total += qty * si.price;
      }
      total = round2(total);
      const ret = run('INSERT INTO returns (sale_id, user_id, total, reason) VALUES (?,?,?,?)', saleId, user.id, total, reason);
      for (const { si, qty } of lines) {
        run('INSERT INTO return_items (return_id, sale_item_id, medicine_id, batch_id, qty, price) VALUES (?,?,?,?,?,?)',
          ret.lastInsertRowid, si.id, si.medicine_id, si.batch_id, qty, si.price);
        // Restock only if the batch is still valid; expired stock is written off, not resold.
        if (si.expiry >= today()) run('UPDATE batches SET qty = qty + ? WHERE id = ?', qty, si.batch_id);
      }
      return getReturn(Number(ret.lastInsertRowid));
    });
  }

  function getReturn(id) {
    const ret = one(`SELECT r.*, u.username AS cashier FROM returns r LEFT JOIN users u ON u.id = r.user_id WHERE r.id = ?`, id);
    if (!ret) throw new HttpError(404, 'المرتجع غير موجود');
    ret.items = q(`SELECT ri.qty, ri.price, m.name, b.batch_no FROM return_items ri
      JOIN medicines m ON m.id = ri.medicine_id JOIN batches b ON b.id = ri.batch_id WHERE ri.return_id = ?`, id);
    return ret;
  }

  function listReturns() {
    return q(`SELECT r.*, u.username AS cashier, s.customer FROM returns r
      LEFT JOIN users u ON u.id = r.user_id JOIN sales s ON s.id = r.sale_id ORDER BY r.id DESC LIMIT 100`);
  }

  /* ---------- purchases ---------- */
  function createPurchase(body, user) {
    const items = body && body.items;
    if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'فاتورة الشراء فاضية');
    return tx(() => {
      let supplierId = body.supplier_id ? Number(body.supplier_id) : null;
      if (supplierId) {
        if (!one('SELECT id FROM suppliers WHERE id = ?', supplierId)) throw new HttpError(404, 'المورد غير موجود');
      } else {
        supplierId = findOrCreateSupplier(body.supplier);
      }
      const seen = new Set();
      const lines = [];
      for (const it of items) {
        const medId = Number(it.medicine_id);
        if (!isInt(medId)) throw new HttpError(400, 'بيانات الصنف غير صحيحة');
        if (seen.has(medId)) throw new HttpError(400, 'نفس الدواء مكرر في الفاتورة، ادمج الكمية في سطر واحد');
        seen.add(medId);
        const v = validateBatchInput(medId, it);
        lines.push({ medId, v });
      }
      const total = round2(lines.reduce((s, l) => s + l.v.qty * l.v.cost, 0));
      const p = run('INSERT INTO purchases (supplier_id, user_id, total) VALUES (?,?,?)', supplierId, user.id, total);
      const supplierName = supplierId ? one('SELECT name FROM suppliers WHERE id = ?', supplierId).name : '';
      for (const l of lines) {
        const batch = insertBatch(l.medId, { qty: l.v.qty, expiry: l.v.expiry, cost: l.v.cost, batch_no: l.v.batchNo, supplier: supplierName },
          { supplierId, purchaseId: Number(p.lastInsertRowid) });
        run('INSERT INTO purchase_items (purchase_id, medicine_id, batch_id, qty, cost) VALUES (?,?,?,?,?)',
          p.lastInsertRowid, l.medId, batch.id, l.v.qty, l.v.cost);
      }
      return getPurchase(Number(p.lastInsertRowid));
    });
  }

  function getPurchase(id) {
    const p = one(`SELECT p.*, s.name AS supplier_name, u.username AS created_by FROM purchases p
      LEFT JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN users u ON u.id = p.user_id WHERE p.id = ?`, id);
    if (!p) throw new HttpError(404, 'فاتورة الشراء غير موجودة');
    p.items = q(`SELECT pi.qty, pi.cost, m.name, b.batch_no, b.expiry FROM purchase_items pi
      JOIN medicines m ON m.id = pi.medicine_id JOIN batches b ON b.id = pi.batch_id WHERE pi.purchase_id = ?`, id);
    return p;
  }

  function listPurchases() {
    return q(`SELECT p.*, s.name AS supplier_name, u.username AS created_by,
        (SELECT SUM(qty) FROM purchase_items WHERE purchase_id = p.id) AS items
      FROM purchases p LEFT JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN users u ON u.id = p.user_id
      ORDER BY p.id DESC LIMIT 100`);
  }

  /* ---------- alerts & dashboard ---------- */
  function alerts() {
    const t = today();
    const lowStock = q(medicineSelect + ' WHERE m.active = 1', t, t, t).filter((m) => m.stock <= m.min_stock);
    const nearExpiry = q(`SELECT b.id, b.batch_no, b.expiry, b.qty, m.name FROM batches b JOIN medicines m ON m.id = b.medicine_id
      WHERE b.qty > 0 AND b.expiry >= ? AND b.expiry <= ? ORDER BY b.expiry`, t, addDays(NEAR_DAYS));
    const expired = q(`SELECT b.id, b.batch_no, b.expiry, b.qty, m.name FROM batches b JOIN medicines m ON m.id = b.medicine_id
      WHERE b.qty > 0 AND b.expiry < ? ORDER BY b.expiry`, t);
    return { lowStock, nearExpiry, expired, nearDays: NEAR_DAYS };
  }

  function dashboard() {
    const a = alerts();
    const t = today();
    const day = one("SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS total FROM sales WHERE date(created_at) = ?", t);
    const month = one("SELECT COALESCE(SUM(total),0) AS total FROM sales WHERE strftime('%Y-%m', created_at) = ?", t.slice(0, 7));
    const stockValue = one('SELECT COALESCE(SUM(b.qty * m.price),0) AS v FROM batches b JOIN medicines m ON m.id = b.medicine_id WHERE b.expiry >= ?', t).v;
    const expiredLoss = one('SELECT COALESCE(SUM(b.qty * b.cost),0) AS v FROM batches b WHERE b.expiry < ?', t).v;
    const top = q(`SELECT m.name, SUM(si.qty) AS qty FROM sale_items si JOIN medicines m ON m.id = si.medicine_id
      GROUP BY m.id ORDER BY qty DESC LIMIT 5`);
    const rows = q("SELECT date(created_at) AS d, SUM(total) AS total, COUNT(*) AS n FROM sales WHERE date(created_at) >= ? GROUP BY d", addDays(-6));
    const byDay = new Map(rows.map((r) => [r.d, r]));
    const daily = [];
    for (let i = 6; i >= 0; i--) {
      const d = addDays(-i);
      const r = byDay.get(d);
      daily.push({ date: d, total: r ? r.total : 0, invoices: r ? r.n : 0 });
    }
    const totalMeds = one('SELECT COUNT(*) AS n FROM medicines WHERE active = 1').n;
    return {
      daily,
      stockStatus: { ok: Math.max(0, totalMeds - a.lowStock.length), low: a.lowStock.length, expired: a.expired.length },
      medicines: totalMeds,
      todaySales: day.total, todayInvoices: day.n, monthSales: month.total, stockValue, expiredLoss,
      lowStockCount: a.lowStock.length, nearExpiryCount: a.nearExpiry.length, expiredCount: a.expired.length, top,
    };
  }

  /* ---------- reports ---------- */
  function salesReport(from, to) {
    if (!isDate(from) || !isDate(to)) throw new HttpError(400, 'حدد تاريخ البداية والنهاية (YYYY-MM-DD)');
    if (from > to) throw new HttpError(400, 'تاريخ البداية بعد تاريخ النهاية');
    const spanDays = Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
    if (spanDays > 366) throw new HttpError(400, 'الفترة أطول من سنة');
    const totals = one(`SELECT COUNT(*) AS invoices, COALESCE(SUM(total),0) AS revenue FROM sales
      WHERE date(created_at) >= ? AND date(created_at) <= ?`, from, to);
    const returned = one(`SELECT COALESCE(SUM(r.total),0) AS v FROM returns r WHERE date(r.created_at) >= ? AND date(r.created_at) <= ?`, from, to).v;
    const cogs = one(`SELECT COALESCE(SUM(si.qty * b.cost),0) AS v FROM sale_items si
      JOIN sales s ON s.id = si.sale_id JOIN batches b ON b.id = si.batch_id
      WHERE date(s.created_at) >= ? AND date(s.created_at) <= ?`, from, to).v;
    const rows = q(`SELECT date(created_at) AS d, SUM(total) AS total, COUNT(*) AS n FROM sales
      WHERE date(created_at) >= ? AND date(created_at) <= ? GROUP BY d`, from, to);
    const retRows = q(`SELECT date(created_at) AS d, SUM(total) AS total FROM returns
      WHERE date(created_at) >= ? AND date(created_at) <= ? GROUP BY d`, from, to);
    const byDay = new Map(rows.map((r) => [r.d, r]));
    const retByDay = new Map(retRows.map((r) => [r.d, r.total]));
    const daily = [];
    for (let i = 0; i <= spanDays; i++) {
      const d = new Date(Date.parse(from) + i * 86400000).toISOString().slice(0, 10);
      const r = byDay.get(d);
      daily.push({ date: d, total: r ? r.total : 0, invoices: r ? r.n : 0, returned: retByDay.get(d) || 0 });
    }
    const top = q(`SELECT m.name, SUM(si.qty) AS qty, SUM(si.qty * si.price) AS revenue FROM sale_items si
      JOIN sales s ON s.id = si.sale_id JOIN medicines m ON m.id = si.medicine_id
      WHERE date(s.created_at) >= ? AND date(s.created_at) <= ? GROUP BY m.id ORDER BY qty DESC LIMIT 10`, from, to);
    const categories = q(`SELECT COALESCE(NULLIF(m.category,''),'غير مصنف') AS category, SUM(si.qty * si.price) AS revenue, SUM(si.qty) AS qty
      FROM sale_items si JOIN sales s ON s.id = si.sale_id JOIN medicines m ON m.id = si.medicine_id
      WHERE date(s.created_at) >= ? AND date(s.created_at) <= ? GROUP BY category ORDER BY revenue DESC`, from, to);
    return {
      range: { from, to },
      revenue: totals.revenue, invoices: totals.invoices, returned,
      net: round2(totals.revenue - returned),
      profit: round2(totals.revenue - returned - cogs),
      avgInvoice: totals.invoices ? round2(totals.revenue / totals.invoices) : 0,
      daily, top, categories,
    };
  }

  /* ---------- CSV export ---------- */
  const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const toCsv = (header, rows) => '\uFEFF' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

  function exportSales(from, to) {
    if (!isDate(from) || !isDate(to) || from > to) throw new HttpError(400, 'فترة غير صحيحة');
    const rows = q(`SELECT s.id, s.created_at, s.customer, u.username AS cashier, s.total,
        (SELECT SUM(qty) FROM sale_items WHERE sale_id = s.id) AS items,
        COALESCE((SELECT SUM(r.total) FROM returns r WHERE r.sale_id = s.id), 0) AS refunded
      FROM sales s LEFT JOIN users u ON u.id = s.user_id
      WHERE date(s.created_at) >= ? AND date(s.created_at) <= ? ORDER BY s.id`, from, to);
    return toCsv(['رقم الفاتورة', 'التاريخ (UTC)', 'العميل', 'الكاشير', 'عدد الوحدات', 'الإجمالي', 'المرتجع', 'الصافي'],
      rows.map((r) => [r.id, r.created_at, r.customer, r.cashier || '', r.items, r.total, r.refunded, round2(r.total - r.refunded)]));
  }

  function exportInventory() {
    return toCsv(['الصنف', 'الاسم العلمي', 'التصنيف', 'الباركود', 'سعر البيع', 'المخزون الصالح', 'كمية منتهية', 'أقرب انتهاء', 'حد التنبيه'],
      listMedicines().map((m) => [m.name, m.generic, m.category, m.barcode || '', m.price, m.stock, m.expired_qty, m.next_expiry || '', m.min_stock]));
  }

  function exportPurchases() {
    const rows = q(`SELECT p.id, p.created_at, s.name AS supplier, m.name AS medicine, b.batch_no, b.expiry, pi.qty, pi.cost
      FROM purchase_items pi JOIN purchases p ON p.id = pi.purchase_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id JOIN medicines m ON m.id = pi.medicine_id JOIN batches b ON b.id = pi.batch_id
      ORDER BY p.id DESC`);
    return toCsv(['فاتورة الشراء', 'التاريخ (UTC)', 'المورد', 'الصنف', 'التشغيلة', 'الانتهاء', 'الكمية', 'تكلفة الوحدة', 'الإجمالي'],
      rows.map((r) => [r.id, r.created_at, r.supplier || '', r.medicine, r.batch_no, r.expiry, r.qty, r.cost, round2(r.qty * r.cost)]));
  }


  /* ---------- stock import (CSV / Excel) ---------- */
  const IMPORT_HEADERS = ['الاسم', 'الاسم العلمي', 'التصنيف', 'الباركود', 'سعر البيع', 'حد التنبيه', 'الكمية', 'رقم التشغيلة', 'تاريخ الانتهاء', 'تكلفة الوحدة', 'المورد'];
  const IMPORT_EXAMPLE = ['Paracetamol 500mg', 'Paracetamol', 'مسكنات', '6221000000017', '15', '20', '100', 'B-1001', addDays(365), '9.5', 'المتحدة للأدوية'];
  const HEADER_ALIASES = {
    name: ['الاسم', 'اسم الدواء', 'الصنف', 'name'],
    generic: ['الاسم العلمي', 'generic'],
    category: ['التصنيف', 'category'],
    barcode: ['الباركود', 'barcode'],
    price: ['سعر البيع', 'السعر', 'price'],
    min_stock: ['حد التنبيه', 'الحد الأدنى', 'الحد الأدنى للمخزون', 'min_stock'],
    qty: ['الكمية', 'qty', 'quantity'],
    batch_no: ['رقم التشغيلة', 'التشغيلة', 'رقم التشغيله', 'batch', 'batch_no'],
    expiry: ['تاريخ الانتهاء', 'الصلاحية', 'تاريخ الصلاحية', 'expiry'],
    cost: ['تكلفة الوحدة', 'التكلفة', 'cost'],
    supplier: ['المورد', 'supplier'],
  };
  const normHeader = (h) => String(h || '').trim().toLowerCase().replace(/\s+/g, ' ');
  function mapHeaders(headerRow) {
    const idx = {};
    headerRow.forEach((h, i) => {
      const n = normHeader(h);
      for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
        if (idx[key] === undefined && aliases.some((a) => normHeader(a) === n)) idx[key] = i;
      }
    });
    return idx;
  }

  function parseCsvText(text) {
    text = String(text || '').replace(/^﻿/, '');
    const firstLine = text.slice(0, text.indexOf('\n') < 0 ? text.length : text.indexOf('\n'));
    const delim = [';', ',', '\t'].map((d) => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], field = '', inQ = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) {
        if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
        else field += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === delim) { row.push(field); field = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.some((c) => c.trim() !== '')) rows.push(row);
        row = [];
      } else field += ch;
    }
    row.push(field);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
    return rows;
  }

  function xmlUnescape(t) {
    return String(t).replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (m, g) => {
      if (g === 'amp') return '&'; if (g === 'lt') return '<'; if (g === 'gt') return '>';
      if (g === 'quot') return '"'; if (g === 'apos') return "'";
      return String.fromCodePoint(g[0] === '#' ? (g[1] === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10)) : 0);
    });
  }
  // Minimal .xlsx reader: zip container + shared strings + first worksheet. No external deps.
  function readZipEntries(buf) {
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new HttpError(400, 'ملف Excel غير صالح');
    const count = buf.readUInt16LE(eocd + 10);
    let off = buf.readUInt32LE(eocd + 16);
    const files = new Map();
    for (let i = 0; i < count; i++) {
      if (buf.readUInt32LE(off) !== 0x02014b50) break;
      const method = buf.readUInt16LE(off + 10), csize = buf.readUInt32LE(off + 20);
      const nlen = buf.readUInt16LE(off + 28), elen = buf.readUInt16LE(off + 30), clen = buf.readUInt16LE(off + 32);
      const lho = buf.readUInt32LE(off + 42);
      const name = buf.slice(off + 46, off + 46 + nlen).toString('utf8');
      const lnlen = buf.readUInt16LE(lho + 26), lelen = buf.readUInt16LE(lho + 28);
      const dataStart = lho + 30 + lnlen + lelen;
      const raw = buf.slice(dataStart, dataStart + csize);
      files.set(name, method === 8 ? zlib.inflateRawSync(raw) : raw);
      off += 46 + nlen + elen + clen;
    }
    return files;
  }
  function colIndex(ref) {
    let n = 0;
    for (const ch of ref) { if (ch >= 'A' && ch <= 'Z') n = n * 26 + (ch.charCodeAt(0) - 64); else break; }
    return n - 1;
  }
  function parseXlsx(buf) {
    const files = readZipEntries(buf);
    let shared = [];
    if (files.has('xl/sharedStrings.xml')) {
      const xml = files.get('xl/sharedStrings.xml').toString('utf8');
      shared = [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
        [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => xmlUnescape(t[1])).join(''));
    }
    const sheetName = files.has('xl/worksheets/sheet1.xml') ? 'xl/worksheets/sheet1.xml'
      : [...files.keys()].find((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k));
    if (!sheetName) throw new HttpError(400, 'لم يتم العثور على ورقة عمل في ملف Excel');
    const xml = files.get(sheetName).toString('utf8');
    const rows = [];
    for (const rm of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const row = [];
      for (const cm of rm[1].matchAll(/<c\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cm[1], inner = cm[2] || '';
        const refM = /r="([A-Z]+\d+)"/.exec(attrs);
        const ci = refM ? colIndex(refM[1]) : row.length;
        const tM = /t="([^"]+)"/.exec(attrs);
        const t = tM ? tM[1] : 'n';
        let v = '';
        if (t === 'inlineStr') {
          const tm = /<t[^>]*>([\s\S]*?)<\/t>/.exec(inner);
          v = tm ? xmlUnescape(tm[1]) : '';
        } else {
          const vm = /<v>([\s\S]*?)<\/v>/.exec(inner);
          const raw = vm ? vm[1] : '';
          v = t === 's' ? (shared[Number(raw)] ?? '') : xmlUnescape(raw);
        }
        row[ci] = String(v);
      }
      if (row.some((c) => String(c ?? '').trim() !== '')) rows.push(row.map((c) => String(c ?? '')));
    }
    return rows;
  }

  // Excel serial day -> YYYY-MM-DD (Excel epoch 1899-12-30). Only applied to the expiry column.
  function excelSerialDate(n) {
    return new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10);
  }
  function normalizeExpiry(v) {
    const s = String(v ?? '').trim();
    if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    let m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(s);
    if (m) { // DD/MM/YYYY (the common Arabic-locale format)
      const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
      return d.toISOString().slice(0, 10);
    }
    if (/^\d+(\.\d+)?$/.test(s)) {
      const n = Number(s);
      if (n > 20000 && n < 80000) return excelSerialDate(n);
    }
    return s;
  }

  function rowsFromImportFile(filename, contentB64) {
    let buf;
    try { buf = Buffer.from(String(contentB64 || ''), 'base64'); } catch { throw new HttpError(400, 'تعذر قراءة الملف'); }
    if (!buf || !buf.length) throw new HttpError(400, 'الملف فارغ');
    if (buf.length > 4 * 1024 * 1024) throw new HttpError(400, 'الملف أكبر من 4 ميجابايت');
    const lower = String(filename || '').toLowerCase();
    if (lower.endsWith('.xls')) throw new HttpError(400, 'صيغة .xls القديمة غير مدعومة. في Excel: ملف ← حفظ باسم ← xlsx أو CSV UTF-8');
    const rows = lower.endsWith('.xlsx') ? parseXlsx(buf) : parseCsvText(buf.toString('utf8'));
    if (!rows.length) throw new HttpError(400, 'الملف لا يحتوي على صفوف');
    return rows;
  }

  function importStock(rows, commit) {
    if (!Array.isArray(rows)) throw new HttpError(400, 'تنسيق غير صحيح');
    if (rows.length > 5000) throw new HttpError(400, 'الحد الأقصى 5000 صف في المرة الواحدة');
    const idx = mapHeaders(rows[0]);
    if (idx.name === undefined) throw new HttpError(400, 'لم يتم العثور على عمود "الاسم". نزّل القالب الجاهز واستخدمه');
    const get = (r, k) => (idx[k] === undefined ? '' : String(r[idx[k]] ?? '').trim());
    const dataRows = rows.slice(1);
    const results = [];
    const planned = [];
    const seenNew = new Map();
    const createdIds = new Map();
    dataRows.forEach((r, i) => {
      const line = i + 2;
      const rec = {
        name: get(r, 'name'), generic: get(r, 'generic'), category: get(r, 'category'),
        barcode: get(r, 'barcode'), price: get(r, 'price'), min_stock: get(r, 'min_stock'),
        qty: get(r, 'qty'), batch_no: get(r, 'batch_no'), expiry: normalizeExpiry(get(r, 'expiry')),
        cost: get(r, 'cost'), supplier: get(r, 'supplier'),
      };
      if (!Object.values(rec).some((v) => v !== '')) return; // skip blank lines
      const fail = (message) => results.push({ row: line, name: rec.name || '—', status: 'error', message });
      try {
        if (!rec.name) return fail('اسم الدواء مطلوب');
        const existing = rec.barcode
          ? one('SELECT * FROM medicines WHERE barcode = ? AND active = 1', rec.barcode)
          : one('SELECT * FROM medicines WHERE name = ? AND active = 1', rec.name);
        let med;
        const dupKey = rec.barcode || ('n:' + rec.name);
        if (!existing && seenNew.has(dupKey)) {
          // Same medicine again in this file (e.g. a second batch): add the batch to the medicine created by the earlier row.
          med = { id: null, isNew: false, dupKey, data: seenNew.get(dupKey) };
        } else if (existing) {
          const upd = {
            name: existing.name, generic: rec.generic || existing.generic, category: rec.category || existing.category,
            barcode: existing.barcode, price: rec.price === '' ? existing.price : Number(rec.price),
            min_stock: rec.min_stock === '' ? existing.min_stock : Number(rec.min_stock),
          };
          if (!Number.isFinite(upd.price) || upd.price < 0) return fail('سعر البيع غير صحيح');
          if (!isInt(upd.min_stock) || upd.min_stock < 0) return fail('حد التنبيه غير صحيح');
          med = { id: existing.id, isNew: false, data: upd };
        } else {
          if (rec.price === '') return fail('سعر البيع مطلوب لدواء جديد');
          med = { id: null, isNew: true, data: validateMedicine(rec) };
          seenNew.set(dupKey, med.data);
        }
        let batch = null;
        if (rec.qty !== '' || rec.expiry !== '' || rec.cost !== '') {
          if (rec.qty === '' || rec.expiry === '') return fail('التشغيلة تحتاج الكمية وتاريخ الانتهاء معًا');
          const qn = Number(rec.qty);
          if (!isInt(qn) || qn <= 0) return fail('الكمية لازم تكون رقمًا صحيحًا أكبر من صفر');
          if (!isDate(rec.expiry)) return fail('تاريخ الانتهاء غير صحيح. الصيغة YYYY-MM-DD');
          if (rec.expiry < today()) return fail('تاريخ الانتهاء في الماضي');
          const cn = rec.cost === '' ? 0 : Number(rec.cost);
          if (!Number.isFinite(cn) || cn < 0) return fail('تكلفة الوحدة غير صحيحة');
          batch = { qty: rec.qty, expiry: rec.expiry, cost: rec.cost, batch_no: rec.batch_no, supplier: rec.supplier };
        }
        planned.push({ line, rec, med, batch });
      } catch (e) {
        fail(e instanceof HttpError ? e.message : 'خطأ في الصف');
      }
    });
    if (commit) {
      tx(() => {
        for (const p of planned) {
          let medId = p.med.id;
          if (p.med.dupKey) {
            medId = createdIds.get(p.med.dupKey);
          } else if (p.med.isNew) {
            const d = p.med.data;
            try {
              medId = Number(run('INSERT INTO medicines (name, generic, category, barcode, price, min_stock) VALUES (?,?,?,?,?,?)',
                d.name, d.generic, d.category, d.barcode, d.price, d.min_stock).lastInsertRowid);
            } catch (e) {
              if (/UNIQUE/.test(e.message)) throw new HttpError(409, `الباركود ${d.barcode} مستخدم لدواء آخر (صف ${p.line})`);
              throw e;
            }
            createdIds.set(d.barcode || ('n:' + d.name), medId);
          } else {
            const d = p.med.data;
            run('UPDATE medicines SET generic=?, category=?, price=?, min_stock=? WHERE id=?',
              d.generic, d.category, d.price, d.min_stock, medId);
          }
          if (p.batch) insertBatch(medId, p.batch, { supplierId: p.batch.supplier ? findOrCreateSupplier(p.batch.supplier) : null });
          p.medId = medId;
        }
      });
    }
    for (const p of planned) {
      const parts = [];
      if (p.med.isNew) parts.push(commit ? 'تمت إضافة الدواء' : 'دواء جديد سيُضاف');
      else parts.push(commit ? 'تم تحديث الدواء' : 'دواء موجود سيُحدَّث');
      if (p.batch) parts.push(commit ? `تشغيلة ${Number(p.batch.qty)} وحدة` : `تشغيلة ${Number(p.batch.qty)} وحدة ستُضاف`);
      results.push({ row: p.line, name: p.rec.name, status: p.med.isNew ? 'create' : 'update', message: parts.join(' + ') });
    }
    results.sort((a, b) => a.row - b.row);
    const summary = {
      total: results.length,
      ok: results.filter((r) => r.status !== 'error').length,
      errors: results.filter((r) => r.status === 'error').length,
      created: results.filter((r) => r.status === 'create').length,
      updated: results.filter((r) => r.status === 'update').length,
    };
    return { committed: !!commit, summary, results };
  }

  /* ---------- full backup / restore (admin) ---------- */
  const BACKUP_TABLES = {
    users: ['id', 'username', 'pass_hash', 'salt', 'role', 'active', 'created_at'],
    suppliers: ['id', 'name', 'phone', 'company', 'notes', 'created_at'],
    customers: ['id', 'name', 'phone', 'notes', 'created_at'],
    medicines: ['id', 'name', 'generic', 'category', 'barcode', 'price', 'min_stock', 'active'],
    batches: ['id', 'medicine_id', 'batch_no', 'expiry', 'qty', 'cost', 'supplier', 'supplier_id', 'purchase_id', 'received_at'],
    sales: ['id', 'created_at', 'total', 'customer', 'customer_id', 'user_id'],
    sale_items: ['id', 'sale_id', 'medicine_id', 'batch_id', 'qty', 'price'],
    purchases: ['id', 'supplier_id', 'user_id', 'created_at', 'total'],
    purchase_items: ['id', 'purchase_id', 'medicine_id', 'batch_id', 'qty', 'cost'],
    returns: ['id', 'sale_id', 'user_id', 'created_at', 'total', 'reason'],
    return_items: ['id', 'return_id', 'sale_item_id', 'medicine_id', 'batch_id', 'qty', 'price'],
  };
  function backupData() {
    const out = { app: 'pharmacare', format: 1, exported_at: new Date().toISOString(), tables: {} };
    for (const [t, cols] of Object.entries(BACKUP_TABLES)) out.tables[t] = q('SELECT ' + cols.join(',') + ' FROM ' + t + ' ORDER BY id');
    return out;
  }
  function restoreData(b) {
    if (!b || b.app !== 'pharmacare' || !b.tables || !Array.isArray(b.tables.medicines) || !Array.isArray(b.tables.users)) {
      throw new HttpError(400, 'ملف النسخة الاحتياطية غير صالح');
    }
    tx(() => {
      // FK-safe orders: children first on delete, parents first on insert (batches<->purchases cross-reference)
      const DELETE_ORDER = ['return_items', 'returns', 'sale_items', 'purchase_items', 'sales', 'batches', 'purchases', 'medicines', 'customers', 'suppliers', 'users'];
      const INSERT_ORDER = ['users', 'suppliers', 'customers', 'medicines', 'purchases', 'batches', 'sales', 'sale_items', 'purchase_items', 'returns', 'return_items'];
      for (const t of DELETE_ORDER) run('DELETE FROM ' + t);
      for (const t of INSERT_ORDER) {
        const cols = BACKUP_TABLES[t];
        const marks = cols.map(() => '?').join(',');
        for (const r of b.tables[t] || []) run('INSERT INTO ' + t + ' (' + cols.join(',') + ') VALUES (' + marks + ')', ...cols.map((c) => (r[c] === undefined ? null : r[c])));
      }
      if (!one("SELECT id FROM users WHERE role = 'admin' AND active = 1 LIMIT 1")) {
        throw new HttpError(400, 'النسخة لا تحتوي على حساب مدير نشط');
      }
    });
    sessions.clear(); // restored accounts differ; force everyone to log in again
    return { ok: true };
  }

  /* ---------- routes ---------- */
  // Fourth element 'admin' restricts the route to admins; anything else is open to every logged-in user.
  const routes = [
    ['GET', /^\/api\/me$/, (c) => ({ username: c.user.username, role: c.user.role })],
    ['GET', /^\/api\/dashboard$/, () => dashboard()],
    ['GET', /^\/api\/alerts$/, () => alerts()],
    ['GET', /^\/api\/medicines$/, (c) => {
      const barcode = c.url.searchParams.get('barcode');
      if (barcode !== null && barcode !== '') {
        const m = findMedicineByBarcode(barcode);
        return m ? [m] : [];
      }
      const limit = Number(c.url.searchParams.get('limit')) || 0;
      return listMedicines(c.url.searchParams.get('q'), limit);
    }],
    ['POST', /^\/api\/import\/stock$/, (c) => {
      const b = c.body || {};
      const rows = rowsFromImportFile(b.filename, b.content);
      return importStock(rows, !!b.commit);
    }, 'admin'],
    ['POST', /^\/api\/medicines$/, (c) => {
      const m = validateMedicine(c.body);
      try {
        const r = run('INSERT INTO medicines (name, generic, category, barcode, price, min_stock) VALUES (?,?,?,?,?,?)',
          m.name, m.generic, m.category, m.barcode, m.price, m.min_stock);
        c.status = 201;
        return one('SELECT * FROM medicines WHERE id = ?', r.lastInsertRowid);
      } catch (e) {
        if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'الباركود مستخدم لدواء آخر');
        throw e;
      }
    }, 'admin'],
    ['PUT', /^\/api\/medicines\/(\d+)$/, (c, id) => {
      const m = validateMedicine(c.body);
      if (!one('SELECT id FROM medicines WHERE id = ? AND active = 1', id)) throw new HttpError(404, 'الدواء غير موجود');
      try {
        run('UPDATE medicines SET name=?, generic=?, category=?, barcode=?, price=?, min_stock=? WHERE id=?',
          m.name, m.generic, m.category, m.barcode, m.price, m.min_stock, id);
      } catch (e) {
        if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'الباركود مستخدم لدواء آخر');
        throw e;
      }
      return one('SELECT * FROM medicines WHERE id = ?', id);
    }, 'admin'],
    ['DELETE', /^\/api\/medicines\/(\d+)$/, (c, id) => {
      const r = run('UPDATE medicines SET active = 0, barcode = NULL WHERE id = ? AND active = 1', id);
      if (!r.changes) throw new HttpError(404, 'الدواء غير موجود');
      return { ok: true };
    }, 'admin'],
    ['GET', /^\/api\/medicines\/(\d+)\/batches$/, (c, id) => q('SELECT * FROM batches WHERE medicine_id = ? ORDER BY expiry', id)],
    ['POST', /^\/api\/medicines\/(\d+)\/batches$/, (c, id) => {
      const supplierId = c.body && c.body.supplier ? findOrCreateSupplier(c.body.supplier) : null;
      const r = insertBatch(Number(id), c.body || {}, { supplierId });
      c.status = 201;
      return r;
    }, 'admin'],
    ['GET', /^\/api\/sales$/, () => listSales()],
    ['GET', /^\/api\/sales\/(\d+)$/, (c, id) => getSale(Number(id))],
    ['POST', /^\/api\/sales$/, (c) => { const r = createSale(c.body, c.user); c.status = 201; return r; }],
    ['POST', /^\/api\/sales\/(\d+)\/returns$/, (c, id) => { const r = createReturn(Number(id), c.body, c.user); c.status = 201; return r; }],
    ['GET', /^\/api\/returns$/, () => listReturns()],
    ['GET', /^\/api\/customers$/, (c) => {
      const search = c.url.searchParams.get('q');
      let sql = `SELECT cu.*,
          (SELECT COUNT(*) FROM sales s WHERE s.customer_id = cu.id) AS invoices,
          COALESCE((SELECT SUM(s.total) FROM sales s WHERE s.customer_id = cu.id), 0) AS spent,
          (SELECT MAX(s.created_at) FROM sales s WHERE s.customer_id = cu.id) AS last_visit
        FROM customers cu`;
      const params = [];
      if (search) { sql += ' WHERE cu.name LIKE ? OR cu.phone LIKE ?'; params.push(`%${search}%`, `%${search}%`); }
      return q(sql + ' ORDER BY cu.name LIMIT 200', ...params);
    }],
    ['POST', /^\/api\/customers$/, (c) => {
      const name = String((c.body || {}).name || '').trim();
      if (!name) throw new HttpError(400, 'اسم العميل مطلوب');
      try {
        const r = run('INSERT INTO customers (name, phone, notes) VALUES (?,?,?)', name,
          String(c.body.phone || '').trim(), String(c.body.notes || '').trim());
        c.status = 201;
        return one('SELECT * FROM customers WHERE id = ?', r.lastInsertRowid);
      } catch (e) {
        if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'يوجد عميل بهذا الاسم');
        throw e;
      }
    }],
    ['PUT', /^\/api\/customers\/(\d+)$/, (c, id) => {
      const name = String((c.body || {}).name || '').trim();
      if (!name) throw new HttpError(400, 'اسم العميل مطلوب');
      if (!one('SELECT id FROM customers WHERE id = ?', id)) throw new HttpError(404, 'العميل غير موجود');
      try {
        run('UPDATE customers SET name=?, phone=?, notes=? WHERE id=?', name, String(c.body.phone || '').trim(), String(c.body.notes || '').trim(), id);
      } catch (e) {
        if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'يوجد عميل بهذا الاسم');
        throw e;
      }
      return one('SELECT * FROM customers WHERE id = ?', id);
    }],
    ['GET', /^\/api\/customers\/(\d+)$/, (c, id) => {
      const cu = one('SELECT * FROM customers WHERE id = ?', id);
      if (!cu) throw new HttpError(404, 'العميل غير موجود');
      cu.sales = q(`SELECT s.*, (SELECT SUM(qty) FROM sale_items WHERE sale_id = s.id) AS items,
          COALESCE((SELECT SUM(r.total) FROM returns r WHERE r.sale_id = s.id), 0) AS refunded
        FROM sales s WHERE s.customer_id = ? ORDER BY s.id DESC LIMIT 50`, id);
      cu.spent = cu.sales.reduce((s, x) => s + x.total, 0);
      return cu;
    }],
    ['GET', /^\/api\/suppliers$/, () => q(`SELECT s.*,
        (SELECT COUNT(*) FROM purchases p WHERE p.supplier_id = s.id) AS purchases,
        COALESCE((SELECT SUM(p.total) FROM purchases p WHERE p.supplier_id = s.id), 0) AS bought,
        (SELECT COUNT(*) FROM batches b WHERE b.supplier_id = s.id) AS batches
      FROM suppliers s ORDER BY s.name`)],
    ['POST', /^\/api\/suppliers$/, (c) => {
      const name = String((c.body || {}).name || '').trim();
      if (!name) throw new HttpError(400, 'اسم المورد مطلوب');
      try {
        const r = run('INSERT INTO suppliers (name, phone, company, notes) VALUES (?,?,?,?)', name,
          String(c.body.phone || '').trim(), String(c.body.company || '').trim(), String(c.body.notes || '').trim());
        c.status = 201;
        return one('SELECT * FROM suppliers WHERE id = ?', r.lastInsertRowid);
      } catch (e) {
        if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'يوجد مورد بهذا الاسم');
        throw e;
      }
    }, 'admin'],
    ['PUT', /^\/api\/suppliers\/(\d+)$/, (c, id) => {
      const name = String((c.body || {}).name || '').trim();
      if (!name) throw new HttpError(400, 'اسم المورد مطلوب');
      if (!one('SELECT id FROM suppliers WHERE id = ?', id)) throw new HttpError(404, 'المورد غير موجود');
      try {
        run('UPDATE suppliers SET name=?, phone=?, company=?, notes=? WHERE id=?', name,
          String(c.body.phone || '').trim(), String(c.body.company || '').trim(), String(c.body.notes || '').trim(), id);
      } catch (e) {
        if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'يوجد مورد بهذا الاسم');
        throw e;
      }
      return one('SELECT * FROM suppliers WHERE id = ?', id);
    }, 'admin'],
    ['GET', /^\/api\/suppliers\/(\d+)$/, (c, id) => {
      const s = one('SELECT * FROM suppliers WHERE id = ?', id);
      if (!s) throw new HttpError(404, 'المورد غير موجود');
      s.purchases = q(`SELECT p.*, (SELECT SUM(qty) FROM purchase_items WHERE purchase_id = p.id) AS items
        FROM purchases p WHERE p.supplier_id = ? ORDER BY p.id DESC LIMIT 50`, id);
      s.bought = s.purchases.reduce((t, x) => t + x.total, 0);
      return s;
    }],
    ['GET', /^\/api\/purchases$/, () => listPurchases()],
    ['GET', /^\/api\/purchases\/(\d+)$/, (c, id) => getPurchase(Number(id))],
    ['POST', /^\/api\/purchases$/, (c) => { const r = createPurchase(c.body, c.user); c.status = 201; return r; }, 'admin'],
    ['GET', /^\/api\/reports\/sales$/, (c) => salesReport(c.url.searchParams.get('from'), c.url.searchParams.get('to')), 'admin'],
    ['GET', /^\/api\/backup$/, () => backupData(), 'admin'],
    ['POST', /^\/api\/backup\/restore$/, (c) => restoreData(c.body), 'admin'],
    ['GET', /^\/api\/users$/, () => q('SELECT id, username, role, active, created_at FROM users ORDER BY id'), 'admin'],
    ['POST', /^\/api\/users$/, (c) => {
      const u = validateNewUser(c.body || {});
      try {
        const created = insertUser(u.username, u.password, u.role);
        c.status = 201;
        return created;
      } catch (e) {
        if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'اسم المستخدم مستخدم');
        throw e;
      }
    }, 'admin'],
    ['PUT', /^\/api\/users\/(\d+)$/, (c, id) => {
      const target = one('SELECT * FROM users WHERE id = ?', id);
      if (!target) throw new HttpError(404, 'المستخدم غير موجود');
      const b = c.body || {};
      const nextRole = b.role === undefined ? target.role : b.role;
      const nextActive = b.active === undefined ? target.active : (b.active ? 1 : 0);
      if (!ROLES.includes(nextRole)) throw new HttpError(400, 'الدور غير صحيح');
      if (Number(id) === c.user.id && (nextRole !== 'admin' || !nextActive)) throw new HttpError(400, 'لا يمكنك تغيير دورك أو تعطيل حسابك');
      if (target.role === 'admin' && (nextRole !== 'admin' || !nextActive)) {
        const admins = one("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND id != ?", id).n;
        if (admins === 0) throw new HttpError(400, 'لازم يفضل مدير واحد نشط على الأقل');
      }
      run('UPDATE users SET role = ?, active = ? WHERE id = ?', nextRole, nextActive, id);
      if (typeof b.password === 'string' && b.password) {
        if (b.password.length < 6) throw new HttpError(400, 'كلمة المرور 6 أحرف على الأقل');
        const salt = newSalt();
        run('UPDATE users SET pass_hash = ?, salt = ? WHERE id = ?', hashPassword(b.password, salt), salt, id);
        for (const [tok, s] of sessions) if (s.user && s.user.id === Number(id)) sessions.delete(tok);
      }
      return one('SELECT id, username, role, active, created_at FROM users WHERE id = ?', id);
    }, 'admin'],
  ];

  const exportRoutes = [
    [/^\/api\/export\/sales\.csv$/, (u) => [`sales-${u.searchParams.get('from')}-${u.searchParams.get('to')}.csv`, exportSales(u.searchParams.get('from'), u.searchParams.get('to'))]],
    [/^\/api\/export\/inventory\.csv$/, () => ['inventory.csv', exportInventory()]],
    [/^\/api\/export\/purchases\.csv$/, () => ['purchases.csv', exportPurchases()]],
    [/^\/api\/import\/template\.csv$/, () => ['pharmacare-import-template.csv', toCsv(IMPORT_HEADERS, [IMPORT_EXAMPLE])]],
  ];

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let data = '';
      req.on('data', (d) => { data += d; if (data.length > 6e6) { reject(new HttpError(413, 'الطلب كبير')); req.destroy(); } });
      req.on('end', () => {
        if (!data) return resolve(undefined);
        try { resolve(JSON.parse(data)); } catch { reject(new HttpError(400, 'JSON غير صحيح')); }
      });
      req.on('error', reject);
    });
  }

  function send(res, status, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(status, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(body);
  }

  function serveStatic(url, res) {
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const root = path.join(__dirname, 'public');
    const file = path.join(root, rel);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404, { ...SEC_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (!url.pathname.startsWith('/api/')) return serveStatic(url, res);

      if (url.pathname === '/api/login' && req.method === 'POST') {
        const ip = clientIp(req);
        if (loginLimited(ip)) throw new HttpError(429, 'محاولات دخول كثيرة. انتظر 10 دقائق وحاول مرة أخرى');
        const b = (await readBody(req)) || {};
        const user = checkLogin(b.username, b.password);
        if (!user) { loginFailed(ip); throw new HttpError(401, 'اسم المستخدم أو كلمة المرور غير صحيحة'); }
        loginFails.delete(ip);
        const token = crypto.randomBytes(24).toString('hex');
        sessions.set(token, { user, exp: Date.now() + SESSION_TTL });
        return send(res, 200, { token, username: user.username, role: user.role });
      }
      const auth = (req.headers.authorization || '').replace(/^Bearer /, '');
      const user = getSession(auth);
      if (!user) throw new HttpError(401, 'سجّل الدخول أولًا');

      if (req.method === 'GET') {
        for (const [re, make] of exportRoutes) {
          if (re.test(url.pathname)) {
            if (user.role !== 'admin') throw new HttpError(403, 'هذه الصلاحية للمدير فقط');
            const [filename, csv] = make(url);
            res.writeHead(200, {
              ...SEC_HEADERS,
              'Content-Type': 'text/csv; charset=utf-8',
              'Content-Disposition': `attachment; filename="${filename}"`,
            });
            return res.end(csv);
          }
        }
      }

      for (const [method, re, handler, minRole] of routes) {
        const m = url.pathname.match(re);
        if (m && method === req.method) {
          if (minRole === 'admin' && user.role !== 'admin') throw new HttpError(403, 'هذه الصلاحية للمدير فقط');
          const ctx = { url, status: 200, user, body: ['POST', 'PUT'].includes(method) ? await readBody(req) : undefined };
          const result = handler(ctx, ...m.slice(1));
          return send(res, ctx.status, result);
        }
      }
      throw new HttpError(404, 'غير موجود');
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      send(res, 500, { error: 'خطأ في الخادم' });
    }
  });
  return server;
}

module.exports = { createApp };
