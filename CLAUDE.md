# Muz Spend Analyser

Reads bank statements (PDF or CSV) and analyses spending, entirely in the browser. Plain HTML, CSS and JavaScript modules, no build step, hosted on GitHub Pages from `main`. A merge to `main` is a release.

## Commands
- Syntax check: `for f in js/*.js sw.js; do node --check "$f"; done`
- Tests: `node tests/check.mjs`, then `cd tests && npm install && npx playwright install chromium webkit && npx playwright test`. GitHub runs them on every pull request.
- Every fix or feature that touches saved data, backups, the lock or masking gets a test. Never weaken or delete a test to make it pass: tell Muz why it fails.
- Say what you checked and what still needs a real statement or device. Muz tests with real statements himself; never ask him to paste one.

## Every release
1. Set the same new version in `VERSION` in both `js/app.js` and `sw.js`. If `sw.js` is missed, installed copies never update.
2. Add any new file to `ASSETS` in `sw.js`, or the app breaks offline.
3. Update `js/help.js` and `README.md` if anything the user sees, or any privacy claim, has changed.
4. Work on a `release-vX.Y.Z` branch and open a pull request. Muz merges it once the Tests check is green.

## Privacy rules
- Nothing leaves the device, with one exception that Muz approved on 31 December 2026: encrypted files in the user's own Google Drive (`js/google.js`, `js/drive.js`, `js/sync.js`), off until they connect it. The Content Security Policy in `index.html` allows only `https://www.googleapis.com` for this. Never loosen it further, and never add analytics, remote fonts, a CDN or an API call. Libraries go in `vendor/`.
- The only ways out are ones the user starts: Search the web, copying a request for their own AI chat, and files they export. Ask Muz before adding another.
- AI requests must never include real names, account numbers, balances or payments to people. If you touch the masking in `js/formats.js`, test it with made-up names, addresses, card numbers and amounts.
- Treat pasted AI replies and imported files as untrusted data: validate every field, escape it on screen, never run it.
- This repo is public. Never commit statements, transactions, backups or a personal categories file. Use obviously fake data in demos, tests and screenshots. No real person's name goes in the app, code, help, commits or pull requests.

## Data rules
- Google Drive: permission `drive.file` only. The `drive` record (sign-in and backup key) is encrypted with the data key, belongs to the device, and never goes in a backup. An old backup is binned only after the new one is confirmed. The `pass` record is readable while locked, so it holds only two times, never the sign-in or an email address.
- Syncing: every kind of saved data goes through `takeApart` and `putTogether` in `js/sync-rules.js`. Give a new kind its own rule there and a place in the random three-device test. If older versions couldn't join it, raise `FORMAT` in `js/sync.js`, so they stop and ask to be updated. A change to how files replace each other when loading needs the same change in `rowsShown`. Data and the `sync` record are saved in one go when another device's changes are joined.
- Losing the passphrase means losing the data, so be very careful in `js/store.js`. Existing vaults and old backups must still open after any change.
- If saved data can't be read, stop and say so (`cantOpen` in `js/app.js`). Never treat it as a new, empty app, and never save over it.
- Changing the shape of saved data means raising `SCHEMA` and extending `migrate()` in `js/app.js`.
- A statement is saved only if it passes the balance check. Never weaken that check to make a file load.
- Never count money twice: overlapping files, transfers between own accounts, and card repayments are all handled in code. Check these after any change to importing.

## Gotchas
- Never rename this repo. It changes the app's web address, and data in installed copies does not move with it.
- The app updates itself. Any new screen or feature that holds unsaved work must be added to `updateHeld` in `js/app.js`, or a new version could take over and lose it.
- All of Muz's apps share the `muz4x4.github.io` browser storage, so code in another app can reach this app's stored files. Treat the passphrase lock as the real protection.
- Keep the `muz-spend` prefix on databases and caches, and never clear storage you did not create.

## Working with Muz
- Australian English. Short, direct answers with numbered points.
- Say plainly when something is untested or a bad idea.
