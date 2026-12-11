# Muz Spend Analyser

A private spending analyser that runs entirely in your browser. Upload bank statement PDFs to get spending by category, trips, recurring payments, and charts.

**Open the app:** https://muz4x4.github.io/muz-spend-analyser/

On iPhone or iPad, open the link in Safari, then choose Share → **Add to Home Screen**. It then works like an app, including offline.

## What it does

- Reads ING statement PDFs, quarterly and interim. Other banks with a similar layout may also work.
- Checks every row against the running balance, so a misread statement is rejected rather than imported.
- A quarterly statement replaces interim transactions for the same dates and keeps your edits.
- Two-level categories (group and category) from a categories file you import, or a basic starter set.
- Can import a spreadsheet of past transactions with their categories and trips, which is matched to statement transactions.
- Only flags problems: unknown payees (largest first) and guesses. Small unknown spending on a trip goes to "Trip – other"; items over $300 are flagged.
- Transactions can be in a category and on a trip at once (for example, fuel on a trip).
- One-offs count in totals but are left out of averages and charts.
- Optional "ask Claude" helper: copy the unknown payees to a Claude chat yourself and paste the answers back. The app itself sends nothing.
- Share mode (eye button) hides all dollar amounts and shows percentages.
- Excludes transfers between your own accounts from spending. Detects recurring payments and keeps a log of statements, with gap warnings.

## Categories file

A JSON file with `categories`, `rules` (regex on payee or description, optional condition), `fallback`, `trips`, `trip_tagging`, `rollups` and `oneoff_rules`. Settings → Export categories file gives the current version, including your choices. Your personal file is imported on your device and stored encrypted. It is never part of this public repo.

## Spreadsheet format

CSV with the columns `date, account, amount, description, category_id, trip_id`. Rows are matched to statement transactions by account, amount and date (±3 days).

## Privacy and security model

- All processing happens on your device. No data is uploaded anywhere, and the app makes no network requests apart from loading itself.
- PDFs are read and then discarded. Only the extracted transactions are kept.
- Stored data is encrypted with AES-256-GCM (Web Crypto). The key is protected by your passphrase (PBKDF2, 600,000 iterations), and optionally by Face ID or Touch ID. Backup files are encrypted too.
- This protects your data against someone who gets the stored files or a backup but not the passphrase. It does not protect against malware or a keylogger on an unlocked device.
- If you forget your passphrase, the data cannot be recovered. Export encrypted backups from Settings.

## Disclaimer

A personal project by muz4x4, provided as-is with no warranty. It is not financial, tax, or accounting advice. Check figures against your bank statements.

## Licence

MIT. See [LICENSE](LICENSE). Includes [pdf.js](https://github.com/mozilla/pdf.js) (Apache 2.0, see `vendor/pdfjs/LICENSE`).
