// Only runs when no file matches the address: "/" (the home page) gets index.html, like the old host.
// Every file keeps its exact address (html_handling "none" in wrangler.jsonc), so nothing redirects.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/') return env.ASSETS.fetch(new Request(new URL('/index.html', url), request));
    return env.ASSETS.fetch(request);
  },
};
