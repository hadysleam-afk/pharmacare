'use strict';
const ICONS = {
  logo: '<path d="M12 5v14M5 12h14"/>',
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.6 12.2a1 1 0 0 0 1 .8h8.8a1 1 0 0 0 1-.8L20 7H6"/>',
  box: '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  receipt: '<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  money: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  pill: '<path d="M10.5 20.5a5 5 0 0 1-7-7l10-10a5 5 0 0 1 7 7z"/><path d="M8.5 8.5l7 7"/>',
  warn: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  down: '<path d="M12 4v13M6 12l6 6 6-6"/>',
  arrow: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  print: '<path d="M6 9V3h12v6M6 18H4v-7h16v7h-2"/><rect x="6" y="14" width="12" height="7"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  wallet: '<path d="M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 7l12-4v4M17 14h2"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M17.5 14.5c2.6.7 4 2.8 4 5.5"/>',
  truck: '<path d="M1 5h13v11H1z"/><path d="M14 9h4l3 3v4h-7z"/><circle cx="6" cy="18.5" r="1.8"/><circle cx="17" cy="18.5" r="1.8"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4a3 3 0 0 1 6 0M9 11h6M9 15h6"/>',
  chart: '<path d="M3 21h18"/><path d="M7 21v-8M12 21V5M17 21v-12"/>',
  shield: '<path d="M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z"/><path d="M9 12l2 2 4-4"/>',
  rotate: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  percent: '<path d="M19 5L5 19"/><circle cx="7.5" cy="7.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/>',
};
const icon = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const hydrateIcons = (root = document) => root.querySelectorAll('[data-icon]').forEach((e) => { if (!e.firstChild) e.innerHTML = icon(e.dataset.icon); });

let token = sessionStorage.getItem('token');
let me = { username: sessionStorage.getItem('username') || '', role: sessionStorage.getItem('role') || 'admin' };
const isAdmin = () => me.role === 'admin';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const egp = (n) => `${money(n)} <small>ج.م</small>`;
const dayName = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('ar-EG', { weekday: 'short', timeZone: 'UTC' });
// Everything in the UI is Cairo time; the pharmacy business day rolls at 02:00.
const CAIRO_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
const cairoToday = () => CAIRO_DATE.format(new Date());
const bizToday = () => CAIRO_DATE.format(new Date(Date.now() - 2 * 3600000));
const bizDay = (offset) => CAIRO_DATE.format(new Date(Date.now() - 2 * 3600000 + offset * 86400000));
const cairoHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
const PAY_LABELS = { cash: 'كاش', card: 'فيزا', instapay: 'إنستاباي' };
const daysLeft = (iso) => Math.round((new Date(iso + 'T00:00:00Z') - new Date(cairoToday() + 'T00:00:00Z')) / 86400000);

let toastTimer;
function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = ''), 3200);
}
async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/login') { logout(); throw new Error(data.error); }
  if (!r.ok) throw new Error(data.error || 'حدث خطأ');
  return data;
}
// Authenticated file download (CSV exports carry the session token, so a plain link will not work).
async function download(path, fallbackName) {
  const r = await fetch('/api' + path, { headers: { Authorization: 'Bearer ' + token } });
  if (r.status === 401) return logout();
  if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error || 'فشل التصدير'); }
  const blob = await r.blob();
  const cd = r.headers.get('content-disposition') || '';
  const name = (cd.match(/filename="([^"]+)"/) || [])[1] || fallbackName;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function logout() {
  const dying = token;
  token = null; sessionStorage.removeItem('token'); sessionStorage.removeItem('username'); sessionStorage.removeItem('role');
  if (dying) fetch('/api/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + dying } }).catch(() => {});
  $('#app').classList.add('hidden'); $('#login').classList.remove('hidden');
}

// count-up animation for hero/stat numbers
function countUp(root) {
  root.querySelectorAll('[data-count]').forEach((el) => {
    const end = Number(el.dataset.count), dec = Number(el.dataset.dec || 0), t0 = performance.now();
    const step = (t) => {
      const p = Math.min(1, (t - t0) / 700), v = end * (1 - Math.pow(1 - p, 3));
      el.firstChild.nodeValue = v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
const skeleton = (el) => { el.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>'; };
const empty = (ic, title, text, action = '') => `<div class="empty"><div class="ring">${icon(ic)}</div><b>${title}</b><div>${text}</div>${action}</div>`;

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target), btn = e.target.querySelector('button');
  btn.disabled = true; $('#loginError').textContent = '';
  try {
    const r = await api('/login', 'POST', { username: f.get('username'), password: f.get('password') });
    token = r.token; me = { username: r.username, role: r.role };
    sessionStorage.setItem('token', token); sessionStorage.setItem('username', me.username); sessionStorage.setItem('role', me.role);
    start();
  } catch (err) { $('#loginError').textContent = err.message; }
  btn.disabled = false;
});
$('#logout').addEventListener('click', logout);
$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.tab); });

const TITLES = {
  dashboard: ['لوحة التحكم', 'نظرة سريعة على أداء الصيدلية اليوم'],
  pos: ['نقطة البيع', 'ابحث عن الدواء وأضفه للفاتورة. اضغط / للبحث السريع'],
  sales: ['الفواتير', 'آخر 100 فاتورة بيع ومرتجعاتها'],
  customers: ['العملاء', 'سجل العملاء ومشترياتهم'],
  inventory: ['المخزون', 'كل الأدوية والتشغيلات وتواريخ الصلاحية'],
  purchases: ['المشتريات', 'فواتير الشراء من الموردين، وكل فاتورة تضيف تشغيلات للمخزون'],
  suppliers: ['الموردون', 'شركات التوريد وفواتيرهم'],
  alerts: ['التنبيهات', 'ما يحتاج تصرفًا الآن: المنتهي والقارب على الانتهاء والناقص'],
  reports: ['التقارير', 'مبيعات وأرباح أي فترة، مع تصدير Excel'],
  users: ['المستخدمون', 'حسابات الصيدلية وصلاحياتها (مدير / بائع)'],
};
const views = {
  dashboard: () => dashboard(), pos: () => pos(), sales: () => sales(), customers: () => customers(),
  inventory: () => inventory(), purchases: () => purchases(), suppliers: () => suppliers(),
  alerts: () => alerts(), reports: () => reports(), users: () => users(),
};
function show(tab) {
  if (!views[tab]) tab = 'dashboard';
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('main section').forEach((s) => s.classList.toggle('hidden', s.id !== tab));
  $('#pageTitle').textContent = TITLES[tab][0]; $('#pageSub').textContent = TITLES[tab][1];
  skeleton($('#' + tab));
  views[tab]().then(() => hydrateIcons($('#' + tab))).catch((e) => toast(e.message, true));
  refreshBadge();
}
async function refreshBadge() {
  try {
    const a = await api('/alerts'); const n = a.expired.length + a.nearExpiry.length + a.lowStock.length;
    const b = $('#alertBadge'); b.textContent = n; b.classList.toggle('hidden', n === 0);
  } catch { /* ignore */ }
}
function applyRole() {
  document.querySelectorAll('#tabs [data-role="admin"]').forEach((b) => b.classList.toggle('hidden', !isAdmin()));
  $('#meBox').innerHTML = `<span data-icon="user"></span><div><b>${esc(me.username)}</b><small>${isAdmin() ? 'مدير' : 'بائع'}</small></div>`;
  hydrateIcons($('#meBox'));
}
function start() { $('#login').classList.add('hidden'); $('#app').classList.remove('hidden'); applyRole(); hydrateIcons(); show('dashboard'); }
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
    const s = $('#posSearch:not(.hidden)') || $('#invSearch'); if (s && s.offsetParent) { e.preventDefault(); s.focus(); }
  }
});

/* ---------- dashboard ---------- */
async function dashboard() {
  const d = await api('/dashboard');
  const max = Math.max(1, ...d.daily.map((x) => x.total));
  const st = d.stockStatus, tot = Math.max(1, st.ok + st.low + st.expired);
  const C = 2 * Math.PI * 52; let off = 0;
  const seg = (n, color) => { const len = (n / tot) * C; const s = `<circle cx="70" cy="70" r="52" fill="none" stroke="${color}" stroke-width="20" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"/>`; off += len; return s; };
  const topMax = Math.max(1, ...d.top.map((t) => t.qty));
  const need = d.expiredCount + d.lowStockCount + d.nearExpiryCount;
  const greet = cairoHour() < 12 ? 'صباح الخير' : 'مساء الخير';
  $('#dashboard').innerHTML = `
    <div class="hero">
      <div>
        <h2>${greet}، مبيعات اليوم</h2>
        <div class="big"><span data-count="${d.todaySales}" data-dec="2">0</span><small>ج.م</small></div>
        <p>${d.todayInvoices} فاتورة اليوم · مبيعات الشهر ${money(d.monthSales)} ج.م</p>
        <p class="muted small">اليوم المحاسبي بيبدأ ${d.dayStartHour === 2 ? '٢:٠٠ ص' : d.dayStartHour + ':00'} · كل الأوقات بتوقيت القاهرة</p>
        <div class="cta"><button class="btn light" data-go="pos">${icon('cart')} بيع جديد</button><button class="btn ghost" data-go="${isAdmin() ? 'inventory' : 'sales'}">${icon('box')} ${isAdmin() ? 'إدارة المخزون' : 'الفواتير'}</button></div>
      </div>
      <div class="hero-side">
        <div class="mini wide"><div class="l">قيمة المخزون الصالح</div><div class="v">${money(d.stockValue)}</div><div class="s">بسعر التكلفة ${money(d.stockValueCost)} ج.م</div></div>
        <div class="mini"><div class="l">مستحق على العملاء</div><div class="v">${money(d.receivables)}</div></div>
        <div class="mini"><div class="l">عدد الأصناف</div><div class="v">${d.medicines}</div></div>
        <div class="mini warn"><div class="l">قاربت على النفاد</div><div class="v">${d.lowStockCount}</div></div>
        <div class="mini ${d.expiredCount ? 'bad' : ''}"><div class="l">دفعات منتهية</div><div class="v">${d.expiredCount}</div></div>
      </div>
    </div>
    ${need ? `<div class="attention ${d.expiredCount ? 'bad' : ''}" data-go="alerts">${d.expiredCount ? '<span class="pulse"></span>' : icon('warn')}
      <div><b>${need} تنبيه يحتاج انتباهك</b><div class="muted">${d.expiredCount ? `${d.expiredCount} دفعة منتهية الصلاحية (تكلفتها ${money(d.expiredLoss)} ج.م) · ` : ''}${d.nearExpiryCount} قاربت على الانتهاء · ${d.lowStockCount} مخزون منخفض</div></div>
      <span class="go">عرض التنبيهات ${icon('arrow')}</span></div>` : ''}
    <div class="grid two">
      <div class="card"><h2>${icon('trend')} مبيعات آخر 7 أيام</h2>
        <div class="bars">${d.daily.map((x, i) => `<div class="bar ${i === 6 ? 'today' : ''}" title="${esc(x.date)}: ${money(x.total)} ج.م"><span class="num">${x.total ? Math.round(x.total) : ''}</span><div class="col" style="height:0" data-h="${(x.total / max) * 100}"></div><span class="day">${i === 6 ? 'اليوم' : dayName(x.date)}</span></div>`).join('')}</div></div>
      <div class="card"><h2>${icon('pill')} حالة المخزون</h2>
        <div class="donut-wrap"><svg width="150" height="150" viewBox="0 0 140 140"><circle cx="70" cy="70" r="52" fill="none" stroke="#edf3f4" stroke-width="20"/>${seg(st.ok, '#14b8a6')}${seg(st.low, '#f59e0b')}${seg(st.expired, '#dc2626')}<text x="70" y="68" text-anchor="middle" font-size="26" font-weight="800" fill="#0f2a2e">${d.medicines}</text><text x="70" y="88" text-anchor="middle" font-size="11" fill="#64797d">صنف</text></svg>
        <div class="legend"><div><i style="background:#14b8a6"></i>سليم ${st.ok}</div><div><i style="background:#f59e0b"></i>ناقص ${st.low}</div><div><i style="background:#dc2626"></i>دفعات منتهية ${st.expired}</div></div></div></div>
    </div>
    <div class="card"><h2>${icon('trend')} الأكثر مبيعًا</h2>
      ${d.top.length ? `<div class="toplist">${d.top.map((t, i) => `<div class="toprow"><span class="rank">${i + 1}</span><span>${esc(t.name)}</span><span>${t.qty} وحدة</span><div class="meter"><span style="width:${(t.qty / topMax) * 100}%"></span></div></div>`).join('')}</div>`
      : empty('receipt', 'لا توجد مبيعات بعد', 'ابدأ أول عملية بيع من نقطة البيع', `<br><button class="btn primary" data-go="pos">${icon('cart')} بيع جديد</button>`)}</div>`;
  const root = $('#dashboard');
  root.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));
  requestAnimationFrame(() => requestAnimationFrame(() => root.querySelectorAll('.col').forEach((c) => (c.style.height = c.dataset.h + '%'))));
  countUp(root);
}

/* ---------- POS ---------- */
let cart = JSON.parse(sessionStorage.getItem('cart') || '[]');
const saveCart = () => sessionStorage.setItem('cart', JSON.stringify(cart));
async function pos() {
  const custs = await api('/customers');
  const el = $('#pos');
  el.innerHTML = `<div class="pos">
    <div><div class="toolbar"><div class="search">${icon('search')}<input id="posSearch" placeholder="امسح الباركود أو ابحث بالاسم (Enter للإضافة)" autocomplete="off" inputmode="search"></div><span class="muted small">اضغط <span class="kbd">/</span></span></div>
      <div class="products" id="posList"></div></div>
    <div class="card cart"><h2>${icon('receipt')} الفاتورة <span class="cart-count" id="cartCount">0</span></h2>
      <div class="shift-bar" id="shiftBar"></div>
      <div id="cart"></div>
      <label class="field">العميل <input id="customer" list="custList" placeholder="اسم موجود أو جديد (مطلوب للبيع الآجل)" autocomplete="off"></label>
      <datalist id="custList">${custs.map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist>
      <div class="pay-box">
        <div class="totals">
          <div class="tline"><span>الإجمالي</span><span id="cartSubtotal">0.00 ج.م</span></div>
          <div class="tline disc hidden" id="discRow"><span>الخصم</span><span id="discVal">0.00 ج.م</span></div>
          <div class="tline big"><span>المطلوب</span><span id="cartTotal">0.00 ج.م</span></div>
        </div>
        <div class="pay-row">
          <label class="field tight">خصم (ج.م)<input id="discount" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0"></label>
          <div class="field tight"><span class="lbl">طريقة الدفع</span><div class="pay-methods" id="payMethods">
            <button type="button" class="pay active" data-pay="cash">كاش</button>
            <button type="button" class="pay" data-pay="card">فيزا</button>
            <button type="button" class="pay" data-pay="instapay">إنستاباي</button></div></div>
        </div>
        <label class="field tight">المدفوع<input id="paid" type="number" min="0" step="0.01" inputmode="decimal" placeholder="المبلغ اللي اتدفع"></label>
        <div class="quick" id="paidQuick"><button type="button" data-amt="exact">بالظبط</button><button type="button" data-amt="50">50</button><button type="button" data-amt="100">100</button><button type="button" data-amt="200">200</button><button type="button" data-amt="500">500</button></div>
        <div class="pay-result" id="payResult"></div>
      </div>
      <button class="btn primary block" id="checkout">${icon('check')} إتمام البيع</button>
      <button class="btn block" id="clearCart" style="margin-top:8px">تفريغ الفاتورة</button></div></div>`;
  // Barcode cache: a scanner's Enter hits memory first, network second. Rebuilt per visit.
  const cache = new Map();
  const remember = (list) => list.forEach((m) => { if (m.barcode) cache.set(String(m.barcode), m); });
  let lastResults = [];
  const hint = () => { $('#posList').innerHTML = `<div style="grid-column:1/-1">${empty('search', 'امسح الباركود أو اكتب اسم الدواء', 'البحث يغطي الاسم والاسم العلمي والباركود')}</div>`; };
  const draw = (list) => {
    if (!$('#posSearch').value.trim() && !list.length) return hint();
    $('#posList').innerHTML = list.map((m) => `<button class="product" data-add="${m.id}" ${m.stock <= 0 ? 'disabled' : ''}>
      <span class="nm">${esc(m.name)}</span><span class="gn">${esc(m.generic)}</span>
      <span class="pr"><b>${money(m.price)} ج.م</b><span class="tag ${m.stock <= 0 ? 'low' : m.stock <= m.min_stock ? 'near' : 'ok'}">${m.stock <= 0 ? 'نفد' : 'متاح ' + m.stock}</span></span></button>`).join('')
      || `<div style="grid-column:1/-1">${empty('search', 'لا توجد نتائج', 'جرّب اسمًا أو باركودًا آخر')}</div>`;
    hydrateIcons($('#posList'));
  };
  // Server-side search with debounce + stale-response guard: instant even with thousands of items.
  let seq = 0, timer;
  const doSearch = async () => {
    const my = ++seq;
    const q = $('#posSearch').value.trim();
    const list = await api('/medicines?' + (q ? 'q=' + encodeURIComponent(q) + '&' : '') + 'limit=24');
    if (my !== seq) return;
    lastResults = list; remember(list); draw(list);
  };
  $('#posSearch').oninput = () => { clearTimeout(timer); timer = setTimeout(() => doSearch().catch((e) => toast(e.message, true)), 180); };
  const add = (m) => {
    if (!m || m.stock <= 0) return toast(m ? `نفد ${m.name} من المخزون` : 'الدواء غير موجود', true);
    const line = cart.find((c) => c.id === m.id);
    if (line) { if (line.qty >= m.stock) return toast(`المتاح من ${m.name} هو ${m.stock} فقط`, true); line.qty++; }
    else cart.push({ id: m.id, name: m.name, price: m.price, stock: m.stock, qty: 1 });
    drawCart();
  };
  const unknownCode = (v) => {
    if (!isAdmin()) return toast(`الباركود ${v} غير مسجل`, true);
    const d = $('#dlg');
    d.innerHTML = `<div class="dlg-head"><h2>${icon('warn')} باركود غير مسجل</h2><button type="button" class="x" id="cancelX">${icon('x')}</button></div>
      <div class="dlg-body"><p>الباركود <b dir="ltr">${esc(v)}</b> غير مسجل لأي دواء.</p><p class="muted">يمكنك تسجيله الآن كدواء جديد وسيُملأ الباركود تلقائيًا.</p></div>
      <div class="dlg-foot"><button class="btn primary" id="mkMed">${icon('plus')} إضافة دواء بهذا الباركود</button><button type="button" class="btn" id="cancel">إلغاء</button></div>`;
    hydrateIcons(d);
    $('#cancel').onclick = $('#cancelX').onclick = () => { d.close(); $('#posSearch').focus(); };
    $('#mkMed').onclick = () => { d.close(); medForm({ barcode: v }, doSearch); };
    d.showModal();
  };
  // Enter = scanner suffix or keyboard: exact barcode first (indexed, instant), else a single search hit.
  $('#posSearch').onkeydown = async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const input = e.target, v = input.value.trim();
    if (!v) return;
    try {
      let hit = cache.get(v);
      if (!hit) {
        const exact = await api('/medicines?barcode=' + encodeURIComponent(v));
        if (exact.length) { hit = exact[0]; remember(exact); }
      }
      if (!hit && lastResults.length === 1 && input.value.trim() === v) hit = lastResults[0];
      if (hit) { input.value = ''; add(hit); doSearch().catch(() => {}); }
      else { input.select(); unknownCode(v); }
    } catch (err) { toast(err.message, true); }
    input.focus();
  };
  let payMethod = 'cash', paidTouched = false, shift = null;
  const money2 = (n) => money(n) + ' ج.م';
  const subtotal = () => Math.round(cart.reduce((s, c) => s + c.price * c.qty, 0) * 100) / 100;
  const discountVal = () => {
    const v = Number($('#discount').value || 0);
    return Number.isFinite(v) && v > 0 ? Math.min(v, subtotal()) : 0;
  };
  const netTotal = () => Math.round((subtotal() - discountVal()) * 100) / 100;
  const drawPay = () => {
    const sub = subtotal(), disc = discountVal(), net = netTotal();
    $('#cartSubtotal').textContent = money2(sub);
    $('#discRow').classList.toggle('hidden', !disc);
    $('#discVal').textContent = '− ' + money2(disc);
    $('#cartTotal').textContent = money2(net);
    if (!paidTouched) $('#paid').value = net ? String(net) : '';
    const paid = Number($('#paid').value || 0);
    const box = $('#payResult');
    if (!cart.length) { box.innerHTML = ''; box.className = 'pay-result'; return; }
    if (paid > net) { box.className = 'pay-result change'; box.innerHTML = `<span>${icon('check')} الباقي للعميل</span><b>${money2(paid - net)}</b>`; }
    else if (paid < net) {
      const needName = !$('#customer').value.trim();
      box.className = 'pay-result due';
      box.innerHTML = `<span>${icon('wallet')} متبقي على العميل</span><b>${money2(net - paid)}</b>${needName ? '<div class="hint-line">اكتب اسم العميل عشان المبلغ يتسجل على حسابه</div>' : ''}`;
    } else { box.className = 'pay-result ok'; box.innerHTML = `<span>${icon('check')} مدفوع بالكامل</span><b>${money2(net)}</b>`; }
  };
  const drawShift = async () => {
    try {
      const cur = await api('/shifts/current');
      shift = cur.open;
      const bar = $('#shiftBar');
      if (!shift) {
        bar.className = 'shift-bar closed';
        bar.innerHTML = `<span>${icon('lock')} مفيش وردية مفتوحة</span><button type="button" class="btn sm primary" id="openShift">فتح وردية</button>`;
        $('#openShift').onclick = () => openShiftDialog(async () => { await drawShift(); });
      } else {
        bar.className = 'shift-bar open';
        bar.innerHTML = `<span>${icon('clock')} وردية مفتوحة من ${esc(shift.opened_at.slice(11, 16))} · بداية ${money2(shift.opening_float)} · كاش ${money2(cur.totals.cashSales)}</span><button type="button" class="btn sm" id="closeShift">إغلاق الوردية</button>`;
        $('#closeShift').onclick = () => closeShiftDialog(cur, async () => { await drawShift(); });
      }
      hydrateIcons(bar);
      $('#checkout').disabled = !cart.length || !shift;
    } catch { /* the bar stays empty if the call fails */ }
  };
  const drawCart = () => {
    saveCart();
    $('#cartCount').textContent = cart.reduce((s, c) => s + c.qty, 0);
    $('#cart').innerHTML = cart.length ? cart.map((c, i) => `<div class="cart-line"><div><div class="nm">${esc(c.name)}</div><div class="lp">${money(c.price)} × ${c.qty} = ${money(c.price * c.qty)} ج.م</div></div>
      <div class="qty"><button data-dec="${i}" aria-label="أنقص">−</button><span>${c.qty}</span><button data-inc="${i}" aria-label="زوّد">+</button></div>
      <button class="x" data-del="${i}" aria-label="حذف">${icon('x')}</button></div>`).join('')
      : empty('cart', 'الفاتورة فاضية', 'امسح باركود أو اضغط على أي دواء لإضافته');
    drawPay();
    $('#checkout').disabled = !cart.length || !shift;
    $('#clearCart').classList.toggle('hidden', !cart.length);
    hydrateIcons($('#cart'));
  };
  $('#discount').oninput = drawPay;
  $('#paid').oninput = () => { paidTouched = true; drawPay(); };
  $('#customer').oninput = drawPay;
  $('#payMethods').onclick = (e) => {
    const b = e.target.closest('[data-pay]'); if (!b) return;
    payMethod = b.dataset.pay;
    document.querySelectorAll('#payMethods .pay').forEach((x) => x.classList.toggle('active', x === b));
    if (payMethod !== 'cash') { paidTouched = true; $('#paid').value = String(netTotal()); }
    drawPay();
  };
  $('#paidQuick').onclick = (e) => {
    const b = e.target.closest('[data-amt]'); if (!b) return;
    paidTouched = true;
    $('#paid').value = b.dataset.amt === 'exact' ? String(netTotal()) : b.dataset.amt;
    drawPay();
  };
  $('#posList').onclick = (e) => { const b = e.target.closest('[data-add]'); if (!b) return; const m = lastResults.find((x) => x.id === Number(b.dataset.add)); if (m) add(m); };
  $('#cart').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.inc !== undefined) { const c = cart[+d.inc]; if (c.qty < c.stock) c.qty++; else toast(`المتاح ${c.stock} فقط`, true); }
    if (d.dec !== undefined) { const c = cart[+d.dec]; if (c.qty > 1) c.qty--; else cart.splice(+d.dec, 1); }
    if (d.del !== undefined) cart.splice(+d.del, 1);
    drawCart();
  };
  $('#clearCart').onclick = () => { cart = []; paidTouched = false; $('#discount').value = ''; $('#paid').value = ''; drawCart(); };
  $('#checkout').onclick = async (e) => {
    e.target.disabled = true;
    try {
      const body = {
        customer: $('#customer').value,
        items: cart.map((c) => ({ medicine_id: c.id, qty: c.qty })),
        discount: discountVal(),
        payment_method: payMethod,
        paid: $('#paid').value === '' ? undefined : Number($('#paid').value),
      };
      const s = await api('/sales', 'POST', body);
      cart = []; saveCart(); paidTouched = false;
      $('#discount').value = ''; $('#paid').value = ''; $('#customer').value = ''; payMethod = 'cash';
      document.querySelectorAll('#payMethods .pay').forEach((x) => x.classList.toggle('active', x.dataset.pay === 'cash'));
      refreshBadge(); receipt(s); pos();
    } catch (err) { toast(err.message, true); e.target.disabled = false; }
  };
  drawCart();
  hint();
  doSearch().catch((e) => toast(e.message, true));
  drawShift();
  setTimeout(() => $('#posSearch').focus(), 50);
}
function openShiftDialog(reload) {
  dialog('فتح وردية', `<p class="muted" style="margin-top:0">عدّ النقدية اللي في الدرج قبل أول بيع، وسجّلها كرصيد بداية.</p>
    <label class="field">رصيد بداية الوردية (ج.م) *<input name="opening_float" type="number" min="0" step="0.01" inputmode="decimal" value="0" required></label>`,
  async (f) => { await api('/shifts/open', 'POST', { opening_float: Number(f.opening_float || 0) }); toast('تم فتح الوردية. بالتوفيق'); await reload(); }, 'فتح الوردية');
}
function closeShiftDialog(cur, reload) {
  const t = cur.totals;
  const d = $('#dlg');
  d.innerHTML = `<form method="dialog"><div class="dlg-head"><h2>${icon('lock')} إغلاق الوردية</h2><button type="button" class="x" id="cancelX">${icon('x')}</button></div>
    <div class="dlg-body">
      <div class="close-sum">
        <div><span>رصيد البداية</span><b>${money(cur.open.opening_float)} ج.م</b></div>
        <div><span>مبيعات كاش</span><b>${money(t.cashSales)} ج.م</b></div>
        <div><span>تحصيل من العملاء</span><b>${money(t.collections)} ج.م</b></div>
        <div><span>مرتجعات كاش</span><b>− ${money(t.cashRefunds)} ج.م</b></div>
        <div class="exp"><span>المتوقع في الدرج</span><b>${money(t.expected)} ج.م</b></div>
      </div>
      <label class="field">النقدية المعدودة فعليًا (ج.م) *<input id="counted" type="number" min="0" step="0.01" inputmode="decimal" value="${t.expected}" required></label>
      <div class="pay-result" id="diffBox"></div>
      <label class="field">ملاحظات (اختياري)<input id="closeNote" placeholder="مثال: فرق ١٠ ج.م فكة"></label>
    </div>
    <div class="dlg-foot"><button class="btn primary" id="doClose">${icon('check')} إغلاق الوردية</button><button type="button" class="btn" id="cancel">إلغاء</button></div></form>`;
  const diff = () => {
    const c = Number($('#counted').value || 0), d2 = Math.round((c - t.expected) * 100) / 100;
    const box = $('#diffBox');
    box.className = 'pay-result ' + (d2 === 0 ? 'ok' : d2 < 0 ? 'due' : 'change');
    box.innerHTML = d2 === 0 ? `<span>${icon('check')} مطابق للمتوقع</span><b>0.00 ج.م</b>`
      : d2 < 0 ? `<span>${icon('warn')} نقص في الدرج</span><b>${money(-d2)} ج.م</b>`
      : `<span>${icon('info')} زيادة في الدرج</span><b>${money(d2)} ج.م</b>`;
    hydrateIcons(box);
    return d2;
  };
  $('#counted').oninput = diff;
  $('#cancel').onclick = $('#cancelX').onclick = () => d.close();
  $('#doClose').onclick = async () => {
    try {
      const r = await api(`/shifts/${cur.open.id}/close`, 'POST', { counted_cash: Number($('#counted').value || 0), note: $('#closeNote').value });
      d.close();
      toast(`اتقفلت الوردية. المتوقع ${money(r.expected_cash)} والمعدود ${money(r.counted_cash)} ج.م`);
      await reload();
    } catch (e) { toast(e.message, true); }
  };
  diff();
  d.showModal();
}
function receipt(s) {
  const d = $('#dlg');
  const paid = s.paid === undefined || s.paid === null ? s.total : s.paid;
  const change = Math.round((paid - s.total) * 100) / 100;
  d.innerHTML = `<div class="dlg-head"><h2>تم البيع بنجاح</h2><button class="x" id="closeDlg">${icon('x')}</button></div>
    <div class="dlg-body receipt"><div class="success-ring">${icon('check')}</div><div style="text-align:center" class="muted">فاتورة رقم #${s.id}${s.customer ? ' · ' + esc(s.customer) : ''} · ${esc(s.created_at || '')}</div>
    ${s.items.map((i) => `<div class="r-line"><span>${esc(i.name)} × ${i.qty}</span><b>${money(i.price * i.qty)} ج.م</b></div>`).join('')}
    ${s.discount ? `<div class="r-line"><span class="muted">الخصم</span><b style="color:var(--amber)">− ${money(s.discount)} ج.م</b></div>` : ''}
    <div class="r-total"><span>الإجمالي</span><span>${money(s.total)} ج.م</span></div>
    <div class="r-line"><span class="muted">طريقة الدفع</span><b>${PAY_LABELS[s.payment_method] || 'كاش'}</b></div>
    <div class="r-line"><span class="muted">المدفوع</span><b>${money(paid)} ج.م</b></div>
    ${change > 0 ? `<div class="r-line"><span class="muted">الباقي للعميل</span><b>${money(change)} ج.م</b></div>` : ''}
    ${change < 0 ? `<div class="r-line"><span class="muted">متبقي على العميل</span><b style="color:var(--amber)">${money(-change)} ج.م</b></div>` : ''}</div>
    <div class="dlg-foot"><button class="btn primary" id="newSale">${icon('plus')} بيع جديد</button><button class="btn" id="printR">${icon('print')} طباعة</button></div>`;
  $('#closeDlg').onclick = $('#newSale').onclick = () => d.close();
  $('#printR').onclick = () => window.print();
  d.showModal(); setTimeout(() => $('#posSearch') && $('#posSearch').focus(), 50);
}

/* ---------- sales & returns ---------- */
async function sales() {
  const list = await api('/sales');
  $('#sales').innerHTML = list.length ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>التاريخ</th><th>العميل</th><th>الكاشير</th><th>الدفع</th><th>الإجمالي</th><th></th></tr></thead><tbody>
    ${list.map((s) => `<tr><td><b>#${s.id}</b></td><td class="num-cell">${esc(s.created_at)}</td><td>${esc(s.customer || '-')}</td><td>${esc(s.cashier || '-')}</td>
    <td><span class="tag ${s.payment_method === 'cash' ? 'ok' : 'near'}">${PAY_LABELS[s.payment_method] || 'كاش'}</span>${s.due > 0 ? ` <span class="tag low">آجل ${money(s.due)}</span>` : ''}</td>
    <td class="num-cell"><b>${money(s.total)} ج.م</b>${s.refunded ? ` <span class="tag near">مرتجع ${money(s.refunded)}</span>` : ''}</td>
    <td><button class="btn sm" data-inv="${s.id}">عرض الفاتورة</button></td></tr>`).join('')}</tbody></table></div>`
    : `<div class="card">${empty('receipt', 'لا توجد فواتير بعد', 'أول عملية بيع هتظهر هنا', `<br><button class="btn primary" id="goPos">${icon('cart')} بيع جديد</button>`)}</div>`;
  const g = $('#goPos'); if (g) g.onclick = () => show('pos');
  $('#sales').onclick = async (e) => {
    const b = e.target.closest('[data-inv]'); if (!b) return;
    invoiceDialog(await api('/sales/' + b.dataset.inv));
  };
}
function invoiceDialog(s) {
  const d = $('#dlg');
  const fullyReturned = s.items.every((i) => i.returned >= i.qty);
  d.innerHTML = `<div class="dlg-head"><h2>فاتورة #${s.id}</h2><button class="x" id="closeDlg">${icon('x')}</button></div>
    <div class="dlg-body receipt"><div class="muted">${esc(s.created_at)}${s.customer ? ' · ' + esc(s.customer) : ''}${s.cashier ? ' · الكاشير: ' + esc(s.cashier) : ''}</div>
    ${s.items.map((i) => `<div class="r-line"><span>${esc(i.name)} × ${i.qty}${i.returned ? ` <span class="tag near">مرتجع ${i.returned}</span>` : ''}<div class="sub muted">تشغيلة ${esc(i.batch_no)}</div></span><b>${money(i.price * i.qty)} ج.م</b></div>`).join('')}
    ${s.discount ? `<div class="r-line"><span class="muted">الخصم</span><b style="color:var(--amber)">− ${money(s.discount)} ج.م</b></div>` : ''}
    <div class="r-total"><span>الإجمالي</span><span>${money(s.total)} ج.م</span></div>
    <div class="r-line"><span class="muted">طريقة الدفع</span><b>${PAY_LABELS[s.payment_method] || 'كاش'}</b></div>
    <div class="r-line"><span class="muted">المدفوع</span><b>${money(s.paid === undefined || s.paid === null ? s.total : s.paid)} ج.م</b></div>
    ${s.change_due > 0 ? `<div class="r-line"><span class="muted">الباقي للعميل</span><b>${money(s.change_due)} ج.م</b></div>` : ''}
    ${s.due > 0 ? `<div class="r-line"><span class="muted">متبقي على العميل (آجل)</span><b style="color:var(--amber)">${money(s.due)} ج.م</b></div>` : ''}
    ${s.refunded ? `<div class="r-line"><span class="muted">إجمالي المرتجع</span><b style="color:var(--amber)">− ${money(s.refunded)} ج.م</b></div>
    <div class="r-total"><span>الصافي</span><span>${money(s.total - s.refunded)} ج.م</span></div>` : ''}</div>
    <div class="dlg-foot"><button class="btn" id="printR">${icon('print')} طباعة</button>
    ${fullyReturned ? '' : `<button class="btn danger" id="retBtn">${icon('rotate')} مرتجع</button>`}</div>`;
  $('#closeDlg').onclick = () => d.close(); $('#printR').onclick = () => window.print();
  const rb = $('#retBtn'); if (rb) rb.onclick = () => returnForm(s);
  d.showModal();
}
function returnForm(s) {
  const lines = s.items.filter((i) => i.qty - i.returned > 0);
  dialog(`مرتجع من فاتورة #${s.id}`, `
    ${lines.map((i) => `<div class="ret-line">
      <label class="ret-check"><input type="checkbox" data-ret-check="${i.id}"><span>${esc(i.name)} <small class="muted">(متاح للمرتجع ${i.qty - i.returned})</small></span></label>
      <input type="number" min="1" max="${i.qty - i.returned}" value="1" data-ret-qty="${i.id}" disabled></div>`).join('')}
    <label class="field">سبب المرتجع (اختياري)<input name="reason" placeholder="مثال: العميل غيّر رأيه"></label>`,
  async (f) => {
    const items = lines.filter((i) => document.querySelector(`[data-ret-check="${i.id}"]`).checked)
      .map((i) => ({ sale_item_id: i.id, qty: Number(document.querySelector(`[data-ret-qty="${i.id}"]`).value) }));
    if (!items.length) throw new Error('اختر صنفًا واحدًا على الأقل');
    const r = await api(`/sales/${s.id}/returns`, 'POST', { items, reason: f.reason });
    toast(`تم تسجيل مرتجع بقيمة ${money(r.total)} ج.م وعادت الكمية للمخزون`);
    refreshBadge(); sales();
  }, 'تسجيل المرتجع');
  const d = $('#dlg');
  d.querySelectorAll('[data-ret-check]').forEach((c) => c.addEventListener('change', () => {
    const qty = d.querySelector(`[data-ret-qty="${c.dataset.retCheck}"]`); qty.disabled = !c.checked; if (c.checked) qty.focus();
  }));
}

/* ---------- inventory ---------- */
let invFilter = 'all';
async function inventory() {
  const el = $('#inventory');
  el.innerHTML = `<div class="toolbar"><div class="search">${icon('search')}<input id="invSearch" placeholder="ابحث في المخزون" autocomplete="off"></div>
    <div class="chips" id="chips"></div>
    ${isAdmin() ? `<button class="btn" id="importInv">${icon('down')} استيراد Excel/CSV</button>` : ''}
    <button class="btn" id="exportInv">${icon('down')} تصدير Excel</button>
    ${isAdmin() ? `<button class="btn primary" id="newMed">${icon('plus')} دواء جديد</button>` : ''}</div>
    <div class="table-wrap"><table><thead><tr><th>الصنف</th><th>التصنيف</th><th>السعر</th><th>المخزون</th><th>أقرب انتهاء</th><th></th></tr></thead><tbody id="invList"></tbody></table></div>`;
  let meds = [];
  const flags = (m) => ({ low: m.stock <= m.min_stock, expired: m.expired_qty > 0, near: m.next_expiry && daysLeft(m.next_expiry) <= 60 });
  const draw = () => {
    const c = { all: meds.length, low: 0, near: 0, expired: 0 };
    meds.forEach((m) => { const f = flags(m); if (f.low) c.low++; if (f.near) c.near++; if (f.expired) c.expired++; });
    const L = { all: 'الكل', low: 'ناقص', near: 'قارب على الانتهاء', expired: 'به منتهي' };
    $('#chips').innerHTML = Object.keys(L).map((k) => `<button class="chip ${invFilter === k ? 'active' : ''}" data-f="${k}">${L[k]} <em>${c[k]}</em></button>`).join('');
    const rows = meds.filter((m) => invFilter === 'all' || flags(m)[invFilter]);
    $('#invList').innerHTML = rows.map((m) => {
      const f = flags(m), pct = Math.min(100, (m.stock / Math.max(1, m.min_stock * 3)) * 100), dl = m.next_expiry ? daysLeft(m.next_expiry) : null;
      return `<tr><td><b>${esc(m.name)}</b><div class="sub">${esc(m.generic)}${m.barcode ? ' · ' + esc(m.barcode) : ''}</div></td><td>${esc(m.category) || '-'}</td>
      <td class="num-cell">${money(m.price)} ج.م</td>
      <td><span class="tag ${f.low ? 'low' : 'ok'}">${m.stock} وحدة</span>${f.expired ? ` <span class="tag low">منتهي ${m.expired_qty}</span>` : ''}<div class="stock-bar"><span style="width:${pct}%;background:${f.low ? '#dc2626' : '#14b8a6'}"></span></div></td>
      <td>${m.next_expiry ? `${esc(m.next_expiry)}<div class="sub">${dl <= 60 ? `<span class="tag near">بعد ${dl} يوم</span>` : `بعد ${dl} يوم`}</div>` : '-'}</td>
      <td><div class="row-actions"><button class="btn sm" data-recv="${m.id}">${icon('down')} استلام</button><button class="btn sm" data-edit="${m.id}">${icon('edit')}</button><button class="btn sm danger" data-rm="${m.id}">${icon('trash')}</button></div></td></tr>`;
    }).join('') || `<tr><td colspan="6">${empty('box', 'لا توجد أصناف هنا', invFilter === 'all' ? 'أضف أول دواء للمخزون' : 'لا شيء في هذا التصنيف')}</td></tr>`;
    hydrateIcons(el);
  };
  const load = async () => { meds = await api('/medicines?q=' + encodeURIComponent($('#invSearch').value.trim())); draw(); };
  await load();
  let timer; $('#invSearch').oninput = () => { clearTimeout(timer); timer = setTimeout(() => load().catch((e) => toast(e.message, true)), 220); };
  $('#chips').onclick = (e) => { const b = e.target.closest('[data-f]'); if (b) { invFilter = b.dataset.f; draw(); } };
  const nb = $('#newMed'); if (nb) nb.onclick = () => medForm(null, load);
  const ib = $('#importInv'); if (ib) ib.onclick = () => importDialog(load);
  $('#exportInv').onclick = () => download('/export/inventory.csv', 'inventory.csv').then(() => toast('تم تنزيل ملف المخزون')).catch((e) => toast(e.message, true));
  $('#invList').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return; const t = b.dataset; const find = (id) => meds.find((m) => m.id === Number(id));
    if (t.edit) medForm(find(t.edit), load);
    if (t.recv) batchForm(find(t.recv), load);
    if (t.rm) confirmBox(`حذف "${find(t.rm).name}"؟`, 'سيختفي الصنف من القوائم. سجل الفواتير القديمة يفضل كما هو.', async () => { await api('/medicines/' + t.rm, 'DELETE'); await load(); refreshBadge(); toast('تم حذف الصنف'); });
  };
}

function importDialog(reload) {
  const d = $('#dlg');
  let filePayload = null;
  const renderPick = () => {
    d.innerHTML = `<div class="dlg-head"><h2>${icon('down')} استيراد المخزون من Excel / CSV</h2><button type="button" class="x" id="cancelX">${icon('x')}</button></div>
      <div class="dlg-body">
        <p class="muted">ارفع ملف Excel (xlsx) أو CSV بالأدوية والأرصدة الحالية. المطلوب عمود <b>الاسم</b> و<b>سعر البيع</b> فقط — والباركود والكمية وتاريخ الانتهاء والتكلفة والمورد اختيارية. الصف اللي فيه كمية وتاريخ انتهاء يتسجّل كتشغيلة في المخزون.</p>
        <p><button class="btn sm" id="dlTemplate">${icon('down')} تنزيل القالب الجاهز (يفتح في Excel)</button></p>
        <label class="field">ملف المخزون<input type="file" id="impFile" accept=".csv,.xlsx,.txt"></label>
        <div id="impPreview"></div>
      </div>
      <div class="dlg-foot"><button class="btn primary hidden" id="impCommit">${icon('check')} تأكيد الاستيراد</button><button type="button" class="btn" id="cancel">إلغاء</button></div>`;
    hydrateIcons(d);
    $('#cancel').onclick = $('#cancelX').onclick = () => d.close();
    $('#dlTemplate').onclick = () => download('/import/template.csv', 'pharmacare-import-template.csv').catch((e) => toast(e.message, true));
    $('#impFile').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      $('#impPreview').innerHTML = '<div class="skeleton"></div>';
      try {
        const buf = await f.arrayBuffer();
        const bytes = new Uint8Array(buf); let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        filePayload = { filename: f.name, content: btoa(bin) };
        const r = await api('/import/stock', 'POST', { ...filePayload, commit: false });
        renderPreview(r);
      } catch (err) { $('#impPreview').innerHTML = ''; filePayload = null; toast(err.message, true); }
    };
    $('#impCommit').onclick = async (e) => {
      e.target.disabled = true;
      try {
        const r = await api('/import/stock', 'POST', { ...filePayload, commit: true });
        renderDone(r);
        await reload(); refreshBadge();
      } catch (err) { toast(err.message, true); e.target.disabled = false; }
    };
  };
  const statusTag = (st) => st === 'error' ? '<span class="tag low">خطأ</span>' : st === 'create' ? '<span class="tag ok">جديد</span>' : '<span class="tag near">تحديث</span>';
  const previewTable = (r) => `<div class="imp-summary">
      <span class="tag ok">صالح: ${r.summary.ok}</span><span class="tag low">أخطاء: ${r.summary.errors}</span>
      <span class="tag">${r.summary.created} دواء جديد · ${r.summary.updated} تحديث</span></div>
    <div class="imp-table-wrap"><table class="imp-table"><thead><tr><th>الصف</th><th>الدواء</th><th>الحالة</th><th>التفاصيل</th></tr></thead><tbody>
      ${r.results.slice(0, 300).map((x) => `<tr class="${x.status === 'error' ? 'err' : ''}"><td>${x.row}</td><td>${esc(x.name)}</td><td>${statusTag(x.status)}</td><td>${esc(x.message)}</td></tr>`).join('')}
    </tbody></table></div>${r.results.length > 300 ? `<p class="muted small">يُعرض أول 300 صف من ${r.results.length}.</p>` : ''}`;
  const renderPreview = (r) => {
    $('#impPreview').innerHTML = `<h3>معاينة قبل الاستيراد</h3>${previewTable(r)}`;
    const ok = r.summary.ok > 0;
    const btn = $('#impCommit');
    btn.classList.toggle('hidden', !ok);
    if (ok) btn.textContent = `تأكيد استيراد ${r.summary.ok} صف`;
    if (r.summary.errors) toast(`${r.summary.errors} صف فيه أخطاء ولن يُستورد`, true);
  };
  const renderDone = (r) => {
    d.innerHTML = `<div class="dlg-head"><h2>تم الاستيراد</h2><button type="button" class="x" id="cancelX">${icon('x')}</button></div>
      <div class="dlg-body"><div class="success-ring">${icon('check')}</div>
      <p style="text-align:center">تم استيراد <b>${r.summary.ok}</b> صف بنجاح${r.summary.errors ? ` وتخطي <b>${r.summary.errors}</b> صف فيها أخطاء` : ''}.</p>
      ${r.summary.errors ? previewTable(r) : ''}</div>
      <div class="dlg-foot"><button class="btn primary" id="cancel">تم</button></div>`;
    hydrateIcons(d);
    $('#cancel').onclick = $('#cancelX').onclick = () => d.close();
  };
  renderPick();
  d.showModal();
}

function dialog(title, html, onSubmit, okText = 'حفظ') {
  const d = $('#dlg');
  d.innerHTML = `<form method="dialog"><div class="dlg-head"><h2>${title}</h2><button type="button" class="x" id="cancelX" aria-label="إغلاق">${icon('x')}</button></div>
    <div class="dlg-body">${html}</div><div class="dlg-foot"><button class="btn primary" value="ok" id="okBtn">${okText}</button><button type="button" class="btn" id="cancel">إلغاء</button></div></form>`;
  $('#cancel').onclick = $('#cancelX').onclick = () => d.close();
  const form = d.querySelector('form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#okBtn'); btn.disabled = true;
    form.querySelectorAll('.err-msg').forEach((x) => x.remove()); form.querySelectorAll('.invalid').forEach((x) => x.classList.remove('invalid'));
    try { await onSubmit(Object.fromEntries(new FormData(form))); d.close(); }
    catch (err) { toast(err.message, true); const m = err.field && form.querySelector(`[name=${err.field}]`); if (m) m.classList.add('invalid'); btn.disabled = false; }
  };
  d.showModal(); const first = form.querySelector('input'); if (first) first.focus();
}
function confirmBox(title, text, onYes, yesText = 'نعم، احذف', yesIcon = 'trash', yesClass = 'btn danger') {
  const d = $('#dlg');
  // Titles/bodies carry data (medicine names etc.), so they are always escaped, never trusted as HTML.
  d.innerHTML = `<div class="dlg-head"><h2>${esc(title)}</h2></div><div class="dlg-body"><p class="muted">${esc(text)}</p></div>
    <div class="dlg-foot"><button class="${yesClass}" id="yes">${icon(yesIcon)} ${yesText}</button><button class="btn" id="no">إلغاء</button></div>`;
  $('#no').onclick = () => d.close();
  $('#yes').onclick = async () => { try { await onYes(); d.close(); } catch (e) { toast(e.message, true); } };
  d.showModal();
}
function medForm(m, reload) {
  m = m || {};
  dialog(m.id ? 'تعديل دواء' : 'دواء جديد', `
    <label class="field">اسم الدواء *<input name="name" required value="${esc(m.name)}" placeholder="مثال: Paracetamol 500mg"></label>
    <div class="two-col"><label class="field">الاسم العلمي<input name="generic" value="${esc(m.generic)}"></label>
    <label class="field">التصنيف<input name="category" value="${esc(m.category)}" placeholder="مسكن، مضاد حيوي..."></label></div>
    <label class="field">الباركود<input name="barcode" value="${esc(m.barcode)}"></label>
    <div class="two-col"><label class="field">سعر البيع (ج.م) *<input name="price" type="number" step="0.01" min="0" required value="${m.price ?? ''}"></label>
    <label class="field">حد التنبيه للمخزون<input name="min_stock" type="number" min="0" value="${m.min_stock ?? 10}"></label></div>`,
  async (f) => { await api(m.id ? '/medicines/' + m.id : '/medicines', m.id ? 'PUT' : 'POST', f); toast(m.id ? 'تم تحديث الدواء' : 'تمت إضافة الدواء. استلم له دفعة ليظهر في المخزون'); await reload(); });
}
function batchForm(m, reload) {
  const min = cairoToday();
  dialog('استلام دفعة', `<p class="muted" style="margin:6px 0 0">${esc(m.name)} · لاستلام أكثر من صنف بفاتورة واحدة استخدم صفحة المشتريات</p>
    <div class="two-col"><label class="field">الكمية *<input name="qty" type="number" min="1" required></label>
    <label class="field">تاريخ الانتهاء *<input name="expiry" type="date" min="${min}" required></label></div>
    <div class="two-col"><label class="field">رقم التشغيلة<input name="batch_no" placeholder="يُولَّد تلقائيًا"></label>
    <label class="field">تكلفة الوحدة (ج.م)<input name="cost" type="number" step="0.01" min="0"></label></div>
    <label class="field">المورد<input name="supplier" list="supList"></label><datalist id="supList"></datalist>`,
  async (f) => { f.qty = Number(f.qty); await api(`/medicines/${m.id}/batches`, 'POST', f); toast('تم استلام الدفعة وتحديث المخزون'); await reload(); refreshBadge(); }, 'استلام');
  if (isAdmin()) api('/suppliers').then((ss) => { $('#supList').innerHTML = ss.map((s) => `<option value="${esc(s.name)}">`).join(''); }).catch(() => {});
}

/* ---------- alerts ---------- */
const WRITEOFF_REASONS = ['منتهي الصلاحية', 'سحب من الرف قبل الانتهاء', 'تالف أو مكسور', 'مرتجع للمورد', 'سبب آخر'];
function writeoffForm(r, reload) {
  const max = r.qty;
  dialog(`${icon('trash')} سحب / إتلاف دفعة`, `
    <p style="margin:0 0 2px"><b>${esc(r.name)}</b><div class="muted" style="font-size:12.5px;margin-top:2px">تشغيلة ${esc(r.batch_no)} · تنتهي ${esc(r.expiry)}</div></p>
    <div class="two-col">
      <label class="field">الكمية المسحوبة *<input id="woQty" name="qty" type="number" min="1" max="${max}" step="1" value="${max}" required></label>
      <label class="field">السبب *<select name="reason">${WRITEOFF_REASONS.map((x) => `<option>${x}</option>`).join('')}</select></label>
    </div>
    <label class="field">ملاحظة (اختياري)<input name="note" maxlength="120" placeholder="مثال: تلف أثناء التخزين"></label>
    <div class="hint" id="woHint"></div>`,
  async (f) => {
    const res = await api(`/batches/${r.id}/writeoff`, 'POST', { qty: Number(f.qty), reason: f.reason, note: f.note });
    toast(res.remaining
      ? `تم سحب ${res.qty} وحدة (${money(res.cost)} ج.م)، باقي ${res.remaining} في الدفعة`
      : `تم سحب ${res.qty} وحدة (${money(res.cost)} ج.م) والتنبيه اتشال`);
    await reload(); refreshBadge();
  }, 'تأكيد السحب');
  const q = $('#woQty'), hint = $('#woHint');
  if (q && hint) {
    const paint = () => {
      const n = Math.max(0, Math.min(Number(q.value) || 0, max));
      hint.innerHTML = `هيتشال من المخزون <b>${n}</b> وحدة بقيمة <b>${money(n * r.cost)} ج.م</b>، وتكلفة الوحدة <b>${money(r.cost)} ج.م</b>. `
        + (n < max ? `يفضل <b>${max - n}</b> وحدة في الدفعة.` : 'الدفعة كلها هتتقفل والتنبيه هيختفي.');
    };
    q.oninput = paint; paint();
  }
}

async function alerts() {
  const [a, log] = await Promise.all([api('/alerts'), isAdmin() ? api('/writeoffs?limit=10') : Promise.resolve([])]);
  const section = (title, ic, color, tag, rows, row, head, foot) => `<div class="card"><div class="alert-head"><span class="ico ${color}">${icon(ic)}</span>${title}<span class="tag ${tag} count">${rows.length}</span></div>
    ${rows.length ? `<div class="table-wrap" style="box-shadow:none"><table class="alert-table">${head ? `<thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead>` : ''}<tbody>${rows.map(row).join('')}</tbody></table></div>` : empty('check', 'كل شيء تمام', 'لا يوجد ما يحتاج تصرفًا هنا')}
    ${rows.length && foot ? `<div class="alert-sum">${foot}</div>` : ''}</div>`;
  const bHead = ['الصنف', 'كمية الدفعة', 'إجمالي المخزون السليم', 'الصلاحية', ''];
  const bRow = (cls, action = 'سحب / إتلاف') => (r) => `<tr>
    <td data-label="الصنف"><b>${esc(r.name)}</b><div class="sub">تشغيلة ${esc(r.batch_no)}</div></td>
    <td data-label="كمية الدفعة"><span class="tag ${cls}">${r.qty} وحدة</span><div class="sub">في هذه الدفعة</div></td>
    <td data-label="إجمالي المخزون السليم"><b>${r.total_stock}</b> وحدة<div class="sub">كل الدفعات السليمة</div></td>
    <td data-label="الصلاحية"><span class="tag ${cls}">${esc(r.expiry)} (${daysLeft(r.expiry) < 0 ? 'منذ ' + -daysLeft(r.expiry) : 'بعد ' + daysLeft(r.expiry)} يوم)</span></td>
    <td class="act-cell">${isAdmin() ? `<button class="btn sm danger" data-wo="${r.id}">${icon('trash')} ${action}</button>` : ''}</td></tr>`;
  const totals = (rows) => rows.reduce((s, r) => ({ qty: s.qty + r.qty, cost: s.cost + r.qty * (r.cost || 0) }), { qty: 0, cost: 0 });
  const ex = totals(a.expired), ne = totals(a.nearExpiry);
  const logCard = isAdmin() ? `<div class="card"><div class="alert-head"><span class="ico blue">${icon('clock')}</span>سجل السحب والإتلاف<span class="tag info count">${log.length}</span></div>
    ${log.length ? `<div class="table-wrap" style="box-shadow:none"><table class="alert-table log-table"><thead><tr><th>التاريخ</th><th>الصنف</th><th>الكمية</th><th>القيمة</th><th>السبب</th><th>بواسطة</th><th></th></tr></thead><tbody>
      ${log.map((w) => `<tr class="${w.reversed_at ? 'is-reversed' : ''}">
        <td data-label="التاريخ"><span dir="ltr">${esc((w.created_at || '').slice(0, 16))}</span></td>
        <td data-label="الصنف"><b>${esc(w.medicine)}</b><div class="sub">تشغيلة ${esc(w.batch_no || '-')}${w.expiry ? ' · ' + esc(w.expiry) : ''}</div></td>
        <td data-label="الكمية">${w.qty} وحدة</td>
        <td data-label="القيمة">${money(w.cost)} ج.م</td>
        <td data-label="السبب">${esc(w.reason)}${w.note ? `<div class="sub">${esc(w.note)}</div>` : ''}</td>
        <td data-label="بواسطة">${esc(w.username || '-')}</td>
        <td class="act-cell">${w.reversed_at ? '<span class="tag info">تم التراجع</span>' : `<button class="btn sm" data-undo="${w.id}">${icon('rotate')} تراجع</button>`}</td></tr>`).join('')}
    </tbody></table></div>` : empty('box', 'لسه مفيش عمليات سحب', 'أي دفعة تسحبها أو تتلفها هتتسجل هنا بكميتها وقيمتها واللي عملها')}</div>` : '';
  $('#alerts').innerHTML = `<div class="alert-sections">
    ${section('منتهية الصلاحية، اسحبها من الرف', 'warn', 'red', 'low', a.expired, bRow('low'), bHead,
      `إجمالي الدفعات المنتهية: <b>${ex.qty}</b> وحدة · تكلفة <b>${money(ex.cost)} ج.م</b>`)}
    ${section(`تنتهي خلال ${a.nearDays} يومًا`, 'clock', 'amber', 'near', a.nearExpiry, bRow('near', 'سحب'), bHead,
      `إجمالي القارب على الانتهاء: <b>${ne.qty}</b> وحدة · تكلفة <b>${money(ne.cost)} ج.م</b>`)}
    ${section('مخزون منخفض', 'box', 'blue', 'info', a.lowStock, (r) => `<tr><td><b>${esc(r.name)}</b></td><td>المتاح <b>${r.stock}</b> من حد ${r.min_stock}</td><td>${isAdmin() ? `<button class="btn sm" data-recv="${r.id}">${icon('down')} استلام دفعة</button>` : ''}</td></tr>`)}
    ${logCard}</div>`;
  const root = $('#alerts');
  root.onclick = async (e) => {
    const recv = e.target.closest('[data-recv]');
    if (recv) {
      const meds = await api('/medicines');
      batchForm(meds.find((m) => m.id === Number(recv.dataset.recv)), alerts);
      return;
    }
    const wo = e.target.closest('[data-wo]');
    if (wo) {
      const r = a.expired.concat(a.nearExpiry).find((x) => x.id === Number(wo.dataset.wo));
      if (r) writeoffForm(r, alerts);
      return;
    }
    const un = e.target.closest('[data-undo]');
    if (un) {
      confirmBox('تراجع عن عملية السحب؟', 'الكمية هترجع للدفعة تاني، ولو الدفعة منتهية التنبيه هيرجع.', async () => {
        await api(`/writeoffs/${un.dataset.undo}/undo`, 'POST', {});
        toast('تم التراجع ورجعت الكمية للدفعة');
        await alerts(); refreshBadge();
      }, 'نعم، تراجع', 'rotate', 'btn primary');
    }
  };
}

hydrateIcons();
// A demo build opens straight into the dashboard as the demo admin. Everything behind it is
// the same session, roles and permissions as a normal sign-in; the login form is only shown
// when the demo session is refused (or on a real install).
fetch('/api/meta').then((r) => r.json()).then(async (m) => {
  if (!m.demo) { if (!token) $('#login').classList.remove('hidden'); return; }
  $('#demoHint').classList.remove('hidden');
  $('#demoBanner').classList.remove('hidden');
  if (token) return;
  try {
    const s = await api('/demo-session', 'POST', {});
    token = s.token; me = { username: s.username, role: s.role };
    sessionStorage.setItem('token', token); sessionStorage.setItem('username', me.username); sessionStorage.setItem('role', me.role);
    start();
  } catch { $('#login').classList.remove('hidden'); }
}).catch(() => { if (!token) $('#login').classList.remove('hidden'); });
if (token) start();
