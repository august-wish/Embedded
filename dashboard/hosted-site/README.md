# Hosted Smart Cane caregiver Site

Dashboard owner: **Boom Udomchok (GitHub: [@Boomudm](https://github.com/Boomudm))**.

This is the source of the React caregiver website hosted at `https://smart-cane-care.stripylapel2.chatgpt.site/`. It is included in Udomchok's `dashboard/` lane so the team can review and archive the UI and its D1-backed API. The hosted Site uses its own deployment repository; a commit here does not deploy the website.

The Site has a one-time account claim at `/setup` while owner-private. That page uses the existing platform identity only to migrate the current caregiver and recipient links. The user chooses a password there. After the account exists, the Site can be opened to visitors and its own email/password login protects `/app` and caregiver APIs. There is no public registration. Password hashes and opaque session hashes are stored in D1 via `drizzle/0003_local_auth.sql`.

Gateway writes require the separately configured `GATEWAY_WRITE_TOKEN` runtime secret in `Authorization: Bearer <token>`. No token or password is in this folder. The Gateway owner must agree on this auth header under D-04 before using the hosted API.

Build and check locally:

```sh
npm ci
npm run build
npm test
```

`dist/login.html`, `dist/setup.html`, `dist/styles.css`, and `dist/assets/` are source assets. Other `dist/` files are generated. The separate `dashboard/` app is the checkpoint mock viewer; it does not automatically read this hosted Site's D1 database.

## Vercel frontend

`vercel.json` builds and serves the same React dashboard and login page on Vercel. Its allowlisted `api/proxy.js` forwards caregiver API and login requests to the existing Sites Worker, so the current D1 accounts, sessions, and telemetry remain in that Cloudflare database. The browser receives a host-only session cookie for the Vercel domain. Vercel does not host D1 or accept Gateway telemetry writes; the Gateway continues to use the Sites Worker endpoint. No private token is stored in Vercel or the frontend. This Vercel deployment depends on the existing Site remaining live.

Production URL: `https://smart-cane-care.vercel.app/`. The Vercel project is linked locally under `boomudms-projects/smart-cane-care`. Deploy from this directory with `npx vercel deploy --prod`; the GitHub integration is not connected, so pushing this repository alone does not update Vercel. Keep `.env.local` and `.vercel/` out of Git.

For presentations, Vercel can also accept a separate read-only demo login. Its email, scrypt password verifier, and session signing secret live only in the Vercel production environment as `SMARTCANE_DEMO_EMAIL`, `SMARTCANE_DEMO_PASSWORD_VERIFIER`, and `SMARTCANE_DEMO_SESSION_SECRET`. The demo session lasts one day, returns only Somchai's public Firebase mock feed, and cannot read or change D1 caregiver data. The existing Site login is unchanged. Rotate or remove the demo variables after the presentation, then redeploy Vercel.

## Web sensor AI

Run `npm run train:mock-ai` to train and export the browser model from the synthetic dataset described in `mock-data/README.md`. The Overview's Web sensor AI card classifies four cane-motion patterns from six `tilt_deg` readings sampled by the five-second dashboard poll. Each sample needs a distinct, increasing Node `seq`; gaps are allowed because Firebase exposes only the latest record and the Node may produce several records between dashboard polls. An unchanged poll is ignored, and a gap over 20 seconds between accepted readings resets the window. The model was trained on five-second synthetic samples and tested only against generated examples, so its score is uncalibrated and irregular real sampling is not validated.

**Web AI decision (issue #2):** In live mode for Somchai, `possible_cane_drop` with a model score **≥ 0.90** automatically raises a visible **Check cane** warning in the Overview safety summary and banner, increments the alert count, and adds a card to Emergency alerts. The card identifies the Node and `seq` and stays until acknowledged in that browser, including after a refresh; a pending check older than 24 hours expires. A continuing drop pattern does not reopen an acknowledged alert; a non-drop classification rearms the decision for a later event. This is an experimental cane-motion check, not a confirmed fall. It sends no Discord message and creates no Cloud event. Device AI results, if received through the Cloud API, remain in a separate card. This is not evidence that on-device AI or real-world fall detection works.
