// Only runs when no file matches the address. Every file keeps its exact address (html_handling "none" in wrangler.jsonc),
// so nothing redirects:
//   "/"                     → index.html (the ordering site)
//   "/menu", "/trays" …     → menu.html, trays.html … (the search pages made by npm run seo:gen); "/menu/" → 301 "/menu"
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/') return env.ASSETS.fetch(new Request(new URL('/index.html', url), request));
    const m = url.pathname.match(/^\/([a-z0-9-]+)(\/?)$/);
    if (m) {
      const page = await env.ASSETS.fetch(new Request(new URL('/' + m[1] + '.html', url), request));
      if (page.status === 200) return m[2] ? Response.redirect(url.origin + '/' + m[1] + url.search, 301) : page;
    }
    return env.ASSETS.fetch(request);
  },
};
