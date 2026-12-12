// In-app help. Short sections, opened one at a time. Keep in step with the app: update the
// matching section in the same change as any feature.
// Each section: [id, title, html]. Use <ol> for steps, <ul> for points, <b> for tap paths.

export const HELP = [
  ['start', 'Getting started', `
<ol>
<li>Open the app in <b>Safari</b>, tap <b>Share → Add to Home Screen</b>, and from then on open it from that icon.</li>
<li>Choose a passphrase and write it down. You won't type it every day, but you need it to restore a backup. A lost passphrase cannot be recovered.</li>
<li>Load categories: <b>Import</b> your categories file, or tap <b>Use basic set</b>.</li>
<li>Load your bank statements (see <b>Loading statements</b>).</li>
<li>Work through the <b>Review</b> tab, then make a backup.</li>
</ol>`],

  ['statements', 'Loading statements', `
<ol>
<li>In ING online banking, download statement PDFs for each account: quarterly ones, and an interim one for recent weeks.</li>
<li>Go to the <b>Statements</b> tab and tap <b>Choose PDFs</b>. Pick several at once, in any order.</li>
<li>Each one is checked against its running balance. If the numbers don't add up it is rejected rather than loaded wrongly.</li>
</ol>
<ul>
<li>The PDFs are read and then discarded; only the transactions are kept.</li>
<li>Loading the same statement twice does nothing.</li>
<li>A quarterly statement replaces interim transactions for the same dates and keeps your changes.</li>
<li>To bring things up to date, load the latest interim statement for each account. Overlapping dates are fine.</li>
<li>The Statements tab warns about gaps between statements.</li>
</ul>`],

  ['review', 'Review: giving payees a category', `
<p>Review lists payees the app doesn't know yet, biggest first. The red number on the tab is how many are left.</p>
<ol>
<li>Tap a category tile. Every transaction from that payee gets it, now and in future statements.</li>
<li>Not there? Tap <b>More…</b> to see all categories, with a search box.</li>
<li>Not sure what the business is? Tap <b>Search the web</b> under its name.</li>
<li>To do several at once, tick them (✓) and choose one category for all.</li>
</ol>
<ul>
<li><b>Skip for now</b> hides a payee until next time. <b>Leave uncategorised</b> stops asking.</li>
<li>Untick <b>Always for …</b> to change only these transactions, not the payee.</li>
<li>Guesses (mostly cafes) are listed separately: tap <b>Change</b> if one is wrong.</li>
</ul>`],

  ['claude', 'Faster: ask Claude', `
<ol>
<li>On <b>Review</b>, open <b>Faster: ask Claude</b> and tap <b>Copy list for Claude</b>.</li>
<li>Paste it into a Claude chat and send.</li>
<li>Copy Claude's whole reply, paste it into the box and tap <b>Apply answers</b>.</li>
</ol>
<ul>
<li>Only payee names and their statement text are copied. No amounts, dates, balances or account numbers, and no payments to or from people.</li>
<li>It covers money out and money in. Payees Claude can't identify stay in Review.</li>
<li>Check the results in Transactions; tap any to change it.</li>
</ul>`],

  ['overview', 'Overview and category pages', `
<ul>
<li>Choose the period with the chips at the top: this month, quarter, 12 months, financial year, a calendar year, or <b>Custom…</b> dates.</li>
<li>Filter by account, and with or without trips.</li>
<li><b>Living spending</b> leaves out transfers, capital, tax and one-offs, so it shows normal spending.</li>
<li>Tap any group or category to open its page: a trend chart (Week, Month, Quarter or FY), totals, a financial year × quarter table, top payees and transactions.</li>
<li>The back arrow returns to where you were.</li>
</ul>`],

  ['tx', 'Transactions', `
<ul>
<li>Search by payee, amount or note. Filter by category (the category button), trip, account and period: <b>This month</b>, <b>Last month</b>, 1/3/6/12 months, <b>All</b> or <b>Dates…</b>.</li>
<li>"Months" count back from your newest statement, not today.</li>
<li>Tap a transaction to see its details and change its category, trip, one-off flag or note. <b>Reset to automatic</b> undoes your changes.</li>
<li>Spending shows without a sign; money in is green with a +.</li>
<li><b>Balance after</b> is the account balance straight after that transaction, as printed on the statement.</li>
<li><b>Select several</b> lets you give many transactions one category.</li>
</ul>`],

  ['budget', 'Budget', `
<ol>
<li>Open the <b>Budget</b> tab. It starts at your average monthly spending for the last 12 months, without one-offs.</li>
<li>Drag the slider to set a monthly target. Essentials stay at their average; discretionary categories shrink first.</li>
<li>Tap any amount to set your own (it then stays fixed). Leave it blank to go back to automatic.</li>
<li>Tap <b>Save budget</b> to turn on tracking.</li>
</ol>
<p>The <b>Ideas</b> list suggests where savings are most likely.</p>`],

  ['tracking', 'Tracking against the budget', `
<ul>
<li>Shown at the top of Budget once a budget is saved. Pick the month with the chips.</li>
<li>The <b>purple line</b> is what you've spent so far. The <b>green line</b> is the budget: it steps up on the days regular bills are due and rises evenly in between.</li>
<li>Grey area = days after your latest statement. Load a new interim statement to bring it up to date.</li>
<li><b>Forecast</b> estimates the month's end. <b>Safe to spend</b> is what's left per day after bills still due.</li>
<li>Traffic lights compare spending so far with the budget so far: green on track, amber a little over, red over. They are faded in the first week.</li>
<li>Tap a group, then a category, to see its own chart, its bills (paid, due or late?) and its transactions.</li>
</ul>`],

  ['trips', 'Trips', `
<ul>
<li>A trip tags spending to a holiday or trip without changing its category, so trip fuel still counts in Fuel.</li>
<li><b>Trips → + Add a trip</b>: give it a name and first and last day. Card spending between those dates is tagged, apart from home suburbs and bills.</li>
<li><b>Possible new trips</b> suggests runs of days spent away from your usual places.</li>
<li>Use <b>With trips / No trips / Trips only</b> on Overview to see their effect.</li>
</ul>`],

  ['recurring', 'Recurring payments', `
<ul>
<li><b>More → Recurring payments</b> lists payments with the same payee and a similar amount at a regular interval (at least 3 times).</li>
<li>Shows how often, the amount, the yearly cost and when the next one is due. "was $X" means the price changed.</li>
<li>"Stopped" means not seen for more than two periods. If it's still going, a newer statement is probably needed.</li>
</ul>`],

  ['accountant', 'Spreadsheet for your accountant', `
<ol>
<li><b>Settings → Data → Spreadsheet for your accountant → Create</b>.</li>
<li>Pick the account and a financial year (1 July – 30 June), or <b>Dates…</b>.</li>
<li>Read any warnings about missing statements or uncategorised items, and fix them first if you can.</li>
<li>Tap <b>Download Excel file</b>, then <b>Share…</b> and choose <b>Mail</b> or <b>Save to Files</b>. If no share sheet appears, tap <b>Open</b> and use the share icon there.</li>
</ol>
<ul>
<li><b>Summary</b> has totals by category (income, expenses, capital, transfers). They are formulas, so if your accountant moves a row the totals follow.</li>
<li><b>Transactions</b> lists every transaction with its category. <b>Check</b> should show a difference of 0.00; if not, a statement is missing.</li>
<li>No GST is shown.</li>
</ul>`],

  ['categories', 'Categories, files and choices', `
<ul>
<li><b>Settings → Your categories</b>: add a category, or rename groups and categories.</li>
<li><b>Categories file</b>: your categories and payee rules. <b>Replace</b> loads a new version; <b>Export</b> saves the current one (keep it private).</li>
<li><b>Transaction spreadsheet</b>: your past transactions with agreed categories, matched by account, amount and date.</li>
<li><b>Your payee choices</b>: payees you set with "Always" or via Claude. Tap × to remove one.</li>
<li>Which wins: your edit to one transaction, then payee choices, then the spreadsheet, then the file's rules.</li>
</ul>`],

  ['backup', 'Backups', `
<ol>
<li><b>Settings → Data → Export encrypted backup</b>. Enter a passphrase (your usual one is fine), tap <b>Save</b>, then <b>Download</b>. The file goes to the Files app → <b>Downloads</b> (in iCloud Drive), which keeps it safe if this iPad is lost.</li>
<li>Do it after loading statements or a big review session, and at least monthly.</li>
<li>To restore on a new or reset device: <b>Settings → Data → Restore from backup</b>, then enter your passphrase.</li>
</ol>
<p>The backup holds everything: transactions, categories file, spreadsheet, choices and budget. It can't be opened without your passphrase.</p>`],

  ['security', 'Privacy and security', `
<ul>
<li>Everything stays on this device. The app makes no network requests. The only exceptions are <b>Search the web</b> and the text you choose to paste into Claude.</li>
<li>Stored data is encrypted. By default the app opens without the passphrase on this device and relies on the device lock screen.</li>
<li>To ask for the passphrase every time: <b>Settings → Security</b>, turn off <b>Open without passphrase on this device</b>. Touch ID / Face ID and auto-lock then become available.</li>
<li><b>Share mode</b> (the eye button) hides dollar amounts and shows percentages, for showing the screen to someone.</li>
</ul>`],

  ['update', 'Updating the app', `
<ol>
<li>New versions load by themselves. To get one straight away, close the app fully (swipe it away) and open it again, twice.</li>
<li>The version is shown next to <b>Muz Spend</b> at the top (on larger screens) and at the bottom of this Help page and of Settings.</li>
</ol>`],

  ['trouble', 'Troubleshooting', `
<ul>
<li><b>"The numbers don't add up" for a statement:</b> the PDF couldn't be read reliably. Try downloading it again; if it still fails, send a screenshot.</li>
<li><b>A feature described here is missing:</b> the app hasn't updated yet. Close and reopen it twice.</li>
<li><b>Spreadsheet doesn't download:</b> after <b>Download Excel file</b>, use <b>Share…</b>; if that does nothing, use <b>Open</b>.</li>
<li><b>A regular payment shows as stopped:</b> load the latest interim statement.</li>
<li><b>Totals look low:</b> check the Statements tab for gaps and load the missing statements.</li>
<li><b>Wrong category everywhere for one payee:</b> tap one of its transactions, choose the right category and keep <b>Always</b> ticked.</li>
<li><b>Data gone after a reset or new device:</b> restore from your backup.</li>
</ul>`],
];
