// Changes the owner makes to the menu from /admin. Plain functions, no storage: panel.js keeps the result.
// The menu itself lives in data.js. What is kept here is only what differs from it:
//   { items: { id: {changed fields} }, added: [new dishes], areas: { name: {fee, eta, en} | null }, extras: { id: price }, settings: {…}, wa }
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>`]/g, ' ').replace(/"/g, '”').replace(/\s+/g, ' ').trim().slice(0, n);
const int = (v, lo, hi) => { const n = Number(v); return v !== '' && v !== null && Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k);
const EN = { 'كيلو': '1 kg', 'نص كيلو': '½ kg', 'تلت كيلو': '⅓ kg', 'ربع كيلو': '¼ kg', 'تمن كيلو': '⅛ kg', 'كبير': 'Large', 'وسط': 'Medium', 'صغير': 'Small', 'نفر': 'Single', 'كامل': 'Whole', 'نص': 'Half', 'ربع': 'Quarter' };
const TAGS = ['pop', 'sig', 'premium', 'hot', 'veg'];
const no = (error) => ({ error });
const MAX = 100000;

// The form's fields, checked. `cur` is the dish as it is now ({} for a new one). Only the fields sent are looked at.
export function cleanDish(f, cur, cats) {
  const o = {}, tray = cur.cat === 'sawani' || (!cur.id && f.cat === 'sawani');
  if ('ar' in f) { o.ar = str(f.ar, 80); if (!o.ar) return no('اكتب اسم الصنف.'); }
  if ('en' in f) o.en = str(f.en, 80) || o.ar || cur.ar;
  if ('dar' in f || 'den' in f) {
    const ar = str(f.dar, 400), en = str(f.den, 400) || ar;
    o.d = ar || tray ? { ar, en } : null;
  }
  if ('cat' in f) {
    if (cur.id && tray !== (f.cat === 'sawani')) return no('الصينية ما ينفعش تتنقل لقسم تاني، ولا الصنف العادي يبقى صينية.');
    if (f.cat !== 'sawani' && !cats.some((c) => c.id === f.cat)) return no('اختار القسم.');
    o.cat = f.cat;
  }
  if (Array.isArray(f.sizes) && f.sizes.length) {
    if (tray) return no('الصينية ليها سعر واحد.');
    if (f.sizes.length > 8) return no('8 أحجام بالكتير.');
    const used = new Set(), v = [];
    for (const s of f.sizes) {
      const old = (cur.v || []).find((x) => x.k === s?.k && !used.has(x.k)), ar = str(s?.ar, 40), p = int(s?.p, 1, MAX);
      if (!ar) return no('اكتب اسم كل حجم.');
      if (!p) return no('سعر «' + ar + '» لازم يكون رقم صحيح.');
      let k = old?.k;
      for (let i = 1; !k; i++) if (!used.has('z' + i) && !(cur.v || []).some((x) => x.k === 'z' + i)) k = 'z' + i;
      used.add(k);
      v.push({ k, ar, en: old && old.ar === ar ? old.en : EN[ar] || ar, p, f: old?.f ?? cur.f ?? 1 });
    }
    o.v = v;
  } else if ('p' in f) {
    o.p = int(f.p, 1, MAX);
    if (!o.p) return no('السعر لازم يكون رقم صحيح أكبر من صفر.');
    if (cur.v) o.v = null;
  }
  if (tray && ('ppl' in f || !cur.id)) { o.ppl = int(f.ppl, 1, 100); if (!o.ppl) return no('اكتب الصينية تكفي كام فرد.'); o.f = o.ppl; }
  if ('tags' in f) o.tags = TAGS.filter((t) => Array.isArray(f.tags) && f.tags.includes(t));
  if ('img' in f) {
    const img = String(f.img || '');
    if (img && img !== cur.img && !/^u\/[0-9a-f]{16}\.jpg$/.test(img)) return no('الصورة مش مظبوطة، ارفعها تاني.');
    o.img = img || null;
  }
  if ('hidden' in f) o.hidden = f.hidden === true;
  return { o };
}

// One change → the new menu and a few words about it, or { error }. `base` and `merge` come from menu-data.js.
export function edit(menu, b, base, merge, newId) {
  const m = { items: {}, added: [], areas: {}, extras: {}, settings: {}, ...structuredClone(menu || {}) };
  const now = merge(base, m), dishes = [...now.sawani, ...now.items], cats = base.cats;
  if (b.op === 'item' || b.op === 'reset' || b.op === 'remove') {
    const id = String(b.id || ''), cur = dishes.find((i) => i.id === id && !i.gone), i = m.added.findIndex((x) => x.id === id);
    if (!cur) return no('الصنف ده مش موجود.');
    if (b.op === 'reset') { if (i >= 0) return no('الصنف ده مالوش أصل يرجعله.'); delete m.items[id]; return { menu: m, what: 'رجوع «' + cur.ar + '» لأصله' }; }
    // A removed dish stays behind, hidden, so old orders that had it still open.
    if (b.op === 'remove') { if (i < 0) return no('الصنف ده من المنيو الأساسي. اخفيه بدل ما تمسحه.'); m.added[i] = { ...m.added[i], hidden: true, gone: true }; return { menu: m, what: 'مسح «' + cur.ar + '»' }; }
    const c = cleanDish(b.dish || {}, cur, cats);
    if (c.error) return c;
    if (c.o.hidden && !cur.hidden && dishes.filter((x) => !x.hidden && (x.cat === 'sawani') === (cur.cat === 'sawani')).length < 2) return no('لازم يفضل صنف واحد ظاهر على الأقل.');
    if (i >= 0) m.added[i] = { ...m.added[i], ...c.o };
    else {
      const orig = [...base.sawani, ...base.items].find((x) => x.id === id), p = { ...m.items[id], ...c.o };
      for (const k of Object.keys(p)) if (same(p[k], orig[k]) || (k === 'hidden' && !p[k])) delete p[k];
      if (Object.keys(p).length) m.items[id] = p; else delete m.items[id];
    }
    const only = Object.keys(b.dish || {}).join() === 'hidden';
    return { menu: m, what: (only ? (c.o.hidden ? 'إخفاء «' : 'إظهار «') : 'تعديل «') + (c.o.ar || cur.ar) + '»' };
  }
  if (b.op === 'add') {
    if (m.added.length >= 200) return no('وصلت لأقصى عدد أصناف جديدة.');
    const c = cleanDish({ en: '', dar: '', cat: '', p: '', ...b.dish }, {}, cats);
    if (c.error) return c;
    if (!c.o.ar) return no('اكتب اسم الصنف.');
    if (c.o.cat === 'sawani' && !c.o.img) return no('الصينية لازم يكون ليها صورة.');
    m.added.push({ ...c.o, id: newId });
    return { menu: m, what: 'صنف جديد «' + c.o.ar + '»', id: newId };
  }
  if (b.op === 'area') {
    const name = str(b.name, 60), fee = int(b.fee, 0, 2000), eta = int(b.eta, 5, 240);
    if (!name || /^[_\d]/.test(name) && !own(now.areas, name)) return no('اكتب اسم المنطقة.');
    if (fee === null) return no('سعر التوصيل لازم يكون رقم صحيح.');
    if (eta === null) return no('الوقت لازم يكون بين 5 و240 دقيقة.');
    const orig = own(base.areas, name) ? base.areas[name] : null, en = str(b.en, 60) || (own(now.areas, name) ? now.areas[name].en : '') || name;
    if (!own(now.areas, name) && Object.keys(now.areas).length >= 400) return no('وصلت لأقصى عدد مناطق.');
    if (orig && orig.fee === fee && orig.eta === eta && orig.en === en) delete m.areas[name]; else m.areas[name] = { fee, eta, en };
    return { menu: m, what: 'توصيل ' + name };
  }
  if (b.op === 'area-remove') {
    const name = String(b.name || '');
    if (!own(now.areas, name)) return no('المنطقة دي مش موجودة.');
    if (Object.keys(now.areas).filter((a) => !/^\d+$/.test(a)).length < 2) return no('لازم تفضل منطقة واحدة على الأقل.');
    if (own(base.areas, name)) m.areas[name] = null; else delete m.areas[name];
    return { menu: m, what: 'وقف التوصيل لـ ' + name };
  }
  if (b.op === 'extra') {
    const p = int(b.p, 0, MAX);
    if (!own(base.extras, b.id)) return no('الإضافة دي مش موجودة.');
    if (p === null) return no('السعر لازم يكون رقم صحيح.');
    if (p === base.extras[b.id].p) delete m.extras[b.id]; else m.extras[b.id] = p;
    return { menu: m, what: 'سعر ' + base.extras[b.id].ar };
  }
  if (b.op === 'settings') {
    const s = { ...m.settings };
    for (const [k, hi, t] of [['minOrder', 10000, 'أقل طلب'], ['freeDelivery', MAX, 'التوصيل المجاني'], ['freeDeliveryMaxFee', 2000, 'أغلى منطقة للتوصيل المجاني']]) if (k in b) { s[k] = int(b[k], 0, hi); if (s[k] === null) return no(t + ' لازم يكون رقم صحيح.'); }
    m.settings = s;
    return { menu: m, what: 'إعدادات الطلب' };
  }
  if (b.op === 'hours') {
    const T = /^([01]\d|2[0-3]):[0-5]\d$/, h = Array.isArray(b.hours) ? b.hours : [];
    if (h.length !== 7 || h.some((d) => !d || typeof d.open !== 'boolean' || !T.test(d.from) || !T.test(d.to))) return no('راجع المواعيد، في يوم ناقص.');
    if (h.some((d) => d.open && d.from === d.to)) return no('ميعاد الفتح والقفل ما ينفعش يبقوا زي بعض.');
    if (!h.some((d) => d.open)) return no('لازم يوم واحد مفتوح على الأقل. عشان توقف الطلبات استخدم زرار «وقّف الطلبات».');
    m.settings = { ...m.settings, hours: h.map((d) => ({ open: d.open, from: d.from, to: d.to })) };
    return { menu: m, what: 'مواعيد العمل' };
  }
  if (b.op === 'wa') {
    const wa = String(b.wa || '').replace(/[^\d]/g, '').replace(/^20(?=1)/, '0');
    if (!/^01[0125]\d{8}$/.test(wa)) return no('اكتب رقم موبايل مصري، 11 رقم.');
    m.wa = wa;
    return { menu: m, what: 'رقم واتساب الطلبات' };
  }
  return no('مش مفهوم.');
}
