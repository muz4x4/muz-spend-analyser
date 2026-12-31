# Muz Spend Analyser

A private spending analyser that runs entirely in your browser. Upload bank statement PDFs or CSV transaction downloads to get spending by category, trips, recurring payments, and charts.

**Open the app:** https://muz4x4.github.io/muz-spend-analyser/

On iPhone or iPad, open the link in Safari, then choose Share → **Add to Home Screen**. It then works like an app, including offline.

## What it does

- Reads ING statement PDFs, quarterly and interim. Other banks with a similar layout may also work.
- Other banks, credit cards and new layouts: when a statement isn't recognised, **Set up with your AI** copies a masked sample (names, payees and account numbers hidden, amounts made up) and a request for an AI chat. The AI's reply is a short layout description (column headings, date and amount style), checked field by field and never run as code. The file is read with it and loaded only if it passes the balance check; the layout is saved (encrypted, in backups, listed in Settings → File layouts) and used for similar files. Several unrecognised statements chosen at once wait on a list grouped by bank (a guess from the statement heading) and are set up one bank at a time; after each layout is saved every waiting file is tried with it, so a bank's other statements load by themselves. A bank can be skipped for later. Waiting files are held in memory only while the app is open. During setup, the categories step waits until every statement is loaded or skipped. When a bank changes its layout, the new layout is saved alongside the old one (named with the month it starts) and every file is tried with all of them, so statements can be loaded in any order.
- Credit cards: card statements (set up once with AI) load as their own 💳 account. Purchases are spending; repayments from the bank account are paired with payments received on the card (same amount, within 5 days) and counted as transfers, so nothing is counted twice. Interest and fees go to Card interest & fees. A repayment split across two bank payments (within 5 days, adding up exactly) is paired too. A repayment to a card whose statement covers that date but that matches nothing on it still counts as a transfer, flagged to check in Review. A repayment to a card whose statement isn't loaded goes to Credit card repayment (no details). Shared cards with a section per cardholder (or a cardholder column in CSV) get a filter button for each cardholder, which can be named. Card statements without running balances are checked as opening balance + transactions = closing balance.
- Reads CSV transaction downloads: ING's transaction log is recognised automatically and converted to the same form as the PDFs; other banks' CSVs are set up once by matching columns (date, description, amount or debit/credit, balance) with a live preview, and the layout is remembered. Every file is checked before anything is saved: PDFs and CSVs must pass the balance check, and files that aren't bank statements (bills, reports, scans or photos, credit card statements) are recognised and left out, with a clear result for each file. PDF statements are the official record: CSV rows on dates a PDF covers are skipped, and a PDF loaded later replaces CSV rows for its dates. Overlapping downloads aren't counted twice.
- Checks every row against the running balance, so a misread statement is rejected rather than imported.
- A quarterly statement replaces interim transactions for the same dates and keeps your edits.
- Two-level categories (group and category) from a categories file you import, or a basic starter set.
- Can import a spreadsheet of past transactions with their categories and trips, which is matched to statement transactions.
- Best guesses instead of blanks: an unknown payee gets a guess from its name (a built-in list of shop words) or from the AI reply, with a confidence. Guesses count in totals and wait in Review for Keep or Change; "Keep all high-confidence" does the sure ones in one tap.
- Trips found by distance: town names on card purchases are matched offline to a list of Australian places. Spending 100 km or more from home on 2+ days is suggested as a trip (stops in a row are one trip). Nothing is tagged until you say OK. Bills, transfers, regular payees and online shops are never tagged to a trip; fuel, meals and groceries at the destination are, as is the drive there and back.
- Only flags problems: unknown payees (largest first) and guesses. Small unknown spending on a trip goes to "Trip – other"; items over $300 are flagged.
- Transactions can be in a category and on a trip at once (for example, fuel on a trip).
- One-offs count in totals but are left out of averages and charts.
- Transfers between your own accounts at different banks (same amount out of one and into another within 3 days, both described as a transfer) count as transfers, not spending and income.
- AI is your own: the app has no AI built in and never contacts one. You paste the app's request into **your own AI chat** (e.g. free Google Gemini) and paste the reply back; only the result (category matches, or a layout description) is loaded.
- PDF layouts also read dates like "March 1" (year from the statement period) and skip opening/closing balance lines inside the table even when they start with a date.
- Passphrase setup: a plain explanation (a new passphrase just for this app, not a bank or email password), a "Suggest one for me" button that picks 4 random everyday words on the device, a strength hint, the passphrase shown to write down (memory only), and a clear "I've written it down" box. Tips about saving it, installing the app and finding downloaded statements are shown for the device in use (iPhone/iPad, Android, Windows, Mac), detected on the device, with the others one tap away.
- Backups: choose "My app passphrase" (recommended; checked against the app's key so a typo can't make a backup nobody can open) or a different passphrase just for that backup (typed twice or suggested). Passphrase fields carry a hidden "Muz Spend Analyser" username so password managers save and offer the passphrase under the app's name, not only the web address.
- Help before setup: the welcome, passphrase and unlock screens have a Help button that opens the full help (starting with "How the app works"), so people can read how everything works, including security, before entering anything.
- Welcome screen, then guided setup for new users: passphrase (with a check you've written it down), statements (a standard category set is applied straight away), what you need (optional features), categories, check trips (if Trips is on), Review, then backup and budget. A progress card on Overview leads back to it.
- Categories with an AI: the app writes a request (payee names, sample statement text, in or out, how often; optionally rough yearly sizes) that you copy into Claude, ChatGPT or another AI chat yourself. Paste the reply back, check and edit the suggested categories, then apply. Later runs send only unsorted payees. No amounts, dates, balances, account numbers or payments to people are included, and the app itself sends nothing.
- Optional features (Settings → Features): Trips, the accountant spreadsheet and Business accounts. New users choose in setup; turning one off hides it and keeps its data.
- Business accounts: marked accounts use their own Business categories and payee choices, are left out of household spending, Budget and tracking, and are never tagged to trips. A Household / Business switch on Overview and Transactions. Transfers between the two show as Owner drawings / Owner funds in, including in the accountant spreadsheet, which starts on the business account.
- Share mode (eye button) hides all dollar amounts and shows percentages.
- Excludes transfers between your own accounts from spending. Detects recurring payments and keeps a log of statements, with gap warnings.
- Tap any group or category to drill down: trend chart by week, month, quarter or financial year (with average line and trip shading), totals for any period, a year × quarter table (calendar quarters, Q1 = Jan–Mar), top payees and transactions.
- Budget tab: start from your 12-month average (one-offs excluded), slide to a monthly spending target. Essentials stay at their average; discretionary categories shrink first. Tap a category's essential/discretionary tag (Settings → Your categories, a category's page, or a Budget line) to change how it counts; a group can be set all at once. Lock any line to your own amount. Once saved, tracks each month and the financial year to date against the budget.
- Trips: a trip ends when you spend near home in an in-person category (fuel, groceries, dining and so on; set per category) or after a number of days with no spending away (5 by default). Overseas card spending (shown in another currency) makes a trip named after the country. Saved trips that look like one can be joined.
- Categories: deleting one in use moves its transactions, payee choices, rules and budget amount to a category you choose. Settings warns when an investment or trading category isn't Capital.
- Budget check: once a budget is saved, a bar at the top of Overview shows discretionary % used and pace; tap it for the full page, which shows the discretionary total, the whole budget and each discretionary category (most-used first), with % used and how far under or over an even pace you are, as at your newest transaction. Tap a line for that month's transactions, newest first. Hide categories you don't need there with ×; show them again from the bottom of the page or the category's page. Totals still include hidden ones.
- Transaction updates (ING interim statements) can be loaded again and again: the newest replaces the older one for its dates, and your edits carry across. A check lists any transactions that look counted twice, for you to confirm before anything is removed.
- Every text and search box has a ✕ to clear it (not passphrase or number fields). Payee choices and "Always for" texts in Settings can be searched.
- Google Drive backup (off until connected): encrypted with the app passphrase on the device, made by itself about 20 seconds after changes, newest 7 kept for each device. Restore lists every device's backups. The key made from the passphrase and the Google sign-in are kept encrypted on the device and are never in a backup.
- Syncing the user's own devices (off until turned on for each): through two encrypted files for each device in the same Google Drive. Joined item by item, the later change wins, overlapping statements never count twice, and deletions and restores reach every device. All devices use the first one's passphrase for these files; after a passphrase change the others ask for the new one. A small sign by the version shows the state.
- Moving to another device: export an encrypted backup and restore it on the other device. A restore replaces everything there; it is a copy, not a sync (see above for that). Face ID and "open without passphrase" are device settings and are set again after a restore.
- Backup reminders: after significant work (an import, setup, an AI sort, a saved budget, about 25 Review choices) or a month without a backup, Overview shows a card explaining why and how to back up, with a link to Help. "Later" hides it for a week.
- Demo mode (the orange Demo button at the top, or the welcome screen): made-up transactions, categories and a budget for showing someone the app. An orange DEMO bar stays at the top; nothing is saved, and backup, restore, import and erase are blocked. Exit demo returns to your own data without the passphrase.
- Month tracking: running total of spending against a budget line that steps up on the days regular bills are due and rises evenly for everything else. Shows a forecast for the month, a "safe to spend per day" figure, last month for comparison, bills paid, due and possibly late, and a traffic light for every group and category, judged on pace. Tap any row to see its own chart.
- Spreadsheet for your accountant (Settings → Data): an Excel file for one account (or all) and a financial year or custom dates, with every transaction and its category, totals by category as live formulas, and a balance check listing any missing statements. Made on the device; no GST.
- Built-in Help (the ? button, or More → Help): short sections you open one at a time, with search.
- Categories are chosen from tiles: suggestions and your most used first, the rest behind "All categories", with search.

## Categories file

A JSON file with `categories`, `rules` (regex on payee or description, optional condition), `fallback`, `trips`, `trip_tagging`, `rollups` and `oneoff_rules`. Settings → Export categories file gives the current version, including your choices. Your personal file is imported on your device and stored encrypted. It is never part of this public repo.

## Spreadsheet format

CSV with the columns `date, account, amount, description, category_id, trip_id`. Rows are matched to statement transactions by account, amount and date (±3 days).

## Privacy and security model

- All processing happens on your device. There is no server or account of ours. The network is used only to load and update the app from GitHub Pages and, if the user connects it, for encrypted backups and synced files in their own Google Drive (permission `drive.file`, so the app sees only files it made). A Content Security Policy (`connect-src 'self' https://www.googleapis.com`) blocks requests to any other site.
- Works offline once installed (service worker cache). New versions download by themselves, and the app switches to them at a quiet moment, never while something is saving, typed or unfinished.
- PDFs and CSV files are read and then discarded. Only the extracted transactions are kept.
- Stored data is encrypted with AES-256-GCM (Web Crypto). The key is protected by your passphrase (PBKDF2, 600,000 iterations), and optionally by Face ID or Touch ID. Backup files are encrypted too. Data is gzip-compressed (native `CompressionStream`) before it is encrypted; nothing an outsider controls is mixed in, so compression doesn't leak information here.
- By default the app opens without the passphrase on the device it was set up on ("lock off"). The data key is then also wrapped by a non-extractable device key kept in the browser's storage, so the device lock screen is the protection. Anyone who can use the unlocked device can open the app. Turn the passphrase lock back on in Settings → Security (with optional auto-lock).
- Encryption at rest protects stored files and backups taken off the device without the passphrase. It does not protect against malware or a keylogger on an unlocked device.
- If you forget your passphrase, the data cannot be recovered. Export encrypted backups from Settings.
- Not encrypted: the accountant spreadsheet and the exported categories file. "Search the web" sends a payee name to Google; "Sort with AI" copies payee names (no amounts, dates or account numbers) to the clipboard for you to paste. "Set up with your AI" copies a masked sample of a statement (names, payees and long numbers replaced, amounts made up) for you to paste; you can view it first. The reply is treated as data and validated, never executed. The request asks the AI to search the web for unknown payees; that search is done by the AI service you paste it into, not by this app.
- Trips are found on the device: town names on card purchases are matched to a bundled list of Australian places (no location services, no network).

## Disclaimer

A personal project by muz4x4, provided as-is with no warranty. It is not financial, tax, or accounting advice. Check figures against your bank statements.

## Licence

© 2026 Muz. All rights reserved. Other people's work in this app keeps its own licence:

Includes [pdf.js](https://github.com/mozilla/pdf.js) (Apache 2.0, see `vendor/pdfjs/LICENSE`).

`js/words.js` (words for suggested passphrases) is the [EFF Short Wordlist #1](https://www.eff.org/dice) by the Electronic Frontier Foundation, licensed under [CC BY 3.0 US](https://creativecommons.org/licenses/by/3.0/us/). A few words were removed.

`data/places.txt` (Australian place names and locations, used offline to find trips) is from [GeoNames](https://www.geonames.org), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Filtered and simplified.
