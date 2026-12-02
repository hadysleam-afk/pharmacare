'use strict';
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { openDb } = require('./db');
const { createApp } = require('./app');

const port = Number(process.env.PORT || 3000);
const dbFile = process.env.DB_FILE || path.join(__dirname, 'data', 'pharmacare.db');
const adminUser = process.env.ADMIN_USER || 'admin';
let adminPassword = process.env.ADMIN_PASSWORD || 'demo1234';

const db = openDb(dbFile);
if (!process.env.ADMIN_PASSWORD) {
  const hasUsers = db.prepare('SELECT 1 FROM users LIMIT 1').get();
  if (!hasUsers && process.env.DEMO_MODE !== '1') {
    // First real run with no password configured: generate a random one instead of a known default.
    adminPassword = require('node:crypto').randomBytes(6).toString('base64url');
    const f = path.join(path.dirname(dbFile), 'كلمة-المرور-الأولى.txt');
    try { fs.mkdirSync(path.dirname(dbFile), { recursive: true }); fs.writeFileSync(f, `admin / ${adminPassword}\nغيّرها بعد أول دخول\n`); } catch {}
    console.warn(`[PharmaCare] First run: admin password is ${adminPassword} (also saved in ${f}). Change it after login.`);
  } else if (!hasUsers) {
    console.warn('[PharmaCare] DEMO_MODE with default password demo1234.');
  }
}

/* Automatic daily backups: a consistent copy of the SQLite file per day, last 14 kept. */
const backupDir = path.join(path.dirname(dbFile), 'backups');
function dailyBackup() {
  try {
    const stamp = new Date().toISOString().slice(0, 10);
    const dest = path.join(backupDir, `pharmacare-${stamp}.db`);
    if (fs.existsSync(dest)) return;
    fs.mkdirSync(backupDir, { recursive: true });
    db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
    const old = fs.readdirSync(backupDir).filter((f) => /^pharmacare-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
    while (old.length > 14) fs.unlinkSync(path.join(backupDir, old.shift()));
    console.log(`[PharmaCare] Daily backup: ${dest}`);
  } catch (e) {
    console.error('[PharmaCare] Daily backup failed:', e.message);
  }
}
if (dbFile !== ':memory:') {
  dailyBackup();
  setInterval(dailyBackup, 3600 * 1000).unref();
}

createApp({ db, adminUser, adminPassword }).listen(port, '0.0.0.0', () => {
  console.log(`PharmaCare running on http://localhost:${port}`);
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const n of list || []) {
      if (n.family === 'IPv4' && !n.internal) {
        console.log(`On this network (other PCs): http://${n.address}:${port}`);
      }
    }
  }
});
