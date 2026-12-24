// Runs when no file matches the address. Every file keeps its exact address (html_handling "none" in wrangler.jsonc),
// so nothing redirects:
//   "/"                  → index.html (the ordering site)
//   "/menu", "/trays" …  → menu.html, trays.html … (the search pages made by npm run seo:gen); "/menu/" → 301 "/menu"
//   "/admin"             → admin.html, the staff dashboard (it shows nothing without the password)
//   "/api/…", "/store.js" → panel.js (orders, visits, shop controls)
import { panel, Panel } from './panel.js';
export { Panel };

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const api = await panel(request, env, url, ctx);
    if (api) return api;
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
