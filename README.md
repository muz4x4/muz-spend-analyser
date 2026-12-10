# Muz Spend Analyser

A private spending analyser that runs entirely in your browser. Upload bank statement PDFs to get spending by category, trips, recurring payments, and charts.

**Open the app:** https://muz4x4.github.io/muz-spend-analyser/

On iPhone or iPad, open the link in Safari, then choose Share → **Add to Home Screen**. It then works like an app, including offline.

## What it does

- Reads ING statement PDFs (Orange Everyday, Savings Maximiser). Other banks with a similar layout may also work.
- Checks every row against the running balance, so a misread statement is rejected rather than imported.
- Categorises spending automatically, asks you about unknown merchants, and remembers your answers.
- Excludes transfers between your own accounts from spending.
- Detects trips, subscriptions and other regular payments.
- Keeps a log of statements loaded, warns about gaps, and ignores duplicates.

## Privacy

- All processing happens on your device. No data is uploaded anywhere, and the app makes no network requests apart from loading itself.
- PDFs are read and then discarded. Only the extracted transactions are kept.
- Stored data is encrypted (AES-256) with a key protected by your passphrase, and optionally by Face ID or Touch ID.
- If you forget your passphrase, the data cannot be recovered. Export encrypted backups from Settings.

## Disclaimer

A personal project by muz4x4, provided as-is with no warranty. It is not financial, tax, or accounting advice. Check figures against your bank statements.

## Licence

MIT. See [LICENSE](LICENSE). Includes [pdf.js](https://github.com/mozilla/pdf.js) (Apache 2.0, see `vendor/pdfjs/LICENSE`).
