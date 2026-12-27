// Runs when no file matches the address. Every file keeps its exact address (html_handling "none" in wrangler.jsonc),
// so nothing redirects:
//   "/"                  → index.html (the ordering site)
//   "/menu", "/trays" …  → menu.html, trays.html … (the search pages made by npm run seo:gen); "/menu/" → 301 "/menu"
//   "/admin"             → admin.html, the staff dashboard (it shows nothing without the password)
//   "/api/…", "/store.js", "/u/…" → panel.js (orders, visits, shop controls, menu edits, uploaded photos)
// Once the owner has edited the menu, "/", the search pages, llms.txt and sitemap.xml are built again from it here,
// so Google sees the same prices as customers. If that fails, the published files are served.
import { panel, liveMenu, Panel, Vault } from './panel.js';
import { SLUGS, buildPage } from './pages.js';
import { buildSeo } from './seo.js';
export { Panel, Vault };

const HTML = 'text/html; charset=utf-8', TYPES = { '/llms.txt': 'text/plain; charset=utf-8', '/sitemap.xml': 'application/xml' };
async function edited(request, env, url) {
  const p = url.pathname, slug = p.slice(1);
  if (!['GET', 'HEAD'].includes(request.method) || (p !== '/' && !TYPES[p] && !SLUGS.includes(slug))) return null;
  try {
    const m = await liveMenu(env);
    if (!m) return null;
    if (!m.made[p]) {
      if (SLUGS.includes(slug)) m.made[p] = buildPage(slug, m.data);
      else {
        const seo = buildSeo(m.data);
        m.made[p] = p === '/llms.txt' ? seo.llms() : p === '/sitemap.xml' ? seo.sitemap() : seo.home(await (await env.ASSETS.fetch(new URL('/index.html', url))).text());
      }
    }
    return new Response(request.method === 'HEAD' ? null : m.made[p], { headers: { 'content-type': TYPES[p] || HTML, 'cache-control': 'public, max-age=0, must-revalidate' } });
  } catch (e) { console.error('edited page', p, String(e)); return null; }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const api = await panel(request, env, url, ctx);
    if (api) return api;
    const now = await edited(request, env, url);
    if (now) return now;
    if (url.pathname === '/') return env.ASSETS.fetch(new Request(new URL('/index.html', url), request));
    const m = url.pathname.match(/^\/([a-z0-9-]+)(\/?)$/);
    if (m) {
      const page = await env.ASSETS.fetch(new Request(new URL('/' + m[1] + '.html', url), request));
      if (page.status === 200 && m[1] === 'admin') {
        const r = new Response(page.body, page);
        for (const [k, v] of [['x-robots-tag', 'noindex, nofollow'], ['x-frame-options', 'DENY'], ['referrer-policy', 'no-referrer'], ['cache-control', 'no-store']]) r.headers.set(k, v);
        return r;
      }
      if (page.status === 200) return m[2] ? Response.redirect(url.origin + '/' + m[1] + url.search, 301) : page;
    }
    return env.ASSETS.fetch(request);
  },
  async scheduled(_event, env) {
    await env.PANEL.get(env.PANEL.idFromName('main')).hourly();
  },
};
