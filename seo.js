// What Google and AI assistants read about aboqoura.com: the home page's structured data and footer text, llms.txt and sitemap.xml.
// Used twice: scripts/seo-gen.mjs writes them as files, and worker.js builds them again once the owner has edited the menu.
// Opening hours are included only after the owner has set them in the dashboard: data.js has placeholders.
const SITE = 'https://aboqoura.com';
const PHONE = '17641';
const FACEBOOK = 'https://www.facebook.com/aboqoura';
const MAPS = 'https://www.google.com/maps/search/?api=1&query=Quattro+Mall+El+Montazah+Compound+Hadayek+October';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function buildSeo({ ITEMS0, CATS, AREAS0, SAWANI0, hours }) {
const abs = (path) => SITE + '/' + path;
const lowest = (it) => (it.v && it.v.length ? Math.min(...it.v.map((v) => v.p)) : it.p);
const priceAr = (it) => (it.v && it.v.length > 1 ? 'من ' : '') + lowest(it) + ' ج.م';
const priceEn = (it) => (it.v && it.v.length > 1 ? 'from ' : '') + 'EGP ' + lowest(it);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const areas = Object.entries(AREAS0).filter(([ar]) => !/^\d+$/.test(ar)); // "1185" is an internal code, not a place
const fees = areas.map(([, a]) => a.fee);
const near = areas.filter(([, a]) => a.eta <= 40);
// The search pages made by pages-gen.mjs (linked from the home page, the sitemap and llms.txt).
const PAGES = [['kababgy-hadayek-october', 'كبابجي حدائق أكتوبر'], ['menu', 'منيو أبو قورة بالأسعار'], ['grills', 'المشويات'], ['trays', 'صواني العزومات'], ['tagines', 'الطواجن والفتة'], ['delivery', 'مناطق التوصيل']];
const popular = ITEMS0.filter((i) => (i.tags || []).some((t) => t === 'pop' || t === 'sig') && lowest(i));

// ---- structured data (schema.org): the restaurant, its full menu with prices and photos, and common questions
const sections = CATS.map((c) => {
  const items = ITEMS0.filter((i) => i.cat === c.id && lowest(i));
  if (!items.length) return null;
  return {
    '@type': 'MenuSection', name: c.ar, alternateName: c.en,
    hasMenuItem: items.map((i) => ({
      '@type': 'MenuItem', name: i.ar, alternateName: i.en,
      ...(i.d ? { description: i.d.ar } : {}),
      ...(i.img ? { image: abs(i.img) } : {}),
      offers: { '@type': 'Offer', price: String(lowest(i)), priceCurrency: 'EGP' },
    })),
  };
}).filter(Boolean);
if (SAWANI0.length) sections.push({
  '@type': 'MenuSection', name: 'صواني العزومات', alternateName: 'Family trays',
  hasMenuItem: SAWANI0.map((t) => ({
    '@type': 'MenuItem', name: 'صينية ' + t.ar, alternateName: t.en + ' tray', description: t.d.ar + ' — تكفي ' + t.ppl + ' أفراد',
    ...(t.img ? { image: abs(t.img) } : {}),
    offers: { '@type': 'Offer', price: String(t.p), priceCurrency: 'EGP' },
  })),
});
const faq = [
  ['فين كبابجي أبو قورة؟', 'في كواترو مول، كمبوند المنتزه، حدائق أكتوبر، الجيزة. للطلب والاستفسار: ' + PHONE + '.'],
  ['هل أبو قورة بيوصّل دليفري في حدائق أكتوبر؟', 'أيوه، بيوصّل لـ ' + areas.length + ' منطقة وكمبوند في حدائق أكتوبر وما حولها، منها ' + near.slice(0, 8).map(([ar]) => ar).join('، ') + '. التوصيل من ' + Math.min(...fees) + ' ج.م.'],
  ['أبو قورة بيقدم إيه؟', 'مشويات لحمة وفراخ على الفحم (كباب، كفتة، طرب، سجق، شيش طاووق)، فراخ شواية ومندي، حمام وبط، طواجن في الفخار، فتة، محشي، شوربة، رز، سلطات، وصواني عزومات تكفي العيلة.'],
  ['رقم كبابجي أبو قورة إيه؟', PHONE + ' — وصفحتهم على فيسبوك: facebook.com/aboqoura'],
];
const ld = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Restaurant', '@id': SITE + '/#restaurant',
      name: 'كبابجي أبو قورة', alternateName: ['Abo Qora Kababgy', 'أبو قورة', 'Abo Qora'],
      description: 'كبابجي ومطعم مشويات مصري في حدائق أكتوبر: كباب وكفتة على الفحم، طواجن في الفخار، فراخ شواية ومندي، محشي وشوربة وصواني عزومات، مع دليفري لحدائق أكتوبر وما حولها.',
      slogan: 'فلاحي على أبوه', url: SITE + '/', telephone: PHONE,
      logo: abs('assets/logo_circle.jpg'), image: [abs('assets/share.jpg'), ...ITEMS0.filter((i) => i.img).slice(0, 6).map((i) => abs(i.img))],
      servesCuisine: ['مصري', 'مشويات', 'كباب', 'Egyptian', 'Grill', 'Kebab'], priceRange: '$$', currenciesAccepted: 'EGP',
      paymentAccepted: 'Cash', acceptsReservations: false,
      address: { '@type': 'PostalAddress', streetAddress: 'كواترو مول، كمبوند المنتزه', addressLocality: 'حدائق أكتوبر', addressRegion: 'الجيزة', addressCountry: 'EG' },
      hasMap: MAPS, sameAs: [FACEBOOK],
      ...(hours ? { openingHoursSpecification: hours.map((h, d) => [h, d]).filter(([h]) => h.open).map(([h, d]) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: 'https://schema.org/' + DAYS[d], opens: h.from, closes: h.to })) } : {}),
      areaServed: areas.map(([ar, a]) => ({ '@type': 'Place', name: ar, alternateName: a.en })),
      hasMenu: { '@type': 'Menu', name: 'منيو كبابجي أبو قورة', url: SITE + '/#menu', inLanguage: 'ar', hasMenuSection: sections },
    },
    { '@type': 'WebSite', '@id': SITE + '/#website', url: SITE + '/', name: 'كبابجي أبو قورة', inLanguage: ['ar', 'en'], publisher: { '@id': SITE + '/#restaurant' } },
    { '@type': 'FAQPage', '@id': SITE + '/#faq', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
  ],
};

const home = (html) => {
// ---- the page: title, description, structured data, and the readable footer block

const TITLE = 'كبابجي أبو قورة — مشويات وكباب وطواجن في حدائق أكتوبر | دليفري';
const DESC = 'كبابجي أبو قورة في كواترو مول، كمبوند المنتزه، حدائق أكتوبر: كباب وكفتة على الفحم، طواجن في الفخار، فراخ شواية ومندي، محشي وشوربة وصواني عزومات. دليفري لـ ' + areas.length + ' منطقة في حدائق أكتوبر وما حولها — ' + PHONE + '.';
const OG = 'مشويات فلاحي على الفحم وطواجن وصواني عزومات في حدائق أكتوبر — دليفري ' + PHONE + '.';
const set = (re, value, what) => { if (!re.test(html)) throw new Error('not found in the page: ' + what); html = html.replace(re, () => value); };
set(/<title>[^<]*<\/title>/, '<title>' + esc(TITLE) + '</title>', 'title');
// The page's language switch sets the tab title too (applyLang): same title, in Arabic or English.
const TITLE_EN = 'Abo Qora Kababgy — Grills, Kebab & Tagines in October Gardens | Delivery';
set(/document\.title=tr\('[^']*','[^']*'\);/, "document.title=tr('" + TITLE.replace(/'/g, "\\'") + "','" + TITLE_EN.replace(/'/g, "\\'") + "');", 'title in applyLang');
set(/<meta name="description" content="[^"]*">/, '<meta name="description" content="' + esc(DESC) + '">', 'description');
for (const k of ['og:title', 'og:image:alt']) set(new RegExp('<meta property="' + k + '" content="[^"]*">'), '<meta property="' + k + '" content="' + esc(TITLE) + '">', k);
set(/<meta name="twitter:title" content="[^"]*">/, '<meta name="twitter:title" content="' + esc(TITLE) + '">', 'twitter:title');
for (const k of ['og:description']) set(new RegExp('<meta property="' + k + '" content="[^"]*">'), '<meta property="' + k + '" content="' + esc(OG) + '">', k);
set(/<meta name="twitter:description" content="[^"]*">/, '<meta name="twitter:description" content="' + esc(OG) + '">', 'twitter:description');
if (!html.includes('name="geo.region"')) html = html.replace('<meta property="og:locale" content="ar_EG">', '<meta property="og:locale" content="ar_EG">\n<meta name="geo.region" content="EG-GZ">\n<meta name="geo.placename" content="حدائق أكتوبر، الجيزة">');
set(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '<script type="application/ld+json">' + JSON.stringify(ld).replace(/</g, '\\u003c') + '</script>', 'structured data');

const about = '<!--seo:about-->\n<section class="seo-about" lang="ar"><div class="wrap">' +
  '<h2>كبابجي أبو قورة في حدائق أكتوبر</h2>' +
  '<p>أبو قورة كبابجي ومطعم مشويات مصري في <b>كواترو مول، كمبوند المنتزه، حدائق أكتوبر</b>. كباب وكفتة وطرب وسجق على الفحم، فراخ شواية ومندي، حمام وبط، طواجن في الفخار، فتة ومحشي وشوربة، وصواني عزومات تكفي العيلة كلها. اطلب من الموقع أو كلّمنا على <a href="tel:' + PHONE + '">' + PHONE + '</a>.</p>' +
  '<h3>الأكثر طلبًا</h3><ul class="seo-pop">' + popular.slice(0, 12).map((i) => '<li>' + esc(i.ar) + ' — ' + esc(priceAr(i)) + '</li>').join('') + '</ul>' +
  '<p class="seo-links">' + PAGES.map(([s, l]) => '<a href="/' + s + '">' + l + '</a>').join(' · ') + '</p>' +
  '<h3>بنوصّل دليفري لـ ' + areas.length + ' منطقة</h3><p class="seo-areas">' + areas.map(([ar]) => esc(ar)).join(' · ') + '</p>' +
  '<p class="seo-en" lang="en">Abo Qora Kababgy — Egyptian charcoal grill, clay-pot tagines and family trays at Quattro Mall, El Montazah Compound, Hadayek October (October Gardens), Giza. Delivery across ' + areas.length + ' areas of October Gardens and nearby. Call ' + PHONE + '.</p>' +
  '</div></section>\n<!--/seo:about-->';
if (html.includes('<!--seo:about-->')) html = html.replace(/<!--seo:about-->[\s\S]*?<!--\/seo:about-->/, () => about);
else set(/<footer class="site">/, about + '\n<footer class="site">', 'footer');
if (!html.includes('.seo-about{')) set(/<\/style>/, '.seo-about{background:var(--paper);border-top:1px solid var(--line);padding:28px 0;color:var(--muted);font-size:14px;line-height:1.8}.seo-about h2{color:var(--brown);font-size:20px;margin:0 0 8px}.seo-about h3{color:var(--brown2);font-size:15px;margin:14px 0 6px}.seo-about ul{margin:0;padding-inline-start:18px;columns:2}.seo-about .seo-areas{font-size:13px}.seo-about .seo-links{font-weight:700}.seo-about .seo-en{direction:ltr;text-align:left;font-size:13px;margin-top:12px}\n</style>', 'style');
return html;

};

const llms = () => {
// ---- llms.txt: plain facts for AI assistants (ChatGPT, Gemini, Claude, Perplexity…)
const lines = [
  '# كبابجي أبو قورة (Abo Qora Kababgy)', '',
  '> Egyptian kababgy and charcoal-grill restaurant in Hadayek October (October Gardens), Giza, Egypt: kebab and kofta on charcoal, clay-pot tagines, rotisserie and mandi chicken, pigeon and duck, mahshi, soups and family trays, with delivery across October Gardens.', '',
  '- Address: Quattro Mall, El Montazah Compound, Hadayek October, Giza (كواترو مول، كمبوند المنتزه، حدائق أكتوبر، الجيزة). Map: ' + MAPS,
  '- Phone (orders and questions): ' + PHONE,
  '- Website: ' + SITE + '/ (Arabic menu with photos and prices) · Facebook: ' + FACEBOOK,
  ...(hours ? ['- Opening hours: ' + hours.map((h, d) => DAYS[d] + ' ' + (h.open ? h.from + '–' + h.to : 'closed')).join(', ')] : []),
  '- Prices are in Egyptian pounds (EGP). Payment: cash on delivery. Order on the site (it sends the order on WhatsApp) or call 17641.', '',
  '## Pages', '', ...PAGES.map(([s, l]) => '- [' + l + '](' + SITE + '/' + s + ')'), '',
  '## Delivery areas (' + areas.length + ')', '',
  'Delivery fee from EGP ' + Math.min(...fees) + ' (nearby compounds, about 40 minutes) to EGP ' + Math.max(...fees) + ' (farther areas).', '',
  ...areas.map(([ar, a]) => '- ' + a.en + ' (' + ar + '): EGP ' + a.fee + ', about ' + a.eta + ' min'), '',
  '## Menu', '',
  ...CATS.flatMap((c) => {
    const items = ITEMS0.filter((i) => i.cat === c.id && lowest(i));
    return items.length ? ['### ' + c.en + ' (' + c.ar + ')', '', ...items.map((i) => '- ' + i.en + ' (' + i.ar + '): ' + priceEn(i) + (i.d ? ' — ' + i.d.en : '')), ''] : [];
  }),
  ...(SAWANI0.length ? ['### Family trays (صواني العزومات)', '', ...SAWANI0.map((t) => '- ' + t.en + ' (' + t.ar + '), serves ' + t.ppl + ': EGP ' + t.p + ' — ' + t.d.en), ''] : []),
];
return lines.join('\n');

};

const sitemap = () => {
// The pages, and the dish photos for image search
const imgs = [...new Map(ITEMS0.filter((i) => i.img).map((i) => [i.img, i])).values()];
return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n  <url><loc>' + SITE + '/</loc>\n' +
  imgs.map((i) => '    <image:image><image:loc>' + esc(abs(i.img)) + '</image:loc></image:image>').join('\n') + '\n  </url>\n' +
  PAGES.map(([s]) => '  <url><loc>' + SITE + '/' + s + '</loc></url>').join('\n') + '\n</urlset>\n';
};
return { home, llms, sitemap, count: sections.length + ' menu sections, ' + areas.length + ' delivery areas, ' + faq.length + ' questions' };
}
