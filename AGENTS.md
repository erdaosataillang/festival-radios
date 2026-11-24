# Product wording

- In user-facing apps, pages, documents, and other deliverables, describe storage as 「サーバー」 or 「データベースサーバー」. Do not display the infrastructure vendor name Firebase in product copy.
- Keep required SDK package names, API identifiers, and configuration values intact.
- Use 「裏方アカウント」 for the shared account name.
- Use the shared `urakata-account` component and `assets/account-header.css` in the upper right of every app. Display the account's registered profile image when available and the common person icon otherwise.
- Use [Astryx](https://github.com/meta/astryx) as the app UI design baseline. Use the official Neutral theme tokens and the shared `assets/astryx-ui.css` styles for native HTML controls. Preserve the official site photos, logo, and printed document templates.

# Hosting releases

- `app.urakatabu.com` is a shared hosting site: every release replaces the whole site. Never deploy an LMC-only or otherwise partial directory to `urakata-app-portal`.
- Use this repository's current `main`, retain all entries in `hosting-apps.json`, and run `node scripts/prepare-pages.mjs` before deploying with `firebase.json`.
- `scripts/verify-hosting.mjs` must run before every portal deployment, including prepared releases. Do not bypass it to resolve a missing-app error; restore the missing sources instead.
- Commit and push app additions and fixes to `origin/main` before declaring a release complete. Local-only changes disappear on the next clean deployment.
