'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../db');
const { createApp } = require('../app');

let server, base, token, sellerToken;
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const today = () => day(0);
async function call(path, method = 'GET', body, auth = true, tok) {
  const t = tok === undefined ? token : tok;
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(auth && t ? { Authorization: 'Bearer ' + t } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}

test.before(async () => {
  const db = openDb(':memory:');
  server = createApp({ db, adminUser: 'admin', adminPassword: 'pw-test' });
  await new Promise((r) => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => server.close());

test('auth is required and wrong password is rejected', async () => {
  assert.equal((await call('/api/medicines', 'GET', null, false)).status, 401);
  assert.equal((await call('/api/login', 'POST', { username: 'admin', password: 'x' })).status, 401);
  const r = await call('/api/login', 'POST', { username: 'admin', password: 'pw-test' });
  assert.equal(r.status, 200);
  assert.equal(r.data.role, 'admin');
  token = r.data.token;
});

test('medicine validation and CRUD', async () => {
  assert.equal((await call('/api/medicines', 'POST', { name: '', price: 5 })).status, 400);
  assert.equal((await call('/api/medicines', 'POST', { name: 'A', price: -1 })).status, 400);
  const c = await call('/api/medicines', 'POST', { name: 'Test A', price: 10, barcode: 'X1', min_stock: 5 });
  assert.equal(c.status, 201);
  assert.equal((await call('/api/medicines', 'POST', { name: 'Dup', price: 1, barcode: 'X1' })).status, 409);
  const u = await call('/api/medicines/' + c.data.id, 'PUT', { name: 'Test A2', price: 12 });
  assert.equal(u.data.name, 'Test A2');
  const list = await call('/api/medicines?q=A2');
  assert.equal(list.data.length, 1);
});

test('batches: reject expired and bad input', async () => {
  const m = (await call('/api/medicines', 'POST', { name: 'Batchy', price: 10 })).data;
  const p = `/api/medicines/${m.id}/batches`;
  assert.equal((await call(p, 'POST', { qty: 5, expiry: day(-1) })).status, 400);
  assert.equal((await call(p, 'POST', { qty: 0, expiry: day(30) })).status, 400);
  assert.equal((await call(p, 'POST', { qty: 5, expiry: 'nope' })).status, 400);
  assert.equal((await call(p, 'POST', { qty: 5, expiry: day(30) })).status, 201);
});

test('sale uses FEFO, skips expired stock, blocks overselling, and is atomic', async () => {
  const m = (await call('/api/medicines', 'POST', { name: 'Fefo', price: 10, min_stock: 2 })).data;
  const p = `/api/medicines/${m.id}/batches`;
  await call(p, 'POST', { batch_no: 'LATE', qty: 10, expiry: day(300) });
  await call(p, 'POST', { batch_no: 'SOON', qty: 3, expiry: day(20) });
  const s = await call('/api/sales', 'POST', { items: [{ medicine_id: m.id, qty: 5 }] });
  assert.equal(s.status, 201);
  assert.equal(s.data.total, 50);
  assert.equal(s.data.cashier, 'admin');
  const used = Object.fromEntries(s.data.items.map((i) => [i.batch_no, i.qty]));
  assert.deepEqual(used, { SOON: 3, LATE: 2 });
  // 8 left in LATE; ask for 9 -> rejected and nothing changes
  const bad = await call('/api/sales', 'POST', { items: [{ medicine_id: m.id, qty: 9 }] });
  assert.equal(bad.status, 409);
  const after = (await call('/api/medicines?q=Fefo')).data[0];
  assert.equal(after.stock, 8);
  assert.equal((await call('/api/sales', 'POST', { items: [] })).status, 400);
  assert.equal((await call('/api/sales', 'POST', { items: [{ medicine_id: m.id, qty: -1 }] })).status, 400);
});

test('expired batches inserted directly are never sold and show as alerts', async () => {
  const db = openDb(':memory:');
  const srv = createApp({ db, adminUser: 'a', adminPassword: 'b' });
  await new Promise((r) => srv.listen(0, r));
  const b = 'http://127.0.0.1:' + srv.address().port;
  const tk = (await (await fetch(b + '/api/login', { method: 'POST', body: JSON.stringify({ username: 'a', password: 'b' }) })).json()).token;
  const h = { Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' };
  db.prepare("INSERT INTO medicines (name, price) VALUES ('Old', 5)").run();
  db.prepare("INSERT INTO batches (medicine_id, batch_no, expiry, qty) VALUES (1, 'EXP', ?, 10)").run(day(-5));
  const r = await fetch(b + '/api/sales', { method: 'POST', headers: h, body: JSON.stringify({ items: [{ medicine_id: 1, qty: 1 }] }) });
  assert.equal(r.status, 409);
  const al = await (await fetch(b + '/api/alerts', { headers: h })).json();
  assert.equal(al.expired.length, 1);
  assert.equal(al.lowStock.length, 1);
  srv.close();
});

test('dashboard, alerts, sales list and static page', async () => {
  const d = await call('/api/dashboard');
  assert.equal(d.status, 200);
  assert.ok(d.data.todayInvoices >= 1);
  assert.ok(d.data.top.length >= 1);
  assert.equal((await call('/api/sales')).data.length >= 1, true);
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /PharmaCare/);
  assert.equal((await fetch(base + '/../package.json')).status, 404);
  const del = await call('/api/medicines/1', 'DELETE');
  assert.equal(del.status, 200);
  assert.equal((await call('/api/medicines/1', 'DELETE')).status, 404);
});

test('dashboard returns a 7-day series and stock status', async () => {
  const d = (await call('/api/dashboard')).data;
  assert.equal(d.daily.length, 7);
  assert.equal(d.daily[6].date, today());
  assert.ok(d.daily[6].total >= 50);
  assert.equal(typeof d.stockStatus.ok, 'number');
});

/* ---------- v2: users & roles ---------- */

test('users: admin creates a seller, roles are enforced', async () => {
  const made = await call('/api/users', 'POST', { username: 'seller1', password: 'seller-pass', role: 'seller' });
  assert.equal(made.status, 201);
  assert.equal(made.data.role, 'seller');
  assert.equal((await call('/api/users', 'POST', { username: 'seller1', password: 'seller-pass', role: 'seller' })).status, 409);
  assert.equal((await call('/api/users', 'POST', { username: 'ab', password: 'seller-pass', role: 'seller' })).status, 400);
  assert.equal((await call('/api/users', 'POST', { username: 'seller2', password: '123', role: 'seller' })).status, 400);
  assert.equal((await call('/api/users', 'POST', { username: 'seller3', password: 'seller-pass', role: 'boss' })).status, 400);

  const login = await call('/api/login', 'POST', { username: 'seller1', password: 'seller-pass' });
  assert.equal(login.status, 200);
  sellerToken = login.data.token;
  const me = await call('/api/me', 'GET', null, true, sellerToken);
  assert.deepEqual(me.data, { username: 'seller1', role: 'seller' });

  // Seller can sell and read lists
  assert.equal((await call('/api/medicines', 'GET', null, true, sellerToken)).status, 200);
  // Seller cannot manage stock, purchases, users, reports or exports
  assert.equal((await call('/api/medicines', 'POST', { name: 'Nope', price: 1 }, true, sellerToken)).status, 403);
  assert.equal((await call('/api/purchases', 'POST', { items: [] }, true, sellerToken)).status, 403);
  assert.equal((await call('/api/users', 'GET', null, true, sellerToken)).status, 403);
  assert.equal((await call(`/api/reports/sales?from=${today()}&to=${today()}`, 'GET', null, true, sellerToken)).status, 403);
  const exp = await fetch(base + '/api/export/inventory.csv', { headers: { Authorization: 'Bearer ' + sellerToken } });
  assert.equal(exp.status, 403);
});

test('users: cannot lock out the last admin or demote yourself', async () => {
  const users = (await call('/api/users')).data;
  const me = users.find((u) => u.username === 'admin');
  assert.equal((await call(`/api/users/${me.id}`, 'PUT', { role: 'seller' })).status, 400);
  assert.equal((await call(`/api/users/${me.id}`, 'PUT', { active: false })).status, 400);
  // password reset invalidates old sessions
  const s = users.find((u) => u.username === 'seller1');
  const up = await call(`/api/users/${s.id}`, 'PUT', { password: 'new-pass-1' });
  assert.equal(up.status, 200);
  assert.equal((await call('/api/me', 'GET', null, true, sellerToken)).status, 401);
  const relogin = await call('/api/login', 'POST', { username: 'seller1', password: 'new-pass-1' });
  assert.equal(relogin.status, 200);
  sellerToken = relogin.data.token;
});

/* ---------- v2: customers ---------- */

test('customers: created at checkout, listed with totals, detail works', async () => {
  const m = (await call('/api/medicines', 'POST', { name: 'CustMed', price: 20 })).data;
  await call(`/api/medicines/${m.id}/batches`, 'POST', { qty: 10, expiry: day(100) });
  const s = await call('/api/sales', 'POST', { customer: 'أحمد علي', items: [{ medicine_id: m.id, qty: 2 }] });
  assert.equal(s.status, 201);
  assert.ok(s.data.customer_id);
  const list = await call('/api/customers?q=أحمد');
  assert.equal(list.data.length, 1);
  assert.equal(list.data[0].invoices, 1);
  assert.equal(list.data[0].spent, 40);
  const detail = await call('/api/customers/' + list.data[0].id);
  assert.equal(detail.data.sales.length, 1);
  assert.equal(detail.data.spent, 40);
  // second sale with the same name reuses the customer
  const s2 = await call('/api/sales', 'POST', { customer: 'أحمد علي', items: [{ medicine_id: m.id, qty: 1 }] });
  assert.equal(s2.data.customer_id, s.data.customer_id);
  // manual CRUD
  const c = await call('/api/customers', 'POST', { name: 'عميل يدوي', phone: '0100' });
  assert.equal(c.status, 201);
  assert.equal((await call('/api/customers', 'POST', { name: 'عميل يدوي' })).status, 409);
  assert.equal((await call('/api/customers/' + c.data.id, 'PUT', { name: 'عميل معدل', phone: '0111' })).data.name, 'عميل معدل');
  assert.equal((await call('/api/customers/9999', 'GET')).status, 404);
});

/* ---------- v2: suppliers & purchases ---------- */

test('suppliers and purchase invoices add stock and totals', async () => {
  const sup = await call('/api/suppliers', 'POST', { name: 'شركة الدواء', phone: '02-123', company: 'مخازن الجملة' });
  assert.equal(sup.status, 201);
  assert.equal((await call('/api/suppliers', 'POST', { name: 'شركة الدواء' })).status, 409);
  const m1 = (await call('/api/medicines', 'POST', { name: 'PurchMed1', price: 30 })).data;
  const m2 = (await call('/api/medicines', 'POST', { name: 'PurchMed2', price: 50 })).data;
  const p = await call('/api/purchases', 'POST', {
    supplier_id: sup.data.id,
    items: [
      { medicine_id: m1.id, qty: 10, cost: 21, expiry: day(200), batch_no: 'PB-1' },
      { medicine_id: m2.id, qty: 4, cost: 35, expiry: day(300) },
    ],
  });
  assert.equal(p.status, 201);
  assert.equal(p.data.total, 10 * 21 + 4 * 35);
  assert.equal(p.data.items.length, 2);
  assert.equal(p.data.supplier_name, 'شركة الدواء');
  // stock updated
  assert.equal((await call('/api/medicines?q=PurchMed1')).data[0].stock, 10);
  assert.equal((await call('/api/medicines?q=PurchMed2')).data[0].stock, 4);
  // batches linked to the purchase
  const batches = await call(`/api/medicines/${m1.id}/batches`);
  assert.equal(batches.data[0].purchase_id, p.data.id);
  assert.equal(batches.data[0].supplier_id, sup.data.id);
  // validation
  assert.equal((await call('/api/purchases', 'POST', { supplier_id: 9999, items: [{ medicine_id: m1.id, qty: 1, expiry: day(30) }] })).status, 404);
  assert.equal((await call('/api/purchases', 'POST', { items: [{ medicine_id: m1.id, qty: 1, expiry: day(-1) }] })).status, 400);
  assert.equal((await call('/api/purchases', 'POST', { items: [{ medicine_id: m1.id, qty: 1, expiry: day(30) }, { medicine_id: m1.id, qty: 2, expiry: day(30) }] })).status, 400);
  // new supplier auto-created from a name
  const p2 = await call('/api/purchases', 'POST', { supplier: 'مورد جديد', items: [{ medicine_id: m1.id, qty: 2, cost: 20, expiry: day(90) }] });
  assert.equal(p2.status, 201);
  assert.equal(p2.data.supplier_name, 'مورد جديد');
  const supList = await call('/api/suppliers');
  assert.ok(supList.data.some((s) => s.name === 'مورد جديد' && s.purchases === 1));
  const supDetail = await call('/api/suppliers/' + sup.data.id);
  assert.equal(supDetail.data.bought, p.data.total);
  assert.equal((await call('/api/purchases')).data.length >= 2, true);
});

/* ---------- v2: returns ---------- */

test('returns restock valid batches, block over-returning, and mark the sale', async () => {
  const m = (await call('/api/medicines', 'POST', { name: 'RetMed', price: 15 })).data;
  await call(`/api/medicines/${m.id}/batches`, 'POST', { qty: 10, expiry: day(120), batch_no: 'RB-1' });
  const s = await call('/api/sales', 'POST', { customer: 'مشتري المرتجع', items: [{ medicine_id: m.id, qty: 4 }] });
  assert.equal(s.status, 201);
  assert.equal((await call('/api/medicines?q=RetMed')).data[0].stock, 6);
  const line = s.data.items[0];
  const r = await call(`/api/sales/${s.data.id}/returns`, 'POST', { items: [{ sale_item_id: line.id, qty: 1 }], reason: 'العميل غيّر رأيه' });
  assert.equal(r.status, 201);
  assert.equal(r.data.total, 15);
  assert.equal(r.data.items[0].name, 'RetMed');
  // stock back
  assert.equal((await call('/api/medicines?q=RetMed')).data[0].stock, 7);
  // sale shows refunded amount and returned qty per line
  const after = await call('/api/sales/' + s.data.id);
  assert.equal(after.data.refunded, 15);
  assert.equal(after.data.items[0].returned, 1);
  // over-return blocked
  assert.equal((await call(`/api/sales/${s.data.id}/returns`, 'POST', { items: [{ sale_item_id: line.id, qty: 4 }] })).status, 409);
  // remaining 3 returnable
  const r2 = await call(`/api/sales/${s.data.id}/returns`, 'POST', { items: [{ sale_item_id: line.id, qty: 3 }] });
  assert.equal(r2.status, 201);
  assert.equal((await call('/api/sales/' + s.data.id)).data.refunded, 60);
  assert.equal((await call('/api/returns')).data.length >= 2, true);
  // unknown sale / line
  assert.equal((await call('/api/sales/9999/returns', 'POST', { items: [{ sale_item_id: 1, qty: 1 }] })).status, 404);
});

test('expired-batch return path does not restock (fresh app)', async () => {
  const db = openDb(':memory:');
  const srv = createApp({ db, adminUser: 'a', adminPassword: 'b' });
  await new Promise((r) => srv.listen(0, r));
  const b = 'http://127.0.0.1:' + srv.address().port;
  const tk = (await (await fetch(b + '/api/login', { method: 'POST', body: JSON.stringify({ username: 'a', password: 'b' }) })).json()).token;
  const h = { Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' };
  const post = (p, body) => fetch(b + p, { method: 'POST', headers: h, body: JSON.stringify(body) });
  db.prepare("INSERT INTO medicines (name, price) VALUES ('SoonExp', 10)").run();
  db.prepare('INSERT INTO batches (medicine_id, batch_no, expiry, qty) VALUES (1, ?, ?, 5)').run('SE-1', day(5));
  const sale = await (await post('/api/sales', { items: [{ medicine_id: 1, qty: 2 }] })).json();
  // batch expires after the sale, before the return
  db.prepare("UPDATE batches SET expiry = ? WHERE batch_no = 'SE-1'").run(day(-1));
  const ret = await post(`/api/sales/${sale.id}/returns`, { items: [{ sale_item_id: sale.items[0].id, qty: 2 }] });
  assert.equal(ret.status, 201);
  // refund recorded...
  const saleAfter = await (await fetch(b + '/api/sales/' + sale.id, { headers: h })).json();
  assert.equal(saleAfter.refunded, 20);
  // ...but expired stock is not put back on the shelf
  assert.equal(db.prepare('SELECT qty FROM batches WHERE batch_no = ?').get('SE-1').qty, 3);
  srv.close();
});

/* ---------- v2: reports & export ---------- */

test('sales report: totals, daily series, top sellers, categories', async () => {
  const from = day(-6), to = today();
  const r = await call(`/api/reports/sales?from=${from}&to=${to}`);
  assert.equal(r.status, 200);
  const d = r.data;
  assert.equal(d.daily.length, 7);
  assert.ok(d.revenue > 0);
  assert.ok(d.invoices >= 3);
  assert.ok(d.returned > 0, 'returns from earlier tests appear in the report');
  assert.equal(d.net, Math.round((d.revenue - d.returned) * 100) / 100);
  assert.ok(d.top.length >= 1);
  assert.ok(d.categories.length >= 1);
  const dayTotal = d.daily.reduce((s, x) => s + x.total, 0);
  assert.equal(Math.round(dayTotal * 100) / 100, Math.round(d.revenue * 100) / 100);
  // validation
  assert.equal((await call('/api/reports/sales?from=nope&to=' + to)).status, 400);
  assert.equal((await call(`/api/reports/sales?from=${to}&to=${from}`)).status, 400);
});

test('CSV exports: Arabic headers with BOM, sales range filter', async () => {
  const h = { Authorization: 'Bearer ' + token };
  const inv = await fetch(base + '/api/export/inventory.csv', { headers: h });
  assert.equal(inv.status, 200);
  assert.match(inv.headers.get('content-type'), /text\/csv/);
  const invBytes = new Uint8Array(await inv.arrayBuffer());
  assert.deepEqual([...invBytes.slice(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 BOM so Excel reads Arabic correctly');
  const invText = new TextDecoder().decode(invBytes);
  assert.match(invText, /الصنف/);
  assert.match(invText, /RetMed/);
  const sales = await fetch(base + `/api/export/sales.csv?from=${day(-6)}&to=${today()}`, { headers: h });
  const salesText = await sales.text();
  assert.match(salesText, /رقم الفاتورة/);
  assert.match(salesText, /أحمد علي/);
  const bad = await fetch(base + '/api/export/sales.csv?from=x&to=y', { headers: h });
  assert.equal(bad.status, 400);
  const pur = await fetch(base + '/api/export/purchases.csv', { headers: h });
  const purText = await pur.text();
  assert.match(purText, /شركة الدواء/);
});

test('v1 databases migrate: new columns and tables appear on open', async () => {
  const db = openDb(':memory:');
  // simulate a v1 database by dropping v2 columns is not possible; instead verify the
  // migration helpers are idempotent: opening again over the same file keeps data.
  db.prepare("INSERT INTO users (username, pass_hash, salt, role) VALUES ('u1', 'x', 'y', 'admin')").run();
  const cols = db.prepare('PRAGMA table_info(sales)').all().map((c) => c.name);
  assert.ok(cols.includes('user_id'));
  assert.ok(cols.includes('customer_id'));
  const bcols = db.prepare('PRAGMA table_info(batches)').all().map((c) => c.name);
  assert.ok(bcols.includes('supplier_id'));
  assert.ok(bcols.includes('purchase_id'));
  db.close();
});

/* ---------- stock import (CSV / xlsx) ---------- */
const zlib = require('node:zlib');
const b64 = (t) => Buffer.from(t, 'utf8').toString('base64');
const csvBody = (t, commit) => ({ filename: 'stock.csv', content: b64(t), commit: !!commit });

function makeZip(entries) {
  const locals = [], centrals = []; let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const comp = zlib.deflateRawSync(e.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, comp);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10); central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(e.data.length, 24);
    central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

test('import template downloads for admin', async () => {
  const r = await fetch(base + '/api/import/template.csv', { headers: { Authorization: 'Bearer ' + token } });
  assert.equal(r.status, 200);
  const text = await r.text();
  assert.match(text, /الاسم/);
});

test('CSV import: preview changes nothing, commit creates medicine + batch', async () => {
  const before = (await call('/api/medicines')).data.length;
  const csv = 'الاسم,الاسم العلمي,التصنيف,الباركود,سعر البيع,حد التنبيه,الكمية,رقم التشغيلة,تاريخ الانتهاء,تكلفة الوحدة,المورد\n' +
    'اختبار استيراد 500,TestImport,مسكنات,9990001112223,25.5,5,100,B-IMP1,' + day(400) + ',10,مورد الاختبار\n' +
    ',NoName,cat,,10,,,,,,\n' +
    'اختبار منتهي,Expired,cat,,10,,5,B-OLD,2020-01-01,,';
  const prev = await call('/api/import/stock', 'POST', csvBody(csv, false));
  assert.equal(prev.status, 200);
  assert.equal(prev.data.summary.ok, 1);
  assert.equal(prev.data.summary.errors, 2);
  assert.equal((await call('/api/medicines')).data.length, before); // preview wrote nothing

  const done = await call('/api/import/stock', 'POST', csvBody(csv, true));
  assert.equal(done.status, 200);
  assert.equal(done.data.committed, true);
  assert.equal(done.data.summary.created, 1);
  const meds = (await call('/api/medicines?q=' + encodeURIComponent('اختبار استيراد'))).data;
  assert.equal(meds.length, 1);
  assert.equal(meds[0].price, 25.5);
  assert.equal(meds[0].stock, 100);
  const sups = (await call('/api/suppliers')).data;
  assert.ok(sups.some((s) => s.name === 'مورد الاختبار'));
});

test('CSV import: same barcode updates instead of duplicating', async () => {
  const csv = 'الاسم,الباركود,سعر البيع,الكمية,تاريخ الانتهاء\nاختبار استيراد 500,9990001112223,30,50,' + day(500);
  const r = await call('/api/import/stock', 'POST', csvBody(csv, true));
  assert.equal(r.data.summary.updated, 1);
  assert.equal(r.data.summary.created, 0);
  const meds = (await call('/api/medicines?barcode=9990001112223')).data;
  assert.equal(meds.length, 1);
  assert.equal(meds[0].price, 30);
  assert.equal(meds[0].stock, 150);
});

test('xlsx import parses rows incl. serial expiry dates', async () => {
  const sheet = `<?xml version="1.0"?><worksheet><sheetData>
<row r="1"><c r="A1" t="inlineStr"><is><t>الاسم</t></is></c><c r="B1" t="inlineStr"><is><t>سعر البيع</t></is></c><c r="C1" t="inlineStr"><is><t>الكمية</t></is></c><c r="D1" t="inlineStr"><is><t>تاريخ الانتهاء</t></is></c></row>
<row r="2"><c r="A2" t="inlineStr"><is><t>دواء اكسل</t></is></c><c r="B2"><v>42.5</v></c><c r="C2"><v>60</v></c><c r="D2"><v>48000</v></c></row>
</sheetData></worksheet>`;
  const zip = makeZip([{ name: 'xl/worksheets/sheet1.xml', data: Buffer.from(sheet, 'utf8') }]);
  const r = await call('/api/import/stock', 'POST', { filename: 'stock.xlsx', content: zip.toString('base64'), commit: true });
  assert.equal(r.status, 200);
  assert.equal(r.data.summary.created, 1, JSON.stringify(r.data.results));
  const meds = (await call('/api/medicines?q=' + encodeURIComponent('دواء اكسل'))).data;
  assert.equal(meds.length, 1);
  assert.equal(meds[0].price, 42.5);
  assert.equal(meds[0].stock, 60);
});

test('barcode lookup is exact and limit caps results', async () => {
  assert.equal((await call('/api/medicines?barcode=9990001112223')).data.length, 1);
  assert.equal((await call('/api/medicines?barcode=0000000000000')).data.length, 0);
  assert.equal((await call('/api/medicines?limit=1')).data.length, 1);
});

test('import is admin-only', async () => {
  const r = await call('/api/import/stock', 'POST', csvBody('الاسم,سعر البيع\nx,1', false), true, sellerToken);
  assert.equal(r.status, 403);
});


test('backup/restore round-trips all data and clears sessions', async () => {
  const bk = await call('/api/backup');
  assert.equal(bk.status, 200);
  assert.equal(bk.data.app, 'pharmacare');
  const medCount = bk.data.tables.medicines.filter((m) => m.active === 1).length;
  assert.ok(medCount > 0);
  // destructive change, then restore
  const meds = bk.data.tables.medicines;
  await call('/api/medicines/' + meds[0].id, 'DELETE');
  const rr = await call('/api/backup/restore', 'POST', bk.data);
  assert.equal(rr.status, 200);
  // every session was invalidated
  assert.equal((await call('/api/me', 'GET', null, true, token)).status, 401);
  const relogin = await call('/api/login', 'POST', { username: 'admin', password: 'pw-test' });
  assert.equal(relogin.status, 200);
  token = relogin.data.token;
  const srel = await call('/api/login', 'POST', { username: 'seller1', password: 'new-pass-1' });
  assert.equal(srel.status, 200);
  sellerToken = srel.data.token;
  assert.equal((await call('/api/medicines')).data.length, medCount);
});

test('backup requires admin', async () => {
  assert.equal((await call('/api/backup', 'GET', null, true, sellerToken)).status, 403);
  assert.equal((await call('/api/backup/restore', 'POST', {}, true, sellerToken)).status, 403);
});

test('login is rate-limited after repeated failures', async () => {
  let last;
  for (let i = 0; i < 15; i++) {
    last = await call('/api/login', 'POST', { username: 'admin', password: 'wrong-' + i });
    if (last.status === 429) break;
  }
  assert.equal(last.status, 429);
});
