// Orders, visits and shop controls for aboqoura.com, behind /admin. Everything lives in one Durable Object (SQLite, free plan).
// Public:  POST /api/order   a copy of each order, sent as the customer's WhatsApp opens (WhatsApp itself is unchanged)
//          GET  /api/order-status?key=…   what the customer's own order page shows
//          POST /api/v       one visit or one step (dish opened, tray, checkout, call…); no cookies, no IP stored
//          POST /api/telegram  a tap on «أكّد الطلب» under an alert; only Telegram has the secret it needs
//          GET  /store.js    open/closed, busy, sold-out dishes and the owner's menu edits: read by the site before the menu is drawn
//          GET  /u/….jpg     dish photos the owner uploaded
// Staff:   /api/admin/…      needs the cookie from POST /api/admin/login
// Secrets (Cloudflare, never in git): OWNER_PASSWORD (management: everything, with customers and accounts), STAFF_PASSWORD (follow orders; add them and mark dishes sold out only when the owner allows each; optional),
//          TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID (alerts, optional).
import { DurableObject } from 'cloudflare:workers';
import { BASE, mergeMenu, fullWhen } from './menu-data.js';
import { edit, manualOrder, BY_HAND } from './menu-edit.js';

const MIN = 60000, DAY = 86400000, LATE_MIN = 5, MAX_PHOTO = 600000, KEEP_EDITS = 30;
export const STATUS = { new: 'جديد', confirmed: 'اتأكد', kitchen: 'بيتحضّر', out: 'خرج للتوصيل', done: 'اتسلم', cancelled: 'اتلغى' };
const ORDER_LINK = 'افتح الطلب في اللوحة'; // these words in an alert open the order: a bare address breaks the line of an Arabic message
const PANEL_URL = 'https://aboqoura.com/admin', HOOK_URL = 'https://aboqoura.com/api/telegram';
const OPEN = "('new','confirmed','kitchen','out')";
// When a booked order is for: day, date and time. Orders typed in by staff only have what they wrote.
const whenOf = (o) => (o.when_ts ? fullWhen(o.when_ts) : o.time);
const STEP = { visit: 1, item: 2, cart: 4, checkout: 8, order: 16, call: 32, whatsapp: 64 };
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, n);
const num = (v, max = 1e6) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && n <= max ? n : 0; };
const egp = (n) => Math.round(n).toLocaleString('en-US') + ' ج.م';
// The restaurant's day runs 5 AM to 5 AM in Cairo, so an order at 1 AM belongs to the evening before.
const cairoDay = (ts) => new Date(ts - 5 * 3600000).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const cairoHour = (ts) => Number(new Date(ts).toLocaleString('en-US', { timeZone: 'Africa/Cairo', hour: 'numeric', hourCycle: 'h23' }));
// A cell starting with = + - @ would run as a formula in Excel.
const cell = (v) => { const s = String(v ?? ''); return `"${(/^[=+\-@\t]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
// Customers: which group they are in. One order; two or more; nothing for 30 days; or no order that went through.
const QUIET_DAYS = 30;
export const KIND = { new: 'أول مرة', back: 'بيرجع', quiet: 'غايب', none: 'ماكملش طلب' };
export const kindOf = (c, now = Date.now()) => (!c.orders ? 'none' : now - c.last > QUIET_DAYS * DAY ? 'quiet' : c.orders > 1 ? 'back' : 'new');
const easy = (s) => String(s ?? '').toLowerCase().replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
export const SPEND = ['خامات ولحوم', 'مرتبات', 'إيجار', 'كهربا وغاز ومية', 'توصيل', 'تغليف', 'دعاية', 'صيانة', 'مصاريف تانية'];
const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * DAY).toISOString().slice(0, 10);
const isDay = (d) => /^\d{4}-\d\d-\d\d$/.test(d || '') && !Number.isNaN(Date.parse(d + 'T12:00:00Z')) && addDays(d, 0) === d;
const daysBack = (n, now = Date.now()) => cairoDay(now - (n - 1) * DAY);

// ---------- requests ----------
const store = (env) => env.PANEL.get(env.PANEL.idFromName('main'));
const ip = (req) => req.headers.get('cf-connecting-ip') || 'local';
const allowed = async (limiter, key) => !limiter || (await limiter.limit({ key })).success;
const sameSite = (req, url) => { const o = req.headers.get('origin'); return !o || o === url.origin || /^https:\/\/(www\.)?aboqoura\.com$/.test(o); };
async function body(req, max = 20000) {
  const t = await req.text();
  if (t.length > max) return null;
  try { const b = JSON.parse(t); return b && typeof b === 'object' ? b : null; } catch { return null; }
}

export async function panel(req, env, url, ctx) {
  const p = url.pathname;
  if (p === '/store.js') {
    let s = {};
    try { s = await store(env).shop(true); } catch (e) { console.error('store.js', e); } // the menu must open even if this fails
    return new Response(`window.STORE=${JSON.stringify(s).replace(/</g, '\\u003c')};`, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' } });
  }
  if (p.startsWith('/u/')) return photo(req, env, url, ctx);
  if (!p.startsWith('/api/')) return null;
  if (req.method === 'POST' && !sameSite(req, url)) return json({ ok: false, error: 'origin' }, 403);

  if (p === '/api/store') return json(await store(env).shop());
  if (p === '/api/order' && req.method === 'POST') {
    if (!(await allowed(env.ORDER_LIMIT, ip(req)))) return json({ ok: false, error: 'too many' }, 429);
    const o = cleanOrder(await body(req));
    if (!o) return json({ ok: false, error: 'bad order' }, 400);
    o.vid = await visitor(req, env);
    o.test = (await session(req, env)) ? 1 : 0; // an order placed from a signed-in staff phone is a test: kept, never counted
    const r = await store(env).addOrder(o);
    if (r.isNew) ctx.waitUntil(store(env).alertNew(r.n));
    return json({ ok: true });
  }
  if (p === '/api/telegram' && req.method === 'POST') {
    const secret = req.headers.get('x-telegram-bot-api-secret-token');
    if (!secret) return json({ ok: false }, 401);
    const ok = await store(env).tapped(await body(req, 100000), secret);
    return json({ ok }, ok ? 200 : 401);
  }
  if (p === '/api/order-status') {
    const key = url.searchParams.get('key') || '';
    const s = /^[\w-]{16,64}$/.test(key) ? await store(env).statusOf(key) : null;
    return s ? json(s) : json({ ok: false }, 404);
  }
  if (p === '/api/v' && req.method === 'POST') {
    const ua = req.headers.get('user-agent') || '';
    if (!ua || /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|whatsapp\/|curl|python/i.test(ua)) return json({ ok: true });
    if (await session(req, env)) return json({ ok: true }); // staff looking at their own site aren't visitors
    if (!(await allowed(env.VISIT_LIMIT, ip(req)))) return json({ ok: true });
    const b = await body(req, 2000);
    if (!b || !(b.t in STEP) || b.t === 'order') return json({ ok: false }, 400);
    await store(env).hit({ vid: await visitor(req, env), step: STEP[b.t], src: source(b), page: str(b.p, 60) || '/', dev: /ipad|tablet/i.test(ua) ? 'tablet' : /mobi|android|iphone/i.test(ua) ? 'mobile' : 'desktop', city: str(req.cf?.city, 60), country: str(req.cf?.country, 2) });
    return json({ ok: true });
  }
  if (p.startsWith('/api/admin/')) return admin(req, env, url, ctx);
  return json({ ok: false, error: 'not found' }, 404);
}

// A photo's address is new for every upload, so it can be kept forever: by phones, and by Cloudflare near them.
async function photo(req, env, url, ctx) {
  const id = url.pathname.match(/^\/u\/([0-9a-f]{16})\.jpg$/)?.[1], none = () => new Response('Not found', { status: 404 });
  if (!id || !['GET', 'HEAD'].includes(req.method)) return none();
  const key = new Request(url.origin + url.pathname), hit = await caches.default.match(key);
  if (hit) return hit;
  const data = await store(env).photo(id);
  if (!data) return none();
  const r = new Response(data, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
  ctx.waitUntil(caches.default.put(key, r.clone()));
  return r;
}

// The menu as customers see it now, for the search pages (worker.js). null while the owner hasn't changed anything.
let seen = { mv: 0 };
export async function liveMenu(env) {
  const got = await store(env).menuSince(seen.mv);
  if (!got.mv) return null;
  if (got.menu) {
    const m = mergeMenu(BASE, got.menu), shown = (i) => !i.hidden;
    seen = { mv: got.mv, made: {}, data: { ITEMS0: m.items.filter(shown), SAWANI0: m.sawani.filter(shown), CATS: BASE.cats, AREAS0: m.areas, hours: got.menu.settings?.hours } };
  }
  return seen;
}

// Where a visitor came from: a tagged link first, then the app they're in, then the site that sent them.
export function source(b) {
  const u = str(b.u, 40).toLowerCase(), h = str(b.r, 100).toLowerCase(), a = str(b.a, 20).toLowerCase(), all = `${u} ${a} ${h}`;
  for (const [k, re] of [['instagram', /instagram|^ig\b/], ['tiktok', /tiktok|musical/], ['facebook', /facebook|fb\.|^fb\b|messenger/], ['whatsapp', /whatsapp|wa\.me/],
    ['ai', /chatgpt|openai|perplexity|gemini|claude|copilot/], ['google', /google|gsa/], ['search', /bing|yahoo|duckduckgo|yandex/], ['qr', /^qr|menu-qr/]]) if (re.test(all)) return k;
  if (u) return u.replace(/[^\w-]/g, '').slice(0, 24) || 'other';
  return h && !/aboqoura\.com|localhost|127\.0\.0\.1/.test(h) ? 'other' : 'direct';
}

// The visitor's number for one day only: a hash with a random word that is thrown away the next day, so it can't be traced back.
async function visitor(req, env) {
  const salt = await store(env).salt();
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${ip(req)}|${req.headers.get('user-agent')}`));
  return [...new Uint8Array(h)].slice(0, 9).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function cleanOrder(b) {
  if (!b || !/^AQ-\d{4}$/.test(b.id) || !/^[\w-]{16,64}$/.test(b.key || '')) return null;
  const phone = str(b.phone, 20), name = str(b.name, 80);
  if (!/^01[0125]\d{8}$/.test(phone) || !name) return null;
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 80).map((i) => ({ id: str(i?.id, 30), n: str(i?.n, 200), q: num(i?.q, 999), p: num(i?.p, 100000), note: str(i?.note, 200) })).filter((i) => i.n && i.q);
  if (!items.length) return null;
  const pickup = b.mode === 'pickup', sub = num(b.sub), fee = num(b.fee), total = num(b.total), geo = (v, m) => (Math.abs(Number(v)) <= m && v !== null && v !== '' ? Number(v) : null);
  if (!total || (!pickup && !str(b.address, 300))) return null;
  return {
    code: b.id, key: b.key, name, phone, mode: pickup ? 'pickup' : 'delivery', area: pickup ? '' : str(b.area, 60), address: pickup ? '' : str(b.address, 300), landmark: str(b.landmark, 200),
    lat: geo(b.lat, 90), lng: geo(b.lng, 180), items, sub, fee, total, cash_with: num(b.cashWith), time: str(b.time, 80), when_ts: num(b.when, 4e12) || null, fee_open: !pickup && b.feeOpen === true ? 1 : 0, // 1: the area isn't on the list, so staff set the delivery price
    kitchen: str(b.kitchen, 300), rider: str(b.rider, 300), lang: b.lang === 'en' ? 'en' : 'ar',
    // The browser did the sum; if it doesn't add up, staff are told to check it.
    odd: Math.abs(items.reduce((s, i) => s + i.p * i.q, 0) - sub) > 1 || Math.abs(sub + fee - total) > 1 ? 1 : 0,
  };
}

// ---------- staff sign-in: a signed cookie; changing the password signs everyone out ----------
const COOKIE = '__Host-aq';
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function sign(text, password) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode('aq-panel:' + password), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(text)));
}
const same = (a, b) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1)); return d === 0; };
const passwordOf = (env, role) => (role === 'owner' ? env.OWNER_PASSWORD : role === 'staff' ? env.STAFF_PASSWORD : '');
export async function session(req, env) {
  const c = (req.headers.get('cookie') || '').match(/(?:^|;\s*)__Host-aq=(owner|staff)\.(\d+)\.([0-9a-f]{64})/);
  if (!c || Number(c[2]) < Date.now()) return null;
  const pw = passwordOf(env, c[1]);
  return pw && same(await sign(`${c[1]}.${c[2]}`, pw), c[3]) ? c[1] : null;
}

async function admin(req, env, url, ctx) {
  const p = url.pathname.slice('/api/admin/'.length), post = req.method === 'POST';
  if (p === 'login' && post) {
    if (!env.OWNER_PASSWORD) return json({ ok: false, error: 'setup' }, 503);
    if (!(await allowed(env.LOGIN_LIMIT, ip(req)))) return json({ ok: false, error: 'wait' }, 429);
    const b = await body(req, 1000), given = str(b?.password, 200), as = b?.role; // as: which door they chose; the other password doesn't open it
    // Compared as signatures, so the time it takes says nothing about how much was right.
    const mine = await sign('login', given), owner = as !== 'staff' && same(mine, await sign('login', env.OWNER_PASSWORD));
    const staff = as !== 'owner' && !!env.STAFF_PASSWORD && same(mine, await sign('login', env.STAFF_PASSWORD));
    if (!given || (!owner && !staff)) return json({ ok: false, error: 'wrong' }, 401);
    const role = owner ? 'owner' : 'staff', t = `${role}.${Date.now() + 30 * DAY}`;
    return json({ ok: true, role }, 200, { 'set-cookie': `${COOKIE}=${t}.${await sign(t, passwordOf(env, role))}; Path=/; Max-Age=${30 * 86400}; HttpOnly; Secure; SameSite=Strict` });
  }
  if (p === 'logout' && post) return json({ ok: true }, 200, { 'set-cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict` });
  const role = await session(req, env);
  if (!role) return json({ ok: false, error: 'login', setup: !env.OWNER_PASSWORD }, 401);
  const s = store(env), days = Math.min(400, Math.max(1, num(url.searchParams.get('days')) || 1));
  if (p === 'orders') return json({ ok: true, role, telegram: !!(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID), ...(await s.board(str(url.searchParams.get('q'), 40), role)) });
  if (p === 'order-fee') {
    if (!post) return json({ ok: true, areas: await s.feeAreas() });
    const b = (await body(req)) || {}, r = await s.setFee(b, role);
    if (r.ok) ctx.waitUntil(s.sync(num(b.n, 1e9)));
    return json(r);
  }
  if (p === 'order' && post) {
    const b = await body(req), n = num(b?.n, 1e9), { first, ...r } = await s.move(n, str(b?.status, 12), str(b?.reason, 120), role);
    if (first) ctx.waitUntil(s.alertConfirmed(n, role));
    if (r.ok) ctx.waitUntil(s.sync(n));
    return json(r);
  }
  if ((p === 'catalog' || p === 'manual') && role !== 'owner' && !(await s.staffCanAdd())) return json({ ok: false, error: 'الإدارة قافلة تسجيل الطلبات للموظفين.' }, 403);
  if (p === 'catalog') return json(await s.catalog());
  if (p === 'manual' && post) {
    const r = await s.addManual((await body(req)) || {}, role);
    if (r.isNew) ctx.waitUntil(s.alertNew(r.n));
    return json(r.ok ? { ok: true, code: r.code } : r);
  }
  // Sold-out dishes on their own, so staff who may mark them still can't reach anything else about the shop.
  if (p === 'soldout') {
    if (role !== 'owner' && !(await s.staffCanSell())) return json({ ok: false, error: 'الإدارة قافلة الأصناف للموظفين.' }, 403);
    return json(await s.soldOut(post ? (await body(req)) || {} : null));
  }
  if (role !== 'owner') return json({ ok: false, error: 'owner only' }, 403); // staff: orders only
  if (p === 'store') return json(await s.ownerShop(post ? (await body(req)) || {} : null));
  if (p === 'stats') return json(await s.stats(days));
  if (p === 'books' && post) return json(await s.books((await body(req)) || {}));
  if (p === 'expense' && post) return json(await s.expense((await body(req)) || {}));
  if (p === 'books-export') return new Response('\ufeff' + (await s.booksCsv({ from: url.searchParams.get('from'), to: url.searchParams.get('to') })), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="aboqoura-accounts-${cairoDay(Date.now())}.csv"`, 'cache-control': 'no-store' } });
  if (p === 'customers' && post) return json(await s.customers((await body(req)) || {}));
  if (p === 'customer' && post) return json(await s.customer((await body(req)) || {}));
  if (p === 'customers-export') return new Response('\ufeff' + (await s.customersCsv({ group: url.searchParams.get('group'), area: url.searchParams.get('area') })), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="aboqoura-customers-${cairoDay(Date.now())}.csv"`, 'cache-control': 'no-store' } });
  if (p === 'menu') { if (!post) return json(await s.menuForOwner()); const b = await body(req); return json(b ? await s.editMenu(b) : { ok: false, error: 'مش مفهوم.' }); }
  if (p === 'photo' && post) {
    const size = Number(req.headers.get('content-length')) || 0;
    if (size > MAX_PHOTO) return json({ ok: false, error: 'الصورة كبيرة.' }, 413);
    const data = await req.arrayBuffer(), h = new Uint8Array(data.slice(0, 3));
    if (data.byteLength > MAX_PHOTO) return json({ ok: false, error: 'الصورة كبيرة.' }, 413);
    if (h[0] !== 0xff || h[1] !== 0xd8 || h[2] !== 0xff) return json({ ok: false, error: 'الملف ده مش صورة.' }, 400);
    return json(await s.addPhoto(data));
  }
  if (p === 'test-alert' && post) return json(await s.testAlert());
  if (p === 'export') return new Response('\ufeff' + (await s.csv(days)), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="aboqoura-orders-${cairoDay(Date.now())}.csv"`, 'cache-control': 'no-store' } });
  return json({ ok: false, error: 'not found' }, 404);
}

// ---------- storage ----------
export class Panel extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS orders (n INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, code TEXT NOT NULL, at INTEGER NOT NULL, day TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'new', log TEXT NOT NULL DEFAULT '[]', reason TEXT, name TEXT, phone TEXT, mode TEXT, area TEXT, address TEXT, landmark TEXT, lat REAL, lng REAL,
        items TEXT, sub INTEGER, fee INTEGER, total INTEGER, cash_with INTEGER, time TEXT, when_ts INTEGER, kitchen TEXT, rider TEXT, lang TEXT, src TEXT, odd INTEGER, test INTEGER DEFAULT 0, late INTEGER DEFAULT 0);
      CREATE INDEX IF NOT EXISTS orders_day ON orders(day);
      CREATE INDEX IF NOT EXISTS orders_phone ON orders(phone);
      CREATE INDEX IF NOT EXISTS orders_status ON orders(status);
      CREATE TABLE IF NOT EXISTS visits (day TEXT, vid TEXT, at INTEGER, src TEXT, page TEXT, dev TEXT, city TEXT, country TEXT, steps INTEGER, hits INTEGER, PRIMARY KEY (day, vid));
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS edits (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, what TEXT, before TEXT);
      CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE, day TEXT NOT NULL, kind TEXT, amount INTEGER NOT NULL, note TEXT, at INTEGER);
      CREATE INDEX IF NOT EXISTS expenses_day ON expenses(day);
      CREATE TABLE IF NOT EXISTS people (phone TEXT PRIMARY KEY, at INTEGER, name TEXT, area TEXT, note TEXT, follow TEXT, contacted INTEGER, mute INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, at INTEGER, data BLOB);
    `);
    if (!this.one("SELECT 1 AS x FROM sqlite_master WHERE name='orders' AND sql LIKE '%fee_open%'")) this.sql.exec('ALTER TABLE orders ADD COLUMN fee_open INTEGER DEFAULT 0');
    if (!this.one("SELECT 1 AS x FROM sqlite_master WHERE name='orders' AND sql LIKE '%tg TEXT%'")) this.sql.exec('ALTER TABLE orders ADD COLUMN tg TEXT'); // its Telegram messages
  }
  all(q, ...a) { return this.sql.exec(q, ...a).toArray(); }
  one(q, ...a) { return this.all(q, ...a)[0]; }
  get(k, d = null) { const r = this.one('SELECT v FROM kv WHERE k=?', k); return r ? JSON.parse(r.v) : d; }
  set(k, v) { this.sql.exec('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, JSON.stringify(v)); }

  salt() {
    const day = cairoDay(Date.now()), s = this.get('salt');
    if (s?.day === day) return s.w;
    const w = crypto.randomUUID();
    this.set('salt', { day, w });
    return w;
  }

  // ---------- visits: one row per visitor per day; `steps` remembers how far they got ----------
  hit(h) {
    this.sql.exec(`INSERT INTO visits(day,vid,at,src,page,dev,city,country,steps,hits) VALUES(?,?,?,?,?,?,?,?,?,1)
      ON CONFLICT(day,vid) DO UPDATE SET steps=steps|excluded.steps, hits=hits+(excluded.steps=1)`,
      cairoDay(Date.now()), h.vid, Date.now(), h.src, h.page, h.dev, h.city, h.country, h.step | 1);
  }

  // ---------- orders ----------
  async addOrder(o) {
    const had = this.one('SELECT n FROM orders WHERE key=?', o.key);
    if (had) return { n: had.n, isNew: false };
    const now = Date.now(), day = cairoDay(now), v = this.one('SELECT src FROM visits WHERE day=? AND vid=?', day, o.vid);
    if (v && !o.test) this.sql.exec('UPDATE visits SET steps=steps|? WHERE day=? AND vid=?', STEP.order, day, o.vid);
    const n = this.one(`INSERT INTO orders(key,code,at,day,name,phone,mode,area,address,landmark,lat,lng,items,sub,fee,total,cash_with,time,when_ts,kitchen,rider,lang,src,odd,test,fee_open)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING n`,
      o.key, o.code, now, day, o.name, o.phone, o.mode, o.area, o.address, o.landmark, o.lat, o.lng, JSON.stringify(o.items), o.sub, o.fee, o.total, o.cash_with, o.time, o.when_ts, o.kitchen, o.rider, o.lang, v?.src || 'direct', o.odd, o.test, o.fee_open || 0).n;
    const at = await this.ctx.storage.getAlarm();
    if (!at) await this.ctx.storage.setAlarm(now + LATE_MIN * MIN);
    return { n, isNew: true };
  }
  // Typed in by staff: they have already spoken to the customer, so it starts confirmed. The key makes a second tap harmless.
  catalog() { return { ok: true, menu: this.get('menu', {}), out: this.shop().out }; }
  async addManual(b, by) {
    if (!/^[\w-]{16,64}$/.test(b.key || '')) return { ok: false, error: 'اقفل الصفحة وافتحها تاني.' };
    const had = this.one('SELECT code FROM orders WHERE key=?', b.key);
    if (had) return { ok: true, code: had.code, isNew: false };
    const r = manualOrder(b, this.get('menu', {}), this.shop().out, BASE, mergeMenu);
    if (r.error) return { ok: false, error: r.error };
    let code;
    do code = 'AQ-' + (1000 + Math.floor(Math.random() * 9000)); while (this.one('SELECT 1 AS x FROM orders WHERE code=? AND at>?', code, Date.now() - 30 * DAY));
    const { n, isNew } = await this.addOrder({ ...r.o, key: b.key, code });
    if (isNew) this.sql.exec("UPDATE orders SET status='confirmed', src=?, log=? WHERE n=?", r.src, JSON.stringify([{ s: 'added', at: Date.now(), by }]), n);
    return { ok: true, code, n, isNew };
  }
  statusOf(key) { const r = this.one('SELECT status, reason, fee, total, fee_open FROM orders WHERE key=?', key); return r ? { ok: true, status: r.status, reason: r.reason || '', fee: r.fee, total: r.total, feeOpen: !!r.fee_open } : null; }
  out(r) {
    const past = this.one("SELECT COUNT(*) AS c FROM orders WHERE phone=? AND n<? AND test=0 AND status!='cancelled'", r.phone, r.n).c;
    const o = { ...r };
    delete o.key; // the customer's own link to this order
    delete o.late;
    delete o.tg;
    return { ...o, items: JSON.parse(r.items), log: JSON.parse(r.log), past };
  }
  // The board: everything still open, plus today's finished orders. With `q`: a search over every order.
  board(q, role) {
    const day = cairoDay(Date.now());
    const like = `%${q.replace(/[\\%_]/g, '\\$&').slice(0, 20)}%`;
    const rows = q
      ? this.all("SELECT * FROM orders WHERE code LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\' ORDER BY n DESC LIMIT 60", like, like, like)
      : this.all(`SELECT * FROM orders WHERE status IN ${OPEN} OR day=? ORDER BY n DESC LIMIT 300`, day);
    const t = this.one("SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS sales FROM orders WHERE day=? AND test=0 AND status!='cancelled'", day);
    return { now: Date.now(), orders: rows.map((r) => this.out(r)), canAdd: role === 'owner' || this.staffCanAdd(), canOut: role === 'owner' || this.staffCanSell(), today: role === 'owner' ? t : { n: t.n },
      ...(role === 'owner' ? { due: this.one("SELECT COUNT(*) AS c FROM people WHERE follow!='' AND follow<=? AND mute=0", day).c } : {}) };
  }
  move(n, status, reason, by, who) {
    if (!(status in STATUS)) return { ok: false, error: 'status' };
    const o = this.one('SELECT status, log, fee_open FROM orders WHERE n=?', n);
    if (!o) return { ok: false, error: 'not found' };
    if (o.fee_open && status !== 'new' && status !== 'cancelled') return { ok: false, error: 'fee', say: 'حدد سعر التوصيل الأول.' };
    let first = false; // confirmed for the first time: worth an alert. Reopening an order isn't.
    if (o.status !== status) {
      const before = JSON.parse(o.log), log = before.concat({ s: status, at: Date.now(), by, ...(who ? { who } : {}) }).slice(-30);
      first = status === 'confirmed' && (o.status === 'new' || o.status === 'cancelled') && !before.some((l) => l.s === 'confirmed' || l.s === 'added');
      this.sql.exec('UPDATE orders SET status=?, log=?, reason=? WHERE n=?', status, JSON.stringify(log), status === 'cancelled' ? reason : null, n);
    }
    return { ok: true, first };
  }

  // Delivery price for an area that isn't on the list. Staff pick the nearest area we have, at its price; only the owner can type a price.
  feeAreas() { return Object.entries(mergeMenu(BASE, this.get('menu', {})).areas).map(([name, a]) => [name, a.fee]).sort((a, b) => a[1] - b[1]); }
  setFee(b, by) {
    const o = this.one('SELECT n, sub, log, status, fee_open FROM orders WHERE n=?', num(b.n, 1e9));
    if (!o || !o.fee_open || o.status === 'cancelled') return { ok: false, error: 'سعر التوصيل متحدد خلاص.' };
    let fee;
    if (b.fee !== undefined && b.fee !== '') {
      if (by !== 'owner') return { ok: false, error: 'كتابة السعر للإدارة بس. اختار أقرب منطقة.' };
      fee = Number(b.fee);
      if (!Number.isInteger(fee) || fee < 0 || fee > 2000) return { ok: false, error: 'اكتب سعر توصيل صحيح.' };
    } else {
      const a = this.feeAreas().find(([name]) => name === b.area), set = { ...BASE.settings, ...this.get('menu', {}).settings };
      if (!a) return { ok: false, error: 'اختار أقرب منطقة.' };
      fee = set.freeDelivery > 0 && o.sub >= set.freeDelivery && a[1] <= set.freeDeliveryMaxFee ? 0 : a[1];
    }
    this.sql.exec('UPDATE orders SET fee=?, total=?, fee_open=0, log=? WHERE n=?', fee, o.sub + fee, JSON.stringify(JSON.parse(o.log).concat({ s: 'fee', at: Date.now(), by }).slice(-30)), o.n);
    return { ok: true, fee, total: o.sub + fee };
  }

  // ---------- open / closed, busy, sold out ----------
  // `mv` goes up with every menu edit, so an open page knows its prices are old. The edits themselves only go out in /store.js.
  shop(withMenu = false) { const mv = this.get('mv', 0); return { open: true, msg: '', busy: 0, out: [], ...this.get('shop', {}), mv, ...(withMenu && mv ? { menu: this.get('menu', {}) } : {}) }; }
  // Kept apart from the shop's settings, because those are public in /api/store.
  staffCanAdd() { return this.get('staffAdd', false); }
  staffCanSell() { return this.get('staffOut', false); }
  soldOut(b) {
    if (b && (typeof b.id !== 'string' || typeof b.out !== 'boolean')) return { ok: false, error: 'مش مفهوم.' };
    if (b) this.setShop({ id: b.id, out: b.out });
    return { ok: true, out: this.shop().out, menu: this.get('menu', {}) };
  }
  ownerShop(b) {
    if (typeof b?.staffAdd === 'boolean') this.set('staffAdd', b.staffAdd);
    if (typeof b?.staffOut === 'boolean') this.set('staffOut', b.staffOut);
    return { ...(b ? this.setShop(b) : this.shop()), staffAdd: this.staffCanAdd(), staffOut: this.staffCanSell() };
  }
  setShop(b) {
    const { mv, ...s } = this.shop();
    if (typeof b.open === 'boolean') s.open = b.open;
    if ('msg' in b) s.msg = str(b.msg, 120);
    if ('busy' in b) s.busy = [0, 15, 30, 45, 60].includes(Number(b.busy)) ? Number(b.busy) : 0;
    if (typeof b.id === 'string' && /^[\w-]{1,30}$/.test(b.id)) s.out = b.out ? [...new Set([...s.out, b.id])].slice(0, 300) : s.out.filter((x) => x !== b.id);
    if (b.clearOut) s.out = [];
    this.set('shop', s);
    return { ok: true, ...s, mv };
  }

  // ---------- the menu: what the owner changed, on top of data.js ----------
  menuSince(mv) { const now = this.get('mv', 0); return now === mv ? { mv } : { mv: now, menu: this.get('menu', {}) }; }
  menuForOwner() { return { ok: true, menu: this.get('menu', {}), last: this.one('SELECT at, what FROM edits ORDER BY id DESC LIMIT 1') || null }; }
  editMenu(b) {
    const menu = this.get('menu', {});
    let next;
    if (b.op === 'undo') {
      const e = this.one('SELECT id, before FROM edits ORDER BY id DESC LIMIT 1');
      if (!e) return { ok: false, error: 'مفيش تعديل يترجع.' };
      next = { menu: JSON.parse(e.before) };
      this.sql.exec('DELETE FROM edits WHERE id=?', e.id);
    } else {
      next = edit(menu, b, BASE, mergeMenu, 'n' + crypto.randomUUID().slice(0, 8));
      if (next.error) return { ok: false, error: next.error };
      const img = b.dish?.img;
      if (/^u\//.test(img || '') && !this.one('SELECT 1 AS x FROM photos WHERE id=?', img.slice(2, -4))) return { ok: false, error: 'الصورة ما اترفعتش، جرّب تاني.' };
      this.sql.exec('INSERT INTO edits(at,what,before) VALUES(?,?,?)', Date.now(), next.what, JSON.stringify(menu));
      this.sql.exec('DELETE FROM edits WHERE id<=(SELECT MAX(id) FROM edits)-?', KEEP_EDITS);
    }
    this.set('menu', next.menu);
    this.set('mv', this.get('mv', 0) + 1);
    return { ...this.menuForOwner(), id: next.id };
  }
  addPhoto(data) {
    if (this.one('SELECT COUNT(*) AS n FROM photos').n >= 2000) return { ok: false, error: 'مساحة الصور خلصت.' };
    const id = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    this.sql.exec('INSERT INTO photos(id,at,data) VALUES(?,?,?)', id, Date.now(), data);
    return { ok: true, img: `u/${id}.jpg` };
  }
  photo(id) { return this.one('SELECT data FROM photos WHERE id=?', id)?.data || null; }

  // ---------- numbers ----------
  stats(days) {
    const from = daysBack(days), prevFrom = daysBack(days * 2), real = 'test=0';
    const sum = (a, b) => this.one(`SELECT COUNT(*) AS orders, COALESCE(SUM(CASE WHEN status!='cancelled' THEN 1 END),0) AS good, COALESCE(SUM(CASE WHEN status!='cancelled' THEN total END),0) AS sales FROM orders WHERE ${real} AND day>=? AND day<?`, a, b);
    const vis = (a, b) => this.one(`SELECT COUNT(*) AS visitors, COALESCE(SUM(steps&2>0),0) AS item, COALESCE(SUM(steps&4>0),0) AS cart, COALESCE(SUM(steps&8>0),0) AS checkout, COALESCE(SUM(steps&16>0),0) AS ordered, COALESCE(SUM(steps&32>0),0) AS called, COALESCE(SUM(steps&64>0),0) AS whatsapp FROM visits WHERE day>=? AND day<?`, a, b);
    const end = '9999', by = (col, t = 'visits', w = '1=1') => this.all(`SELECT ${col} AS k, COUNT(*) AS n FROM ${t} WHERE day>=? AND ${w} GROUP BY 1 ORDER BY 2 DESC LIMIT 12`, from);
    const rows = this.all(`SELECT at, items, total, area, mode, src, phone, status FROM orders WHERE ${real} AND status!='cancelled' AND day>=?`, from);
    const dishes = new Map(), hours = Array(24).fill(0), areas = new Map(), srcs = new Map(), phones = new Map();
    for (const r of rows) {
      for (const i of JSON.parse(r.items)) { const d = dishes.get(i.n) || { k: i.n, n: 0, sales: 0 }; d.n += i.q; d.sales += i.q * i.p; dishes.set(i.n, d); }
      hours[cairoHour(r.at)]++;
      const area = r.mode === 'pickup' ? 'استلام من الفرع' : r.area || '—', a = areas.get(area) || { k: area, n: 0, sales: 0 }; a.n++; a.sales += r.total; areas.set(area, a);
      const s = srcs.get(r.src) || { k: r.src, n: 0, sales: 0 }; s.n++; s.sales += r.total; srcs.set(r.src, s);
      phones.set(r.phone, (phones.get(r.phone) || 0) + 1);
    }
    const before = [...phones.keys()].filter((ph) => phones.get(ph) > 1 || this.one("SELECT 1 AS x FROM orders WHERE phone=? AND day<? AND test=0 AND status!='cancelled' LIMIT 1", ph, from)).length;
    const top = (m, k = 'n') => [...m.values()].sort((x, y) => y[k] - x[k]).slice(0, 10);
    const daily = {};
    for (let i = days - 1; i >= 0; i--) daily[cairoDay(Date.now() - i * DAY)] = { visitors: 0, orders: 0, sales: 0 };
    for (const r of this.all('SELECT day, COUNT(*) AS n FROM visits WHERE day>=? GROUP BY day', from)) if (daily[r.day]) daily[r.day].visitors = r.n;
    for (const r of this.all(`SELECT day, COUNT(*) AS n, SUM(total) AS s FROM orders WHERE ${real} AND status!='cancelled' AND day>=? GROUP BY day`, from)) if (daily[r.day]) { daily[r.day].orders = r.n; daily[r.day].sales = r.s; }
    return { ok: true, days, since: this.one('SELECT MIN(day) AS d FROM (SELECT MIN(day) AS day FROM visits UNION SELECT MIN(day) FROM orders)')?.d || null,
      now: { ...sum(from, end), ...vis(from, end) }, prev: { ...sum(prevFrom, from), ...vis(prevFrom, from) }, daily: Object.entries(daily).map(([day, v]) => ({ day, ...v })),
      sources: by('src'), pages: by('page'), devices: by('dev'), cities: by('city', 'visits', "city!=''"), dishes: top(dishes), areas: top(areas), orderSources: top(srcs), hours, customers: phones.size, returning: before,
      cancelled: this.all(`SELECT COALESCE(NULLIF(reason,''),'من غير سبب') AS k, COUNT(*) AS n FROM orders WHERE ${real} AND status='cancelled' AND day>=? GROUP BY 1 ORDER BY 2 DESC`, from) };
  }
  csv(days) {
    const rows = this.all('SELECT * FROM orders WHERE day>=? ORDER BY n', daysBack(days));
    return ['الكود,التاريخ,الحالة,سبب الإلغاء,الاسم,الموبايل,النوع,المنطقة,العنوان,الأصناف,الحساب,التوصيل,الإجمالي,المصدر,تجربة'].concat(rows.map((r) => [r.code,
      new Date(r.at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' }), STATUS[r.status], r.reason, r.name, r.phone, r.mode === 'pickup' ? 'استلام' : 'توصيل', r.area, r.address,
      JSON.parse(r.items).map((i) => `${i.q}x ${i.n}`).join(' | '), r.sub, r.fee, r.total, r.src, r.test ? 'أيوه' : ''].map(cell).join(','))).join('\r\n');
  }

  // ---------- customers (owner only): one per phone, built from the orders, plus what the owner wrote about them ----------
  everyone(phone) {
    const all = new Map(), one = phone ? ' AND phone=?' : '', arg = phone ? [phone] : [];
    const get = (ph) => all.get(ph) || all.set(ph, { phone: ph, name: '', orders: 0, cancelled: 0, spent: 0, first: 0, last: 0, src: '', places: [], note: '', follow: '', contacted: 0, mute: false }).get(ph);
    for (const r of this.all(`SELECT at, phone, name, mode, area, address, landmark, lat, lng, total, status, src FROM orders WHERE test=0${one} ORDER BY n`, ...arg)) {
      const c = get(r.phone);
      c.name = r.name;
      if (!c.first) { c.first = r.at; c.src = r.src; }
      if (r.status === 'cancelled') { c.cancelled++; if (!c.orders) c.last = r.at; } else { c.orders++; c.spent += r.total; c.last = r.at; }
      if (r.mode === 'pickup') continue;
      // Newest address first; the same one written again moves up instead of repeating.
      const id = easy(r.area + '|' + r.address);
      c.places = [{ id, area: r.area, address: r.address, landmark: r.landmark, lat: r.lat, lng: r.lng }, ...c.places.filter((x) => x.id !== id)];
    }
    for (const p of this.all(`SELECT * FROM people WHERE 1=1${one}`, ...arg)) {
      const c = get(p.phone);
      Object.assign(c, { name: c.name || p.name, note: p.note || '', follow: p.follow || '', contacted: p.contacted || 0, mute: !!p.mute, first: c.first || p.at, src: c.src || 'added' });
      if (!c.places.length && p.area) c.places = [{ area: p.area, address: '' }];
    }
    const today = cairoDay(Date.now());
    return [...all.values()].map((c) => ({ ...c, places: c.places.map(({ id, ...x }) => x), kind: kindOf(c), due: !!c.follow && c.follow <= today && !c.mute }));
  }
  customers(b) {
    const q = easy(str(b.q, 60)), area = str(b.area, 60), group = str(b.group, 10), everyone = this.everyone(), areas = new Map();
    for (const c of everyone) for (const a of new Set(c.places.map((x) => x.area))) if (a) areas.set(a, (areas.get(a) || 0) + 1);
    const some = everyone.filter((c) => (!area || c.places.some((x) => x.area === area)) && (!q || easy([c.phone, c.name, c.note, ...c.places.flatMap((x) => [x.area, x.address, x.landmark])].join(' ')).includes(q)));
    const counts = { all: some.length, due: some.filter((c) => c.due).length };
    for (const k of Object.keys(KIND)) counts[k] = some.filter((c) => c.kind === k).length;
    const list = some.filter((c) => (group === 'due' ? c.due : group in KIND ? c.kind === group : true)), by = { orders: (c) => c.orders, spent: (c) => c.spent }[b.sort] || ((c) => c.last || c.first);
    list.sort((x, y) => (group === 'due' ? x.follow.localeCompare(y.follow) : 0) || by(y) - by(x) || y.last - x.last);
    return { ok: true, today: cairoDay(Date.now()), counts, areas: [...areas].sort((x, y) => y[1] - x[1]), total: list.length, spent: list.reduce((s, c) => s + c.spent, 0), list: list.slice(0, num(b.limit) || 60) };
  }
  customer(b) {
    const phone = easy(b.phone).replace(/\D/g, '').replace(/^20(?=1)/, '0'), no = (error, more) => ({ ok: false, error, ...more }), op = b.op || 'get';
    if (!/^01[0125]\d{8}$/.test(phone)) return no('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 01.');
    const [had] = this.everyone(phone);
    if (op === 'add') {
      if (had) return no('الرقم ده متسجل عندك خلاص.', { exists: true, phone });
      if (!str(b.name, 80)) return no('اكتب اسم العميل.');
      this.sql.exec("INSERT INTO people(phone,at,name,area,note,follow) VALUES(?,?,?,?,?,'')", phone, Date.now(), str(b.name, 80), str(b.area, 60), str(b.note, 500));
    } else if (!had) return no('العميل ده مش موجود.');
    if (op === 'save' || op === 'done') {
      const follow = str(b.follow, 10);
      if (follow && (!/^\d{4}-\d\d-\d\d$/.test(follow) || Number.isNaN(Date.parse(follow)))) return no('راجع تاريخ المتابعة.');
      this.sql.exec("INSERT INTO people(phone,at,name,area,note,follow) VALUES(?,?,'','','','') ON CONFLICT(phone) DO NOTHING", phone, Date.now());
      if (op === 'done') this.sql.exec("UPDATE people SET contacted=?, follow='' WHERE phone=?", Date.now(), phone);
      else this.sql.exec('UPDATE people SET note=?, follow=?, mute=? WHERE phone=?', str(b.note, 500), follow, b.mute === true ? 1 : 0, phone);
    }
    if (op === 'remove') { // only a number typed in by hand; orders are never deleted here
      if (this.one('SELECT 1 AS x FROM orders WHERE phone=? LIMIT 1', phone)) return no('العميل ده ليه طلبات، ما ينفعش يتمسح من هنا.');
      this.sql.exec('DELETE FROM people WHERE phone=?', phone);
      return { ok: true, removed: true };
    }
    const c = this.everyone(phone)[0], rows = this.all('SELECT code, at, status, total, items FROM orders WHERE phone=? AND test=0 ORDER BY n DESC LIMIT 100', phone).map((r) => ({ ...r, items: JSON.parse(r.items) })), dishes = new Map();
    for (const r of rows) if (r.status !== 'cancelled') for (const i of r.items) dishes.set(i.n, (dishes.get(i.n) || 0) + i.q);
    return { ok: true, today: cairoDay(Date.now()), c, dishes: [...dishes].sort((x, y) => y[1] - x[1]).slice(0, 5), history: rows.slice(0, 10).map((r) => ({ ...r, items: r.items.map((i) => `${i.q}× ${i.n}`).join('، ') })) };
  }
  customersCsv(f) {
    const date = (t) => (t ? new Date(t).toLocaleDateString('en-GB', { timeZone: 'Africa/Cairo' }) : '');
    // ="…" keeps the 0 at the start of the number in Excel; it is only ever digits.
    return ['الموبايل,الاسم,المجموعة,الطلبات,الملغي,إجمالي المشتريات,أول مرة,آخر طلب,المنطقة,العنوان,عناوين تانية,ملاحظة,متابعة يوم,آخر تواصل,ما نتواصلش معاه'].concat(this.customers({ ...f, limit: 1e6 }).list.map((c) => ['"=""' + c.phone + '""' + '"',
      ...[c.name, KIND[c.kind], c.orders, c.cancelled, c.spent, date(c.first), date(c.last), c.places[0]?.area, c.places[0]?.address, c.places.slice(1).map((x) => `${x.area}: ${x.address}`).join(' | '), c.note, c.follow, date(c.contacted), c.mute ? 'أيوه' : ''].map(cell)].join(','))).join('\r\n');
  }

  // ---------- accounts (management only): money from delivered orders, minus the expenses typed in here ----------
  // A booked order belongs to the day it is for, not the day it was sent.
  span(b) {
    const today = cairoDay(Date.now()), month = today.slice(0, 7) + '-01', y = addDays(today, -1), last = addDays(month, -1);
    if (isDay(b.from) && isDay(b.to)) { const [from, to] = [b.from, b.to].sort(); return { today, from: from < addDays(to, -366) ? addDays(to, -366) : from, to }; }
    return { today, ...({ yesterday: { from: y, to: y }, month: { from: month, to: today }, last: { from: last.slice(0, 7) + '-01', to: last } }[b.span] || { from: today, to: today }) };
  }
  dues(from, to) {
    return this.all('SELECT code, at, day, when_ts, status, name, sub, fee, fee_open, total, src FROM orders WHERE test=0 AND day>=? AND day<=? ORDER BY n', addDays(from, -60), to)
      .map((r) => ({ ...r, day: r.when_ts ? cairoDay(r.when_ts) : r.day })).filter((r) => r.day >= from && r.day <= to);
  }
  books(b) {
    const { from, to, today } = this.span(b), zero = () => ({ n: 0, total: 0 }), done = { n: 0, total: 0, food: 0, fee: 0 }, open = zero(), cancelled = zero(), ways = {}, days = new Map();
    const day = (d) => days.get(d) || days.set(d, { day: d, n: 0, total: 0, spent: 0 }).get(d), add = (x, r) => { x.n++; x.total += r.total; };
    for (const r of this.dues(from, to)) {
      if (r.status === 'cancelled') { add(cancelled, r); continue; }
      if (r.status !== 'done') { add(open, r); continue; }
      add(done, r); done.food += r.sub; done.fee += r.fee;
      add(ways[BY_HAND[r.src] ? r.src : 'site'] ||= zero(), r);
      add(day(r.day), r);
    }
    const list = this.all('SELECT id, day, kind, amount, note FROM expenses WHERE day>=? AND day<=? ORDER BY day DESC, id DESC', from, to), kinds = new Map();
    for (const e of list) { day(e.day).spent += e.amount; kinds.set(e.kind, (kinds.get(e.kind) || 0) + e.amount); }
    const spent = list.reduce((s, e) => s + e.amount, 0);
    return { ok: true, from, to, today, done, open, cancelled, ways, spent, net: done.total - spent, kinds: [...kinds].sort((x, y) => y[1] - x[1]), days: [...days.values()].sort((x, y) => y.day.localeCompare(x.day)), expenses: list, spend: SPEND };
  }
  expense(b) {
    if (b.op === 'remove') { this.sql.exec('DELETE FROM expenses WHERE id=?', num(b.id, 1e9)); return { ok: true }; }
    const amount = Number(b.amount), no = (error) => ({ ok: false, error });
    if (!Number.isInteger(amount) || amount < 1 || amount > 10000000) return no('اكتب المبلغ بالجنيه، من غير قروش.');
    if (!SPEND.includes(b.kind)) return no('اختار نوع المصروف.');
    if (!isDay(b.day)) return no('راجع التاريخ.');
    if (b.day > cairoDay(Date.now())) return no('التاريخ ده لسه ماجاش.');
    if (!/^[\w-]{16,64}$/.test(b.key || '')) return no('اقفل الصفحة وافتحها تاني.');
    this.sql.exec('INSERT INTO expenses(key,day,kind,amount,note,at) VALUES(?,?,?,?,?,?) ON CONFLICT(key) DO NOTHING', b.key, b.day, b.kind, amount, str(b.note, 200), Date.now()); // the key makes a second tap harmless
    return { ok: true };
  }
  booksCsv(b) {
    const { from, to } = this.span(b), rows = [...this.dues(from, to).filter((r) => r.status === 'done').map((r) => [r.day, 'طلب', r.code, `${BY_HAND[r.src] || 'الموقع'} · ${r.name}`, r.sub, r.fee, r.total, '']),
      ...this.all('SELECT * FROM expenses WHERE day>=? AND day<=? ORDER BY id', from, to).map((e) => [e.day, 'مصروف', e.kind, e.note, '', '', '', e.amount])].sort((x, y) => x[0].localeCompare(y[0]));
    const sum = (i) => rows.reduce((s, r) => s + (Number(r[i]) || 0), 0);
    return ['اليوم,النوع,الكود أو البند,التفاصيل,الأصناف,التوصيل,داخل,خارج', ...rows.map((r) => r.map(cell).join(',')), ['', 'الإجمالي', '', '', sum(4), sum(5), sum(6), sum(7)].map(cell).join(',')].join('\r\n');
  }

  // ---------- Telegram ----------
  chat() { const set = String(this.env.TELEGRAM_CHAT_ID), moved = this.get('chat'); return moved?.from === set ? moved.to : set; } // { from, to }: the group's new number, if Telegram upgraded it
  async tg(method, body) {
    try {
      const r = await fetch(`${this.env.TG_API || 'https://api.telegram.org'}/bot${this.env.TELEGRAM_BOT_TOKEN}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const t = await r.text(); let d = {};
      try { d = JSON.parse(t); } catch { /* not json */ }
      if (!r.ok && !/not modified/.test(t)) console.error('telegram', method, r.status, t.slice(0, 200));
      return { ...d, ok: r.ok };
    } catch (e) { console.error('telegram', method, String(e?.name)); return { ok: false }; }
  }
  // `n`: the order this message is about. It gets that order's buttons, and is remembered so the buttons can change with it.
  async tell(text, silent = false, n = 0, keys = null) {
    if (!this.env.TELEGRAM_BOT_TOKEN || !this.env.TELEGRAM_CHAT_ID) return { ok: false, error: 'setup' };
    if (n) await this.listen();
    const said = text.slice(0, 4000), at = n ? said.lastIndexOf(ORDER_LINK) : -1, code = at >= 0 && this.one('SELECT code FROM orders WHERE n=?', n)?.code;
    const entities = code ? [{ type: 'text_link', offset: at, length: ORDER_LINK.length, url: `${PANEL_URL}#${code}` }] : undefined;
    const inline_keyboard = keys || this.keys(n), send = (chat_id) => this.tg('sendMessage', { chat_id, text: said, entities, disable_web_page_preview: true, disable_notification: silent, reply_markup: { inline_keyboard } });
    let r = await send(this.chat());
    const to = !r.ok && r.parameters?.migrate_to_chat_id;
    if (to) { this.set('chat', { from: String(this.env.TELEGRAM_CHAT_ID), to: String(to) }); r = await send(String(to)); }
    if (n && r.result?.message_id) {
      const had = JSON.parse(this.one('SELECT tg FROM orders WHERE n=?', n)?.tg || '[]');
      this.sql.exec('UPDATE orders SET tg=? WHERE n=?', JSON.stringify([...had, r.result.message_id].slice(-5)), n);
      if (JSON.stringify(this.keys(n)) !== JSON.stringify(inline_keyboard)) await this.sync(n); // confirmed while this was being sent
    }
    return { ok: r.ok, error: r.ok ? undefined : 'telegram' };
  }
  // The buttons under a message. "Confirm" is there only while the order is waiting and can be confirmed.
  keys(n) {
    const o = n && this.one('SELECT code, status, fee_open FROM orders WHERE n=?', n);
    return [...(o?.status === 'new' && !o.fee_open && this.get('hook')?.ok ? [[{ text: '✅ أكّد الطلب', callback_data: 'ok:' + n }]] : []), [{ text: o ? '📋 افتح الطلب في اللوحة' : '📋 افتح لوحة الطلبات', url: PANEL_URL + (o ? '#' + o.code : '') }]];
  }
  // The order changed: bring the buttons of its earlier messages up to date.
  async sync(n) {
    if (!this.env.TELEGRAM_BOT_TOKEN || !this.env.TELEGRAM_CHAT_ID) return;
    const chat_id = this.chat(), inline_keyboard = this.keys(n);
    await Promise.all(JSON.parse(this.one('SELECT tg FROM orders WHERE n=?', n)?.tg || '[]').map((message_id) => this.tg('editMessageReplyMarkup', { chat_id, message_id, reply_markup: { inline_keyboard } })));
  }
  // Ask Telegram to send us button taps, and nothing else that is written in the group. Done once per bot.
  async listen(again = false) {
    const bot = String(this.env.TELEGRAM_BOT_TOKEN).split(':')[0], had = this.get('hook');
    if (!again && had?.ok && had.bot === bot) return true;
    const now = await this.tg('getWebhookInfo', {});
    if (!now.ok || (now.result?.url && now.result.url !== HOOK_URL)) { console.error('telegram: taps not set up'); this.set('hook', { ...had, ok: false }); return false; } // never take the bot from another program
    const secret = had?.secret || crypto.randomUUID() + crypto.randomUUID();
    this.set('hook', { bot, secret, ok: false }); // saved first, so a tap can't arrive before we know the secret
    const { ok } = await this.tg('setWebhook', { url: HOOK_URL, secret_token: secret, allowed_updates: ['callback_query'], max_connections: 5 });
    this.set('hook', { bot, secret, ok });
    return ok;
  }
  // Someone tapped a button. Only Telegram knows the secret, and only our own group counts: whoever is in it may confirm, as with the staff password.
  async tapped(u, secret) {
    const hook = this.get('hook');
    if (!hook?.secret || !same(String(secret || ''), hook.secret)) return false;
    const q = u?.callback_query;
    if (!q?.id) return true;
    const say = (text, show_alert = false) => this.tg('answerCallbackQuery', { callback_query_id: q.id, text, show_alert });
    if (String(q.message?.chat?.id) !== this.chat()) { await say('الزرار ده شغال من جروب الطلبات بس.', true); return true; }
    if (q.data === 'try') { await say('الزرار شغال ✅'); return true; }
    const n = num(String(q.data || '').match(/^ok:(\d{1,9})$/)?.[1], 1e9), o = n && this.one('SELECT status, fee_open, log FROM orders WHERE n=?', n);
    if (!o) { await say('الطلب ده مش موجود.', true); return true; }
    const who = str([q.from?.first_name, q.from?.last_name].filter(Boolean).join(' '), 40) || 'تيليجرام';
    if (o.status === 'new' && !o.fee_open) {
      const { ok, first } = this.move(n, 'confirmed', '', 'tg', who);
      await Promise.all([say(ok ? 'الطلب اتأكد ✅' : 'ما اتأكدش، جرّب من اللوحة.', !ok), this.sync(n), first && this.alertConfirmed(n, 'tg', who)]);
    } else {
      const done = JSON.parse(o.log).findLast((l) => l.s === 'confirmed');
      await Promise.all([say(o.status === 'new' ? 'حدد سعر التوصيل من اللوحة الأول.' : o.status === 'cancelled' ? 'الطلب ده اتلغى. لو عايز ترجّعه، افتح اللوحة.' : `الطلب متأكد خلاص${done?.who ? `، أكّده ${done.who}` : ''}. حالته دلوقتي: ${STATUS[o.status]}.`, true), this.sync(n)]);
    }
    return true;
  }
  async testAlert() {
    const taps = await this.listen(true);
    return { ...(await this.tell('✅ تجربة: تنبيهات طلبات aboqoura.com شغالة.' + (taps ? '\nدوس الزرار اللي تحت وشوف هيرد عليك ولا لأ.' : ''), false, 0, [...(taps ? [[{ text: '👆 جرّب الزرار', callback_data: 'try' }]] : []), ...this.keys(0)])), taps };
  }
  async alertNew(n) {
    const r = this.one('SELECT * FROM orders WHERE n=?', n);
    if (!r) return;
    const o = this.out(r), hand = BY_HAND[r.src]; // hand: typed in by staff
    await this.tell([`${o.test ? '🧪 تجربة · ' : ''}${hand ? `✍️ طلب ${hand} اتسجل` : o.time ? '🗓️ طلب مؤجل جديد' : '🔥 طلب جديد'} ${o.code} · ${egp(o.total)}${o.fee_open ? ' من غير التوصيل' : ''}`, `👤 ${o.name} · ${o.phone}${o.past ? ` (طلب ${o.past} مرة قبل كده)` : ' (أول طلب)'}`,
      o.mode === 'pickup' ? '🏃 استلام من الفرع' : `🛵 ${o.area} · ${o.address}${o.landmark ? `\n📌 ${o.landmark}` : ''}`, ...(o.fee_open ? ['❗ المنطقة دي مش في القايمة. حدد سعر التوصيل من اللوحة قبل ما تأكد.'] : []), o.time ? `🗓️ المعاد: ${whenOf(o)}` : '⚡ فوري', '',
      ...o.items.map((i) => `• ${i.q}× ${i.n}${i.note ? ` («${i.note}»)` : ''}`), '', `التوصيل: ${o.fee_open ? 'لسه هيتحدد' : o.fee ? egp(o.fee) : 'ببلاش'} · الإجمالي${o.fee_open ? ' من غير التوصيل' : ''}: ${egp(o.total)} كاش`,
      ...(o.cash_with > o.total ? [`💵 معاه ${egp(o.cash_with)}، جهّز باقي ${egp(o.cash_with - o.total)}`] : []), ...(o.kitchen ? [`⚠️ للمطبخ: ${o.kitchen}`] : []), ...(o.rider ? [`📝 للطيار: ${o.rider}`] : []),
      // Sent in the few seconds before the customer's page heard about it, or from a page opened long ago.
      ...(hand || this.shop().open ? [] : ['🔴 الطلب ده اتبعت والموقع واقف. كلّم العميل.']),
      ...(o.odd ? ['⚠️ الحساب مش مظبوط، راجعه قبل ما تأكد.'] : []), ...(hand ? [] : ['', 'لو رسالة الواتساب ما وصلتش، كلّم العميل على رقمه.']), '', `📋 ${ORDER_LINK}`].join('\n'), !!hand, n);
  }
  async alertConfirmed(n, by, who) {
    const o = this.one('SELECT code, name, phone, mode, area, address, time, when_ts, total, test FROM orders WHERE n=?', n);
    if (o) await this.tell([`${o.test ? '🧪 تجربة · ' : ''}✅ الطلب ${o.code} اتأكد · ${egp(o.total)}`, `👤 ${o.name} · ${o.phone}`, o.mode === 'pickup' ? '🏃 استلام من الفرع' : `🛵 ${o.area} · ${o.address}`,
      o.time ? `🗓️ طلب مؤجل، المعاد: ${whenOf(o)}` : '⚡ فوري', `أكّده: ${who ? `${who} من تيليجرام` : by === 'owner' ? 'الإدارة' : 'الموظفين'}`].join('\n'), false, n);
  }
  // Five minutes after an order: if nobody has touched it, say so once.
  async alarm() {
    const now = Date.now(), wait = LATE_MIN * MIN;
    for (const r of this.all("SELECT n, code, name, phone, total, time, when_ts FROM orders WHERE status='new' AND late=0 AND test=0 AND at<=?", now - wait + 1000)) {
      this.sql.exec('UPDATE orders SET late=1 WHERE n=?', r.n);
      await this.tell(`⏰ الطلب ${r.code} بقاله أكتر من ${LATE_MIN} دقايق ومحدش أكّده.\n👤 ${r.name} · ${r.phone} · ${egp(r.total)}${r.time ? `\n🗓️ المعاد: ${whenOf(r)}` : ''}\n📋 ${ORDER_LINK}`, false, r.n);
    }
    const next = this.one("SELECT MIN(at) AS at FROM orders WHERE status='new' AND late=0 AND test=0");
    if (next?.at) await this.ctx.storage.setAlarm(Math.max(now + 1000, next.at + wait));
  }
  // Hourly: yesterday's summary at 10 AM Cairo, and old visit rows go after 13 months.
  async hourly(now = Date.now()) {
    this.sql.exec('DELETE FROM visits WHERE day<?', cairoDay(now - 400 * DAY));
    const y = cairoDay(now - DAY);
    if (cairoHour(now) !== 10 || this.get('summary') === y) return;
    this.set('summary', y);
    const v = this.one('SELECT COUNT(*) AS n FROM visits WHERE day=?', y).n;
    const o = this.one("SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN status='cancelled' THEN 1 END),0) AS c, COALESCE(SUM(CASE WHEN status!='cancelled' THEN total END),0) AS s FROM orders WHERE day=? AND test=0", y);
    const open = this.one(`SELECT COUNT(*) AS n FROM orders WHERE status IN ${OPEN} AND day<=? AND test=0`, y).n;
    await this.tell(`📊 ملخص امبارح (${y})\n\n👀 زوار الموقع: ${v}\n🧾 الطلبات: ${o.n}${o.c ? ` (اتلغى ${o.c})` : ''}\n💰 المبيعات: ${egp(o.s)}${open ? `\n\n⚠️ ${open} طلب لسه مفتوح في اللوحة، قفله أو الغيه.` : ''}`, true);
  }
}
