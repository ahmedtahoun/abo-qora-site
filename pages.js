// aboqoura.com's search pages (/menu, /trays …): plain HTML that Google and AI assistants read without running the ordering app.
// Used twice: scripts/pages-gen.mjs writes them as files, and worker.js builds them again once the owner has edited the menu.
const SITE = 'https://aboqoura.com';
const PHONE = '17641';
const FACEBOOK = 'https://www.facebook.com/aboqoura';
const MAP = 'https://www.google.com/maps/search/?api=1&query=Quattro+Mall+El+Montazah+Compound+Hadayek+October';
const MAP_EMBED = 'https://www.google.com/maps?q=Quattro+Mall+El+Montazah+Compound+Hadayek+October&output=embed';
const ADDRESS = 'كواترو مول، كمبوند المنتزه، حدائق أكتوبر، الجيزة';

const PAGES = [
  ['kababgy-hadayek-october', 'كبابجي حدائق أكتوبر'],
  ['menu', 'المنيو'],
  ['grills', 'المشويات'],
  ['trays', 'الصواني'],
  ['tagines', 'الطواجن'],
  ['delivery', 'التوصيل'],
];
export const SLUGS = PAGES.map(([s]) => s);

export function buildPage(slug, { ITEMS0, CATS, AREAS0, SAWANI0 }) {
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (n) => Number(n).toLocaleString('en-US');
const egp = (n) => num(n) + ' ج.م';
const lowest = (it) => (it.v && it.v.length ? Math.min(...it.v.map((v) => v.p)) : it.p);
const priced = (it) => !!lowest(it);
const abs = (p) => SITE + '/' + p.replace(/^\//, '');
const areas = Object.entries(AREAS0).filter(([ar]) => !/^\d+$/.test(ar)).map(([ar, a]) => ({ ar, ...a }));
const fees = areas.map((a) => a.fee);
const byCat = (...ids) => ITEMS0.filter((i) => ids.includes(i.cat) && priced(i));
const cat = (id) => CATS.find((c) => c.id === id);
const popular = ITEMS0.filter((i) => (i.tags || []).some((t) => t === 'pop' || t === 'sig') && priced(i));
const NAMES = 'أبو قورة · ابو قوره · كبابجي أبو قورة · Abo Qora · Abu Qora · Aboqoura';


// ---- pieces
const sizes = (it) => it.v && it.v.length
  ? '<span class="sizes">' + it.v.map((v) => esc(v.ar) + ' ' + egp(v.p)).join(' · ') + '</span>'
  : '';
const dish = (it, big = false) => '<li class="dish' + (big ? ' big' : '') + '">' +
  (it.img ? '<img src="/' + esc(it.img) + '" alt="' + esc(it.ar + ' — ' + it.en) + '" loading="lazy" width="320" height="320">' : '') +
  '<div><h3>' + esc(it.ar) + ' <small lang="en">' + esc(it.en) + '</small></h3>' +
  (it.d ? '<p>' + esc(it.d.ar) + '</p>' : '') +
  '<b class="price">' + (it.v && it.v.length > 1 ? 'من ' : '') + egp(lowest(it)) + '</b>' + sizes(it) + '</div></li>';
const dishes = (list, big) => '<ul class="dishes">' + list.map((i) => dish(i, big)).join('') + '</ul>';
const tray = (t) => '<li class="dish big">' + (t.img ? '<img src="/' + esc(t.img) + '" alt="صينية ' + esc(t.ar) + '" loading="lazy" width="320" height="320">' : '') +
  '<div><h3>صينية ' + esc(t.ar) + ' <small lang="en">' + esc(t.en) + '</small></h3><p>' + esc(t.d.ar) + '</p>' +
  '<b class="price">' + egp(t.p) + '</b><span class="sizes">تكفي ' + t.ppl + ' ' + (t.ppl > 2 && t.ppl < 11 ? 'أفراد' : 'فرد') + ' · حوالي ' + egp(Math.round(t.p / t.ppl)) + ' للفرد</span></div></li>';
const order = '<p class="cta"><a class="btn" href="/">اطلب أونلاين</a> <a class="btn alt" href="tel:' + PHONE + '">📞 اتصل ' + PHONE + '</a></p>';
const faqHtml = (faq) => '<section><h2>أسئلة بتتسأل كتير</h2>' + faq.map(([q, a]) => '<details><summary>' + esc(q) + '</summary><p>' + esc(a) + '</p></details>').join('') + '</section>';
const faqLd = (faq, id) => ({ '@type': 'FAQPage', '@id': SITE + '/' + id + '#faq', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
const menuSection = (c, items) => ({ '@type': 'MenuSection', name: c.ar, alternateName: c.en, hasMenuItem: items.map((i) => ({ '@type': 'MenuItem', name: i.ar, alternateName: i.en, ...(i.d ? { description: i.d.ar } : {}), ...(i.img ? { image: abs(i.img) } : {}), offers: { '@type': 'Offer', price: String(lowest(i)), priceCurrency: 'EGP' } })) });
const fee = (a) => egp(a.fee) + ' · حوالي ' + a.eta + ' دقيقة';
const near = areas.filter((a) => a.eta <= 40);

// ---- the page shell: same brand colours as the ordering site, no JavaScript needed
function page(slug, { title, desc, h1, lead, body, ld = [], crumb }) {
  const url = SITE + '/' + slug;
  const graph = [
    { '@type': 'WebPage', '@id': url, url, name: title, description: desc, inLanguage: 'ar', isPartOf: { '@id': SITE + '/#website' }, about: { '@id': SITE + '/#restaurant' },
      breadcrumb: { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'كبابجي أبو قورة', item: SITE + '/' }, { '@type': 'ListItem', position: 2, name: crumb, item: url }] } },
    { '@type': 'Restaurant', '@id': SITE + '/#restaurant', name: 'كبابجي أبو قورة', alternateName: ['Abo Qora Kababgy', 'Abu Qora', 'ابو قوره', 'أبو قورة'], url: SITE + '/', telephone: PHONE,
      image: abs('assets/share.jpg'), servesCuisine: ['مصري', 'مشويات', 'كباب'], priceRange: '$$', hasMap: MAP, sameAs: [FACEBOOK],
      address: { '@type': 'PostalAddress', streetAddress: 'كواترو مول، كمبوند المنتزه', addressLocality: 'حدائق أكتوبر', addressRegion: 'الجيزة', addressCountry: 'EG' } },
    ...ld,
  ];
  const nav = PAGES.map(([s, l]) => '<a href="/' + s + '"' + (s === slug ? ' aria-current="page"' : '') + '>' + l + '</a>').join('');
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta name="theme-color" content="#5B2614">
<link rel="icon" href="/assets/logo_circle.jpg">
<meta property="og:type" content="website"><meta property="og:site_name" content="كبابجي أبو قورة"><meta property="og:locale" content="ar_EG">
<meta property="og:url" content="${url}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${SITE}/assets/share.jpg"><meta name="twitter:card" content="summary_large_image">
<meta name="geo.region" content="EG-GZ"><meta name="geo.placename" content="حدائق أكتوبر، الجيزة">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&family=Lalezar&display=swap" rel="stylesheet">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>
<style>
:root{--cream:#F6E6CC;--cream2:#FBF1E1;--paper:#FFF8EC;--line:#E6CFAE;--brown:#5B2614;--brown2:#7A3B22;--ink:#3B1A0E;--muted:#7A5644;--red:#D3202A;--sand:#E8B66B}
*{box-sizing:border-box}body{margin:0;font-family:Cairo,system-ui,sans-serif;background:var(--cream);color:var(--ink);line-height:1.75}
a{color:var(--red2,#B0161F)}.wrap{max-width:980px;margin:0 auto;padding:0 18px}
header{background:var(--brown);color:#fff}header .wrap{display:flex;align-items:center;gap:12px;padding:10px 18px;flex-wrap:wrap}
header .logo{display:flex;align-items:center;gap:10px;color:#fff;text-decoration:none;font-family:Lalezar,Cairo;font-size:26px}header .logo img{width:44px;height:44px;border-radius:50%}
nav{display:flex;gap:6px;flex-wrap:wrap;margin-inline-start:auto}nav a{color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:6px 10px;border-radius:999px}nav a[aria-current]{background:rgba(255,255,255,.18)}
.bunting{height:10px;background:repeating-linear-gradient(90deg,var(--red) 0 12px,var(--sand) 12px 24px,#2E8FA3 24px 36px)}
main{padding:26px 0 40px}h1{font-family:Lalezar,Cairo;font-weight:400;color:var(--brown);font-size:38px;line-height:1.25;margin:0 0 8px}
h2{font-family:Lalezar,Cairo;font-weight:400;color:var(--brown);font-size:27px;margin:30px 0 10px}h3{margin:0;font-size:17px;color:var(--brown)}h3 small{color:var(--muted);font-weight:600;font-size:12px}
.lead{font-size:18px;color:var(--brown2);margin:0 0 6px}.muted{color:var(--muted)}
.cta{display:flex;gap:10px;flex-wrap:wrap;margin:16px 0}.btn{background:var(--red);color:#fff;text-decoration:none;font-weight:800;padding:11px 20px;border-radius:999px;box-shadow:0 4px 0 #8f1219}.btn.alt{background:var(--paper);color:var(--brown);box-shadow:0 4px 0 var(--line)}
.dishes{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}
.dish{background:var(--paper);border-radius:16px;padding:12px;display:flex;gap:12px;align-items:flex-start;box-shadow:0 3px 0 var(--line)}
.dish img{width:88px;height:88px;border-radius:12px;object-fit:cover;flex-shrink:0;background:var(--cream2)}.dish.big img{width:120px;height:120px}
.dish p{margin:2px 0 4px;font-size:13px;color:var(--muted)}.price{color:var(--red);font-size:17px}.sizes{display:block;font-size:12.5px;color:var(--muted)}
.card{background:var(--paper);border-radius:16px;padding:16px 18px;box-shadow:0 3px 0 var(--line);margin:12px 0}
table{width:100%;border-collapse:collapse;background:var(--paper);border-radius:14px;overflow:hidden;font-size:14px}th,td{padding:8px 12px;text-align:start;border-bottom:1px solid var(--line)}th{background:var(--cream2);color:var(--brown)}
details{background:var(--paper);border-radius:12px;padding:10px 14px;margin:8px 0;box-shadow:0 2px 0 var(--line)}summary{font-weight:800;color:var(--brown);cursor:pointer}details p{margin:6px 0 0}
.map{width:100%;height:280px;border:0;border-radius:16px;margin-top:10px}.names{font-size:13px;color:var(--muted)}
footer{background:var(--brown);color:#fbe9d0;padding:22px 0;font-size:14px}footer a{color:#fff}footer .wrap{display:grid;gap:6px}footer .fb{display:inline-grid;place-items:center;width:44px;height:44px;border-radius:50%;background:#1877f2;vertical-align:middle;margin-inline-start:10px}.madeby{border-top:1px solid rgba(255,255,255,.18);margin-top:8px;padding-top:14px;display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px}footer .madeby a{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 18px;border-radius:99px;background:#fff3dc;color:#54271a;font-weight:800;text-decoration:none}
@media (max-width:560px){h1{font-size:30px}.dishes{grid-template-columns:1fr}nav{margin-inline-start:0}}
</style>
</head>
<body>
<header><div class="wrap"><a class="logo" href="/"><img src="/assets/logo_circle.jpg" alt="شعار كبابجي أبو قورة" width="44" height="44">أبو قورة</a><nav aria-label="صفحات الموقع">${nav}</nav></div></header>
<div class="bunting"></div>
<main><div class="wrap">
<h1>${esc(h1)}</h1>
<p class="lead">${lead}</p>
${order}
${body}
${order}
<p class="names">بيدوّروا علينا كمان بـ: ${esc(NAMES)}</p>
</div></main>
<footer><div class="wrap">
<b>كبابجي أبو قورة — فلاحي على أبوه</b>
<span>📍 <a href="${MAP}" target="_blank" rel="noopener">${esc(ADDRESS)}</a></span>
<span>📞 <a href="tel:${PHONE}">${PHONE}</a> · <a href="/">اطلب أونلاين</a> <a class="fb" href="${FACEBOOK}" target="_blank" rel="noopener" aria-label="فيسبوك" title="فيسبوك"><svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><path d="M13.500 22v-8.200h2.800l.5-3.300h-3.300V8.400c0-1 .4-1.700 1.800-1.700H17V3.800C16.600 3.700 15.600 3.600 14.500 3.600c-2.500 0-4.200 1.500-4.200 4.300v2.600H7.500v3.300h2.800V22z"/></svg></a></span>
<span>${PAGES.map(([s, l]) => '<a href="/' + s + '">' + l + '</a>').join(' · ')}</span>
<span class="madeby"><span lang="en" dir="ltr">Made with love <span aria-hidden="true">❤️</span></span> <a href="https://wa.me/201288884313?text=%D8%A3%D9%87%D9%84%D8%A7%D9%8B%D8%8C%20%D8%B4%D9%81%D8%AA%20%D9%85%D9%88%D9%82%D8%B9%20%D8%A3%D8%A8%D9%88%20%D9%82%D9%88%D8%B1%D8%A9%20%D9%88%D8%B9%D8%A7%D9%8A%D8%B2%20%D9%85%D9%88%D9%82%D8%B9%20%D8%B2%D9%8A%D9%87%20%D9%84%D8%B4%D8%BA%D9%84%D9%8A." target="_blank" rel="noopener"><svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15L2 22l5.2-1.4A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.2-1.2l-.3-.2-3.1.8.8-3-.2-.3A8.2 8.2 0 1 1 12 20.200zm4.500-6.100c-.2-.1-1.500-.7-1.700-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.700 6.700 0 0 1-3.300-2.900c-.3-.4.2-.4.700-1.300.1-.2 0-.3 0-.4l-.8-1.800c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.7.3-.2.3-.9.9-.9 2.100s.9 2.500 1 2.600c.1.2 1.800 2.700 4.300 3.800 1.600.7 2.200.7 3 .6.500-.1 1.500-.6 1.700-1.200.2-.6.2-1.100.2-1.200-.1-.1-.3-.2-.5-.3z"/></svg>عايز موقع زي ده؟</a></span>
</div></footer>
<script src="/aq.js" async></script>
</body>
</html>
`;
  return html;
}


// ---- كبابجي حدائق أكتوبر: the main local page
if (slug === 'kababgy-hadayek-october') {
  const faq = [
    ['فين أحسن كبابجي في حدائق أكتوبر؟', 'كبابجي أبو قورة في ' + ADDRESS + ': كباب وكفتة وطرب على الفحم، طواجن في الفخار، وصواني عزومات. اطلب من aboqoura.com أو اتصل ' + PHONE + '.'],
    ['كبابجي أبو قورة فين بالظبط؟', 'في ' + ADDRESS + '. افتح الخريطة من زرار العنوان في الصفحة دي.'],
    ['أبو قورة بيوصّل لحد فين؟', 'بيوصّل لـ ' + areas.length + ' منطقة وكمبوند في حدائق أكتوبر وما حولها، والتوصيل من ' + egp(Math.min(...fees)) + '. القايمة الكاملة بالأسعار في صفحة التوصيل.'],
    ['إيه أشهر أكلات أبو قورة؟', popular.slice(0, 6).map((i) => i.ar).join('، ') + '، وصواني العزومات زي صينية الحبايب.'],
    ['رقم كبابجي أبو قورة كام؟', PHONE + '.'],
    ['بيقبلوا دفع إيه؟', 'كاش عند الاستلام.'],
  ];
  return page('kababgy-hadayek-october', {
    crumb: 'كبابجي حدائق أكتوبر',
    title: 'كبابجي حدائق أكتوبر — أبو قورة: كباب وكفتة وطواجن ودليفري',
    desc: 'كبابجي أبو قورة في ' + ADDRESS + ': كباب وكفتة وطرب على الفحم، طواجن في الفخار، فراخ شواية ومندي وصواني عزومات. دليفري لـ ' + areas.length + ' منطقة — ' + PHONE + '.',
    h1: 'كبابجي في حدائق أكتوبر: أبو قورة',
    lead: 'مشويات فلاحي على الفحم وطواجن في الفخار في قلب حدائق أكتوبر — في <b>' + esc(ADDRESS) + '</b>، وبنوصّل لـ ' + areas.length + ' منطقة حواليك.',
    body:
      '<section><h2>الأكثر طلبًا عند أبو قورة</h2>' + dishes(popular.slice(0, 8)) + '<p><a href="/menu">المنيو كامل بالأسعار ←</a></p></section>' +
      '<section><h2>بنقدّم إيه؟</h2><div class="card"><p><b>مشويات اللحوم على الفحم:</b> ' + byCat('grill').map((i) => esc(i.ar)).join('، ') + ' — <a href="/grills">أسعار المشويات</a>.</p>' +
      '<p><b>الفراخ:</b> ' + byCat('cgrill', 'chicken', 'shawaya').map((i) => esc(i.ar)).join('، ') + '.</p>' +
      '<p><b>طواجن وفتة:</b> ' + byCat('tagine').slice(0, 6).map((i) => esc(i.ar)).join('، ') + ' وغيرها — <a href="/tagines">كل الطواجن</a>.</p>' +
      '<p><b>للعزومات:</b> ' + SAWANI0.length + ' صينية تكفي من ' + Math.min(...SAWANI0.map((t) => t.ppl)) + ' لحد ' + Math.max(...SAWANI0.map((t) => t.ppl)) + ' أفراد — <a href="/trays">الصواني وأسعارها</a>.</p>' +
      '<p><b>وكمان:</b> محشي، شوربة، رز، سلطات، ساندويتشات ووجبات.</p></div></section>' +
      '<section><h2>العنوان والتوصيل</h2><div class="card"><p>📍 <b>' + esc(ADDRESS) + '</b> — <a href="' + MAP + '" target="_blank" rel="noopener">افتح على الخريطة</a></p>' +
      '<p>🛵 التوصيل لأقرب الكمبوندات (' + near.slice(0, 10).map((a) => esc(a.ar)).join('، ') + '…) بـ ' + egp(Math.min(...fees)) + ' في حوالي 40 دقيقة، وبنوصّل كمان لـ 6 أكتوبر والشيخ زايد وحدائق الأهرام. <a href="/delivery">كل المناطق والأسعار</a>.</p>' +
      '<p>📞 للطلب: <a href="tel:' + PHONE + '">' + PHONE + '</a></p>' +
      '<iframe class="map" src="' + MAP_EMBED + '" loading="lazy" title="موقع كبابجي أبو قورة على الخريطة" referrerpolicy="no-referrer-when-downgrade"></iframe></div></section>' +
      faqHtml(faq),
    ld: [faqLd(faq, 'kababgy-hadayek-october')],
  });
}

// ---- منيو أبو قورة بالأسعار
if (slug === 'menu') {
  const sections = CATS.map((c) => [c, byCat(c.id)]).filter(([, l]) => l.length);
  return page('menu', {
    crumb: 'منيو أبو قورة',
    title: 'منيو أبو قورة بالأسعار — كبابجي أبو قورة حدائق أكتوبر',
    desc: 'منيو كبابجي أبو قورة كامل بالأسعار والصور: مشويات كباب وكفتة وطرب، فراخ شواية ومندي، حمام وبط، طواجن، فتة، محشي، شوربة، رز، سلطات وصواني عزومات. حدائق أكتوبر — ' + PHONE + '.',
    h1: 'منيو أبو قورة بالأسعار',
    lead: 'كل أصناف كبابجي أبو قورة في حدائق أكتوبر بالأسعار والأحجام — ' + ITEMS0.filter(priced).length + ' صنف و' + SAWANI0.length + ' صينية. الأسعار بالجنيه المصري.',
    body:
      '<p class="muted">' + sections.map(([c]) => '<a href="#' + c.id + '">' + esc(c.ar) + '</a>').join(' · ') + ' · <a href="#trays">الصواني</a></p>' +
      sections.map(([c, l]) => '<section id="' + c.id + '"><h2>' + esc(c.ar) + '</h2>' + (c.note ? '<p class="muted">' + esc(c.note.ar) + '</p>' : '') + dishes(l) + '</section>').join('') +
      '<section id="trays"><h2>صواني العزومات</h2>' + '<ul class="dishes">' + SAWANI0.map(tray).join('') + '</ul></section>',
    ld: [{ '@type': 'Menu', '@id': SITE + '/menu#menu', name: 'منيو كبابجي أبو قورة', inLanguage: 'ar', hasMenuSection: sections.map(([c, l]) => menuSection(c, l)) }],
  });
}

// ---- المشويات
if (slug === 'grills') {
  const groups = ['grill', 'cgrill', 'chicken', 'shawaya', 'mandi', 'pigeon'].map((id) => [cat(id), byCat(id)]).filter(([c, l]) => c && l.length);
  const kebab = byCat('grill').find((i) => /كباب/.test(i.ar));
  const faq = [
    ['سعر كيلو الكباب عند أبو قورة كام؟', kebab ? kebab.ar + ': ' + (kebab.v ? kebab.v.map((v) => v.ar + ' ' + egp(v.p)).join('، ') : egp(kebab.p)) + '.' : 'الأسعار في الجدول فوق.'],
    ['المشويات بتيجي مع إيه؟', (cat('grill').note && cat('grill').note.ar) || 'طحينة وسلطة وعيش.'],
    ['ينفع أطلب ربع كيلو؟', 'أيوه، أغلب المشويات بالكيلو ونص الكيلو وتلت الكيلو وربع الكيلو.'],
  ];
  return page('grills', {
    crumb: 'مشويات أبو قورة',
    title: 'مشويات حدائق أكتوبر — كباب وكفتة وطرب وفراخ على الفحم | أبو قورة',
    desc: 'أسعار مشويات كبابجي أبو قورة في حدائق أكتوبر: كباب وكفتة ضاني وكندوز وطرب وسجق بالكيلو ونصه وربعه، شيش طاووق وفراخ مشوية وشواية ومندي وحمام. دليفري — ' + PHONE + '.',
    h1: 'مشويات على الفحم في حدائق أكتوبر',
    lead: 'كباب وكفتة وطرب وسجق وفراخ على الفحم عند أبو قورة — بالكيلو ونص الكيلو وتلت الكيلو وربع الكيلو، وبتيجي مع طحينة وسلطة وعيش.',
    body: groups.map(([c, l]) => '<section><h2>' + esc(c.ar) + '</h2>' + (c.note ? '<p class="muted">' + esc(c.note.ar) + '</p>' : '') + dishes(l, true) + '</section>').join('') + faqHtml(faq),
    ld: [faqLd(faq, 'grills'), { '@type': 'Menu', '@id': SITE + '/grills#menu', name: 'مشويات أبو قورة', hasMenuSection: groups.map(([c, l]) => menuSection(c, l)) }],
  });
}

// ---- الصواني
if (slug === 'trays') {
  const cheapest = SAWANI0.reduce((a, t) => (t.p / t.ppl < a.p / a.ppl ? t : a));
  const faq = [
    ['أرخص صينية عند أبو قورة؟', 'صينية ' + cheapest.ar + ' بـ ' + egp(cheapest.p) + ' وتكفي ' + cheapest.ppl + ' — حوالي ' + egp(Math.round(cheapest.p / cheapest.ppl)) + ' للفرد.'],
    ['أكبر صينية تكفي كام؟', (() => { const b = SAWANI0.reduce((a, t) => (t.ppl > a.ppl ? t : a)); return 'صينية ' + b.ar + ' تكفي ' + b.ppl + ' أفراد بـ ' + egp(b.p) + '.'; })()],
    ['ينفع أطلب صينية لعزومة في البيت؟', 'أيوه، اطلبها أونلاين أو اتصل ' + PHONE + '، وبتوصل لحد باب البيت في حدائق أكتوبر وما حولها.'],
  ];
  return page('trays', {
    crumb: 'صواني العزومات',
    title: 'صواني مشويات وعزومات في حدائق أكتوبر — أسعار صواني أبو قورة',
    desc: SAWANI0.length + ' صينية مشويات وعزومات من كبابجي أبو قورة في حدائق أكتوبر، تكفي من ' + Math.min(...SAWANI0.map((t) => t.ppl)) + ' لـ ' + Math.max(...SAWANI0.map((t) => t.ppl)) + ' أفراد: كفتة وفراخ وطرب وممبار ورز وسلطات — بالسعر وسعر الفرد. دليفري ' + PHONE + '.',
    h1: 'صواني العزومات من أبو قورة',
    lead: 'صواني مشويات تكفي العيلة كلها — لكل صينية مكوناتها وعدد الأفراد وسعر الفرد.',
    body: '<ul class="dishes">' + SAWANI0.map(tray).join('') + '</ul>' + faqHtml(faq),
    ld: [faqLd(faq, 'trays')],
  });
}

// ---- الطواجن والفتة
if (slug === 'tagines') {
  const groups = ['tagine', 'fatta'].map((id) => [cat(id), byCat(id)]).filter(([c, l]) => c && l.length);
  return page('tagines', {
    crumb: 'طواجن أبو قورة',
    title: 'طواجن في الفخار في حدائق أكتوبر — طواجن وفتة أبو قورة',
    desc: 'طواجن أبو قورة في الفخار في حدائق أكتوبر: ' + byCat('tagine').slice(0, 6).map((i) => i.ar).join('، ') + ' وغيرها، وفتة وطاسات — بالأسعار. دليفري ' + PHONE + '.',
    h1: 'طواجن في الفخار وفتة',
    lead: 'طواجن أبو قورة بتتعمل في الفخار على الطريقة الفلاحي، ومعاها الفتة والطاسات — كلها بالأسعار.',
    body: groups.map(([c, l]) => '<section><h2>' + esc(c.ar) + '</h2>' + dishes(l, true) + '</section>').join(''),
    ld: [{ '@type': 'Menu', '@id': SITE + '/tagines#menu', name: 'طواجن وفتة أبو قورة', hasMenuSection: groups.map(([c, l]) => menuSection(c, l)) }],
  });
}

// ---- التوصيل
if (slug === 'delivery') {
  const bands = [...new Set(areas.map((a) => a.fee))].sort((a, b) => a - b).map((f) => [f, areas.filter((a) => a.fee === f)]);
  const far = ['أكتوبر', 'الشيخ زايد', 'هرم سيتي', 'مدينة الإنتاج الإعلامي'].map((n) => areas.find((a) => a.ar === n)).filter(Boolean);
  const ahram = areas.filter((a) => /حدائق الأهرام/.test(a.ar));
  const faq = [
    ['أبو قورة بيوصّل حدائق أكتوبر؟', 'أيوه، لـ ' + areas.length + ' منطقة وكمبوند في حدائق أكتوبر وما حولها. أقرب الكمبوندات بـ ' + egp(Math.min(...fees)) + ' في حوالي 40 دقيقة.'],
    ['بيوصّل 6 أكتوبر والشيخ زايد؟', far.map((a) => a.ar + ': ' + fee(a)).join('، ') + '.'],
    ['بيوصّل حدائق الأهرام؟', ahram.length ? 'أيوه: ' + ahram.map((a) => a.ar + ' ' + egp(a.fee)).join('، ') + '.' : 'اتصل ' + PHONE + ' واسأل.'],
    ['منطقتي مش في القايمة؟', 'اتصل ' + PHONE + ' وقولّنا العنوان.'],
  ];
  return page('delivery', {
    crumb: 'مناطق التوصيل',
    title: 'دليفري حدائق أكتوبر — مناطق توصيل أبو قورة وأسعارها',
    desc: 'كبابجي أبو قورة بيوصّل لـ ' + areas.length + ' منطقة في حدائق أكتوبر وما حولها، و6 أكتوبر والشيخ زايد وحدائق الأهرام: رسوم التوصيل من ' + egp(Math.min(...fees)) + ' والوقت لكل منطقة. ' + PHONE + '.',
    h1: 'مناطق التوصيل والأسعار',
    lead: 'من ' + esc(ADDRESS) + ' بنوصّل لـ <b>' + areas.length + ' منطقة</b> — رسوم التوصيل من ' + egp(Math.min(...fees)) + ' لـ ' + egp(Math.max(...fees)) + ' حسب المسافة.',
    body: '<table><thead><tr><th>المنطقة</th><th>التوصيل</th><th>الوقت تقريبًا</th></tr></thead><tbody>' +
      bands.map(([, l]) => l.map((a) => '<tr><td>' + esc(a.ar) + ' <small class="muted" lang="en">' + esc(a.en) + '</small></td><td>' + egp(a.fee) + '</td><td>' + a.eta + ' دقيقة</td></tr>').join('')).join('') +
      '</tbody></table>' + faqHtml(faq),
    ld: [faqLd(faq, 'delivery'), { '@type': 'Service', '@id': SITE + '/delivery#service', serviceType: 'توصيل أكل', provider: { '@id': SITE + '/#restaurant' }, areaServed: areas.map((a) => ({ '@type': 'Place', name: a.ar, alternateName: a.en })) }],
  });
}

return null;
}
