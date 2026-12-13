# Abo Qora — demo site

Published copy of the clickable prototype for **Abo Qora Kababgy**, served by Cloudflare at **aboqoura.com**
(Worker `aboqoura`, static files only). Every push to `main` deploys it (`.github/workflows/deploy.yml`,
repository secret `CLOUDFLARE_API_TOKEN`).

- `index.html`: the ordering site

Demo mode: payments and WhatsApp messages are simulated, and data stays in the visitor's browser.
Live mode (`LIVE.wa` set in `data.js`): every order opens WhatsApp to the restaurant with the order written out; cash only.

> Don't edit this repo directly. It's generated from the private `abo-qora` repo by `npm run publish:site`
> (its `deploy/site/` folder holds this README, `wrangler.jsonc`, `.assetsignore` and the workflow).
