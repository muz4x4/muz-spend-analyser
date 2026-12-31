// In-app help. Short sections, opened one at a time. Keep in step with the app: update the
// matching section in the same change as any feature.
// Each section: [id, title, html]. Use <ol> for steps, <ul> for points, <b> for tap paths.

export const OWN_RISK = '© 2026 Muz. Free to use at your own risk. <a href="https://muz4x4.github.io/muz-apps/terms.html" target="_blank" rel="noopener noreferrer">Terms</a>';

export const HELP = [
  ['how', 'How the app works (start here)', `
<p>Muz Spend Analyser shows where your money goes, using the statements your bank already gives you. It runs entirely on your iPhone or iPad.</p>
<ol>
<li><b>You download statements</b> from your bank's website or app: PDF statements or CSV transaction files, for each account (and credit card, if you want card purchases broken down).</li>
<li><b>You load them into the app.</b> It reads every transaction on the device and checks the balances add up, so nothing is missed or misread. A file it can't check isn't loaded, and the app says why.</li>
<li><b>Each payee gets a category</b> (Groceries, Fuel, Rent…). Many are sorted automatically from the payee's name. For the rest, you can use <b>your own AI chat</b> to suggest categories, or sort them by hand in <b>Review</b>. Every later statement uses your choices.</li>
<li><b>You stay in control.</b> Your data stays on your device, under your control. If you use an AI, you talk directly with <b>your own AI account</b> (for example free Google Gemini), separately from this app. The app copies a list of payees for you to paste in, and you decide whether to send it. Only the AI's answer comes back into the app: which category each payee belongs to. You check it before it's applied. See <b>Using your own AI chat</b>.</li>
<li><b>Money moved between your own accounts</b> is a transfer, not spending, so it isn't counted twice. That includes paying off a credit card, and moving money between your accounts at different banks (the same amount out of one and into the other within 3 days, both described as a transfer). You can change any of these in Review.</li>
<li><b>You see the results:</b> Overview (spending by category and month), History (every transaction, searchable), Budget, and Trips if you turn them on.</li>
<li><b>You keep a backup.</b> The data lives on this device, so connect <b>Google Drive</b> for encrypted backups by themselves, or save an encrypted backup file now and then (the app reminds you).</li>
</ol>
<p><b>Is it safe?</b> Your data is encrypted on the device with your passphrase. There's no server of ours and no account, and it leaves the device only if you choose to back it up or sync it. See <b>Is my data safe?</b> below.</p>
<p><b>Which banks?</b> Any bank or credit card, using either kind of file:</p>
<ul>
<li><b>PDF statements</b> (best). They're the official record, and the app checks every balance so nothing is missed. ING statements are read straight away. For any other bank or card, the first statement is set up once with <b>your own AI chat</b>: it sees only a masked sample, never your details. Every later statement like it then loads straight away. See <b>Other banks and new layouts</b>.</li>
<li><b>CSV files</b> (transaction downloads from online banking). Handy for years of history in one go. ING's is recognised automatically. For other banks you match the columns once, or let <b>your own AI chat</b> do it. Some CSV files have no balance column, so the app can't prove nothing is missing; it tells you when that's the case. You choose which account a CSV belongs to the first time. See <b>CSV files</b>.</li>
</ul>
<p><b>Both together?</b> Fine. Where a PDF and a CSV cover the same dates, the PDF is used, so nothing is counted twice.</p>
<p><b>Want to look first?</b> Tap <b>See a demo first</b> on the welcome screen: made-up data, nothing saved.</p>
<p>Setting up takes about 15 minutes. <b>Setting up (step by step)</b> below walks through it.</p>`],

  ['setup', 'Setting up (step by step)', `
<p>A new app starts with a welcome screen, then <b>Set up</b>: six or seven steps, one at a time. You can stop and come back; the card at the top of Overview takes you back. Already set up? Skip this.</p>
<ol>
<li><b>Passphrase.</b> Make up a new one just for this app (it can be anything), or tap <b>Suggest one for me</b> for 4 random words. Write it down, tick <b>I've written my passphrase down</b> and tap <b>Continue to step 2</b>. You need it to restore a backup; it cannot be recovered. If Safari offers a <b>Strong Password</b>, it's saved in the Passwords app under muz4x4.github.io; tap <b>Other Options → Choose My Own Password</b> to type your own instead.</li>
<li><b>Bank statements.</b> Download PDFs for each account from your bank (quarterly, plus an interim one for recent weeks), then tap <b>Choose PDFs</b> and pick them all. A standard set of categories is used straight away, so totals show at once.</li>
<li><b>What do you need?</b> Turn on <b>Trips</b>, the <b>Spreadsheet for your accountant</b> and <b>Business accounts</b> if you want them. All start off. Change them any time in <b>Settings → Features</b>.</li>
<li><b>Categories.</b> Pick one way to start. Most people should let an AI suggest them:</li>
</ol>
<figure><img src="help/setup-steps.png" alt="The categories step with the three choices; Let an AI suggest them is highlighted" loading="lazy" width="716" height="1456"><figcaption>The categories step. The AI choice builds categories that fit your household or business.</figcaption></figure>
<ol start="5">
<li><b>Check your trips</b> (only if Trips is on). The app guesses your home from where you spend most often and lists trips it found. Tap <b>That's right</b> or <b>Change</b> for home, then <b>OK</b>, <b>Change</b> or <b>Not a trip</b> for each trip. See <b>Trips</b> below.</li>
<li><b>Sort what's left</b> in <b>Review</b>: payees with no category, and best guesses to keep or change. The step shows the % sorted. Tap <b>Done for now</b> whenever you like.</li>
<li><b>Finish.</b> Make a backup, and set a budget if you want one.</li>
</ol>
<p>See <b>Categories with an AI</b> below for step 4 in detail.</p>`],

  ['features', 'Features: turning parts on or off', `
<p><b>Settings → Features</b> turns optional parts of the app on or off. Turning one off only hides it; nothing is deleted, and turning it back on brings it all back.</p>
<ul>
<li><b>Trips:</b> the Trips tab, trip tags, suggested trips and the With trips / No trips switch on Overview.</li>
<li><b>Spreadsheet for your accountant:</b> the Excel file in Settings → Data.</li>
<li><b>Business accounts:</b> keeps a business's accounts apart from the household (see <b>Business accounts</b>).</li>
</ul>
<p>If you used the app before these switches existed, the ones you were using are on.</p>`],

  ['security', 'Is my data safe?', `
<p><b>Short answer:</b> your bank data stays on this device, encrypted, and the app never sends it anywhere.</p>
<ul>
<li><b>Stays on this device.</b> Statements are read inside the app on your iPhone or iPad. There is no server or account of ours, and the developer can't see your data. The only cloud copies are encrypted backups and synced files in your own Google Drive, if you turn those on.</li>
<li><b>PDFs aren't kept.</b> Only the transactions are saved. You can delete the PDFs after loading them.</li>
<li><b>What uses the internet:</b> the app downloading its own updates, and Google Drive backup and syncing if you turn them on. The app's security settings block it from sending anything to any other website.</li>
<li><b>Google Drive is off until you connect it.</b> Backups and synced files are encrypted on this device first. Google can't read them, but it can see that they exist, their size and when they were made. The app can't see anything else in your Drive.</li>
<li><b>Works offline.</b> Once installed, it runs in flight mode; updates arrive next time you're online.</li>
<li><b>Encrypted on the device.</b> AES-256, the standard banks use, built into Safari. The key is protected by your passphrase. Data is compressed before it's encrypted, so years of transactions take little space.</li>
<li><b>Backups are encrypted</b> with the passphrase you choose. Without it a backup file is unreadable, even to the developer. Lost passphrase = lost backup.</li>
<li><b>Open code.</b> The source is public on GitHub, so anyone can check these claims.</li>
<li><b>Why does my browser mention muz4x4.github.io?</b> That's this app's web address: it's hosted free on GitHub Pages. When Safari offers to save your passphrase “for muz4x4.github.io”, it means this app. Nothing is sent to GitHub. Saving it is fine: it's kept encrypted in the Passwords app and can fill in with Face ID. Anyone who can unlock your phone could look it up there, so decide what suits your household, and write it down as well.</li>
</ul>
<p><b>What it can't protect against</b></p>
<ul>
<li><b>Someone using your unlocked device.</b> By default the app opens without the passphrase and relies on your lock screen. For more protection: <b>Settings → Security</b>, turn off <b>Open without passphrase on this device</b>. You type your passphrase once to do this, so you can't lock yourself out by accident.</li>
<li><b>Files you save yourself.</b> The accountant spreadsheet and the categories file are <i>not</i> encrypted. Send them only to people you trust, and delete copies you don't need.</li>
<li><b>Using an AI is optional and stays in your hands.</b> You talk to <b>your own AI account</b> directly; the app never contacts it. <b>Sort with AI</b> puts payee names (no amounts, dates or account numbers) on your clipboard for you to paste, and only the AI's category suggestions come back into the app.</li>
<li><b>What you choose to share.</b> <b>Search the web</b> sends a payee's name to Google. <b>Set up with your AI</b> copies a masked sample of a statement's layout (names, numbers and amounts hidden); you can read it first.</li>
<li><b>A weak passphrase.</b> Use four or more random words.</li>
<li><b>A hacked or virus-infected device.</b> No app can fully protect against that; keep iOS up to date.</li>
</ul>
<p><b>Share mode</b> (the eye button) hides dollar amounts, for showing the screen to someone.</p>`],

  ['demo', 'Demo: showing the app to someone', `
<p>Want to show a friend how it works without showing your own figures? Tap the orange <b>Demo</b> button at the top of the screen. People trying the app can also tap <b>See a demo first</b> on the welcome screen.</p>
<ul>
<li>The demo is a made-up household: about three months of transactions, the standard categories, a budget and a few payees to sort in Review.</li>
<li>An orange <b>DEMO</b> bar sits at the top of every screen, and the app's colour changes to orange, so it's always obvious.</li>
<li>Tap anything. Nothing in the demo is saved, and backups, restores, imports, exports and loading statements are switched off.</li>
<li><b>Exit demo</b> brings your own data straight back, on the screen you were using. Your data stays encrypted and untouched the whole time. Closing the app during a demo is fine too: it opens on your own data next time.</li>
<li>Exit demo doesn't ask for your passphrase. If you hand your phone around, keep that in mind, or tap the eye button to hide amounts first.</li>
</ul>`],

  ['start', 'Installing the app (iPhone, iPad, Android, computer)', `
<p>Installing puts the app on your Home Screen (or in its own window on a computer), so it opens like any other app and works offline. The steps for the device you're using are shown first.</p>
<!--DEV:install-->
<ul>
<li>The browser and the installed app keep separate data. Pick one, normally the installed app, and use it from then on.</li>
<li>The first time, the app walks you through setup (see <b>Setting up</b>).</li>
</ul>`],

  ['statements', 'Loading statements', `
<ol>
<li>In ING online banking, download statement PDFs for each account: quarterly ones, and an interim one for recent weeks.</li>
<li>Go to the <b>Statements</b> tab and tap <b>Choose files</b>. Pick several at once, in any order: PDFs and CSV files can be mixed.</li>
<li>Each one is checked against its running balance. If the numbers don't add up it is rejected rather than loaded wrongly. Files that aren't bank statements are recognised and left out (see <b>How files are checked</b>).</li>
</ol>
<ul>
<li>The PDFs are read and then discarded; only the transactions are kept.</li>
<li>Loading the same quarterly statement twice does nothing.</li>
<li>A quarterly statement replaces interim transactions for the same dates and keeps your changes.</li>
<li>To bring things up to date, load the latest interim statement (transaction update) for each account. Overlapping dates are fine.</li>
<li><b>Loading a transaction update again</b> (same start, later end date, or the same dates with changed lines) is safe. The newest update replaces the older update's transactions for the dates it covers, and your category, trip, one-off and note carry across. An older update loaded after a newer one only adds days the newer one doesn't cover. The upload result says how many were replaced and how many are new.</li>
<li><b>Counted twice?</b> The app checks for transactions that appear in two statements that both cover their date. If it finds any, a warning shows on Overview and Statements: tap <b>Check</b>, look at the list and tap <b>Remove ticked</b>. Likely copies from transaction updates are ticked for you; others are left for you to decide. The copy from the newer statement always stays.</li>
<li>The Statements tab warns about gaps between statements.</li>
</ul>`],

  ['files', 'How files are checked', `
<p>Every file you load, PDF or CSV, is checked <b>before</b> anything is saved. A file that fails changes nothing: your existing data stays exactly as it was.</p>
<ul>
<li><b>✅ Read and checked.</b> The transactions were read and the running balance adds up on every line, from the opening balance to the closing balance. Only then are they added.</li>
<li><b>⚠️ Read, but the checks failed.</b> The file was read but the numbers don't add up, so a line may have been misread or be missing. Nothing is loaded rather than risk wrong figures. Try downloading the statement again; if it keeps happening, the bank may have changed its layout.</li>
<li><b>❓ Layout not recognised.</b> The app couldn't find the table of transactions. Tap <b>Set up with your AI</b> to teach it the layout once (see <b>Other banks and new layouts</b>), or use a CSV download from internet banking.</li>
<li><b>🚫 Not a bank statement.</b> No list of dated amounts was found: for example a bill, a letter or another report. Nothing is loaded.</li>
<li><b>🖼️ Scanned or photographed.</b> The PDF holds pictures of pages, not text, so it can't be read reliably. Download the statement from internet banking instead.</li>
<li><b>💳 Credit card statement.</b> A card statement the app hasn't seen before. Set it up with an AI once (see <b>Other banks and new layouts</b>).</li>
<li><b>CSV files</b> are checked too: most rows must have a date and an amount, the balance column (if there is one) must add up, and you're asked before loading a file where many rows can't be read.</li>
</ul>
<p>The result for each file shows straight after loading, and again under <b>Statements → Last upload</b>. All checks happen on this device; the file is never sent anywhere.</p>`],

  ['formats', 'Other banks and new layouts (set up with your AI)', `
<p>The app reads ING statements by itself. For another bank, a credit card, or if ING changes its layout, you can teach it the new layout <b>once</b> with <b>your own AI chat</b> (e.g. Google Gemini or ChatGPT). After that, files like it load straight away.</p>
<ol>
<li>Load the file. If it isn't recognised, its result has a <b>Set up with your AI</b> button.</li>
<li>Tap <b>Copy the request</b>. It holds a <b>masked sample</b> of the file and instructions for the AI.</li>
<li>Paste it into the AI chat and send. Copy the AI's whole reply, paste it back into the app and tap <b>Check it</b>.</li>
<li>The app reads the file with the AI's description and runs the usual checks. If they pass, you see the transactions it found: tap <b>Save layout and load</b>. If not, tap <b>Copy the follow-up for the AI</b>, which tells the AI what went wrong, and try again.</li>
</ol>
<p><b>Several new statements at once</b></p>
<ul>
<li>Choose them all together. Files the app already knows load straight away. The rest wait on a list, grouped by bank.</li>
<li>Set them up <b>one bank at a time</b> (Bank 1 of 3, 2 of 3…). Once a bank's layout is saved, its other statements in the list load by themselves, so 12 monthly statements from one bank need only one AI reply.</li>
<li>Stuck on one? Tap <b>Skip this bank for now</b>. You can set it up later from <b>Statements → Last upload</b>, or by loading the file again.</li>
<li>Waiting files are held on this device only while the app is open (statements are never saved as files). If you close the app first, just choose them again.</li>
<li>During setup, categories come after every statement is in or skipped, so one categories request covers all your banks and they match.</li>
</ul>
<p><b>When a bank changes its layout</b></p>
<ul>
<li>The app notices by itself: the file no longer passes the checks with the saved layout, so it shows up as <b>needs setting up</b>. Set it up with your AI as before.</li>
<li>The old layout is kept alongside the new one (named with the month it starts, e.g. “(from Mar 2026)”). Every file is tried with all your layouts, so statements load in any order, old or new.</li>
<li>CSV downloads: if the bank changes its columns, the app asks you to match the columns again and remembers both.</li>
</ul>
<p><b>What the AI sees</b></p>
<ul>
<li>Only a masked sample of the first pages: names, payees and addresses become <i>xxxx</i>, account, card and phone numbers become <i>####</i>, and every amount is replaced with a made-up one of the same shape. Headings, dates and everyday banking words (Date, Balance, Debit, Visa, BPAY…) stay, because they describe the layout.</li>
<li>Tap <b>See exactly what's shared</b> to read it before you copy it. You decide whether to paste it anywhere.</li>
<li>The app never sends anything itself: you copy and paste.</li>
</ul>
<p><b>Why it's safe</b></p>
<ul>
<li>The AI's reply is only a short description (which heading is above each column, how dates and amounts are written). The app checks every part of it and never runs anything from it.</li>
<li>Nothing is loaded unless the statement passes the balance check with that description: every running balance, or for a credit card the opening balance plus transactions equalling the closing balance.</li>
<li>Saved layouts hold no transactions or personal details. They're kept with your encrypted data and included in backups. See or delete them in <b>Settings → File layouts</b>.</li>
<li>When a file arrives, the built-in ING reader tries first, then your saved layouts; a layout is used only when the file passes its checks, so two layouts can't get mixed up.</li>
</ul>
<p><b>CSV files</b> from other banks can use the same help: on the <b>Set up this CSV</b> screen, tap <b>Ask an AI to fill this in</b>. You still see the preview and confirm.</p>`],

  ['cards', 'Credit cards', `
<p>Credit card statements (PDF or CSV) can be loaded alongside your bank accounts, so card purchases get payees, categories, trips and budgets like everything else.</p>
<ol>
<li>Load the card statement. The first time, its result says <b>Credit card statement</b>: tap <b>Set up with your AI</b> (see <b>Other banks and new layouts</b>). After that, that card's statements load straight away.</li>
<li>The card shows as its own account, marked 💳, in the account filter and on the Statements tab.</li>
</ol>
<ul>
<li><b>Nothing counted twice.</b> Paying the card from your bank account shows up twice: as money out of the bank, and as a payment received on the card. The app pairs them (same amount, within 5 days) and counts both as a transfer, not spending. The spending is the purchases on the card.</li>
<li><b>Repayment split across accounts?</b> If you pay the card from two accounts (for example half each from two people's accounts), the app pairs both payments with the one payment on the card, as long as they're within 5 days and add up exactly.</li>
<li><b>Didn't pair?</b> If the card's statement covers that date but a payment to the card from your bank doesn't match anything on it (a different amount or date), and the payment names that card (or it's the only card loaded and the payment doesn't name another brand, like Amex), it still counts as a transfer and is marked <b>check</b>, listed in <b>Review → Check these guesses</b> as “likely a card repayment”. Keep it, or change it if it was something else.</li>
<li><b>Shared card, two cardholders?</b> When a statement lists each cardholder's purchases under their own card number, the layout can record that (the AI fills in <b>cardholderLabel</b>, or a cardholder column for CSV). Each cardholder then gets their own button in the account filter on Overview and History, and you can name them on the <b>Statements</b> tab under <b>Your accounts</b> (tap <b>Name</b>). It's still one account and one balance check, because it's one statement.</li>
<li><b>Card statement not loaded?</b> A payment to a credit card from your bank account (words like Credit card, Amex or Mastercard payment) goes in <b>Credit card repayment (no details)</b>, so it's clear the amount is real spending but what it bought is unknown. Load the card's statements to see the details.</li>
<li><b>Interest and fees</b> on the card go in <b>Card interest & fees</b>. Cash advances count as cash, balance transfers as transfers.</li>
<li><b>Signs:</b> card statements usually show spending as a positive number. The layout records this, so purchases count as spending and payments and refunds as money in.</li>
<li><b>The check:</b> most card statements have no running balance, so the app checks that the opening balance plus every transaction equals the closing balance. If the statement does show a running balance, every line is checked too.</li>
<li>Pending transactions aren't on statements, so they appear once the next statement is loaded.</li>
<li>You can still change any category; your choice always wins over these automatic ones.</li>
</ul>`],

  ['csv', 'CSV files (ING history and other banks)', `
<p>Most banks let you download your transactions as a <b>CSV</b> file in online banking (usually on the website, not the phone app: look for <b>Export</b> or <b>Download</b> on an account's transaction list).</p>
<ul>
<li><b>ING:</b> ING doesn't make CSV statements, but its transaction download (Date, Description, Credit, Debit, Balance) can hold years of history in one file. The app recognises it automatically and reads it into the same form as the PDFs, so your payee choices still apply.</li>
<li><b>Which account?</b> CSV files usually don't say, so you choose the account the first time (for ING, the same account as its PDFs). The next file with the same columns has it ticked for you.</li>
<li><b>Other banks:</b> the first time, a <b>Set up this CSV</b> screen shows the columns. Choose which holds the date, description, amount (or money out and money in) and balance, and check the preview: spending shows without a +, money in with a +. If spending shows as +, tick <b>flip signs</b>. The layout is remembered for files that look the same.</li>
<li><b>PDF statements win.</b> They're the bank's official record. Rows on dates a PDF already covers for that account are skipped, and a PDF loaded later replaces CSV rows for its dates, keeping your categories, trips and notes.</li>
<li><b>Overlapping downloads are fine.</b> A row already loaded from an earlier file isn't added again.</li>
<li><b>Balance check:</b> when the file has a balance column, every row is checked against it, as with PDFs. If they don't add up, you're asked before anything is loaded. Without a balance column the app can't prove nothing is missing; the Statements tab shows it as <i>not verified</i>.</li>
<li><b>Wrong account?</b> If an ING file doesn't line up with that account's PDF transactions on the same dates, nothing is added and you're told.</li>
<li>Large files are fine: 9,000+ transactions load in a few seconds.</li>
</ul>`],

  ['review', 'Review: giving payees a category', `
<p>Review lists payees the app doesn't know yet, biggest first. The red number on the tab is how many are left.</p>
<ol>
<li>Tap a category tile. Every transaction from that payee gets it, now and in future statements.</li>
<li>Not there? Tap the coloured <b>All categories</b> button above the tiles to see every category, with a search box. Need a new one? Tap <b>New category</b>: name it, pick the group, and it's used straight away.</li>
<li>Not sure what the business is? Tap <b>Search the web</b> under its name.</li>
<li>To do several at once, tick them (✓) and choose one category for all.</li>
</ol>
<p><b>The transactions</b> are listed on each card. Tap one to see everything about it: full statement text, account, <b>Search the web</b>, and to add a <b>note</b>, a <b>trip</b> or mark it a <b>one-off</b>. To put several on a trip, tick them (or <b>Select all</b>) and tap <b>Trip for … ticked</b>.</p>
<p><b>Cover more with one choice:</b> tap the text after <b>Always for</b> (the ✎) and shorten it, e.g. <b>AMPOL</b> instead of <b>AMPOL TARINGA</b>. You'll see how many transactions and payees it matches before you save. Payees you sorted yourself are kept unless you tick <b>Also change ones I chose before</b>. The same box is in a transaction's details when you tick <b>Always</b>.</p>
<p><b>Getting through a long list quickly</b> (a first setup often has 100–200 payees):</p>
<ol>
<li><b>Share a household file first.</b> If someone in your household already uses the app, import their categories file (they export it from <b>Settings → Categories</b>). Their payee rules sort your matching transactions automatically.</li>
<li><b>Then Sort with AI.</b> It places most payees in one go; Review only has the leftovers. With 30 or more waiting, Review shows it as recommended.</li>
<li><b>Keep all high-confidence</b> guesses in one tap, then check the rest.</li>
<li><b>Watch “Sorted: % of spending”.</b> It counts money, not transactions, and payees are listed biggest first. Once it's over 95%, what's left is small: you can stop, and the rest counts as <i>Uncategorised</i> until you get to it.</li>
<li><b>Small payees</b> (seen once or twice, under $20 each) can go in <b>One category for all…</b>, or be put aside with <b>Later</b>.</li>
<li><b>Similar payees</b>, such as the same chain in different towns, get the same category in one tap: untick <b>Same category for … similar payees</b> on the card if they're different.</li>
<li>Each card says what's usual for that payee, such as <i>Usually about $15 · about weekly</i>, which often tells you what it is without opening the transactions.</li>
</ol>
<ul>
<li><b>Later</b> puts a payee aside (it stays aside after you close the app). <b>Show them</b> at the bottom of Review brings them back. <b>Leave uncategorised</b> stops asking.</li>
<li>Untick <b>Always for …</b> to change only these transactions, not the payee.</li>
<li><b>Check these guesses:</b> not sure what a payee is? Tap <b>Show transactions</b> under it to see each date, amount, the full statement text and the account (the full text often names the business or town). Tap a transaction for all its details, or <b>Search the web</b>.</li>
</ul>
<p><b>Check these guesses.</b> When a payee isn't known, the app makes a best guess from its name (a word like <i>Bakery</i>, <i>Tyres</i> or <i>Caltex</i>), or uses the AI's answer. Guesses count in your totals straight away, marked <b>Likely</b>, <b>Maybe</b> or <b>Unsure</b> (and <b>AI</b> if the AI made it).</p>
<ul>
<li><b>Keep</b> makes it your choice for that payee. <b>Change</b> picks another category.</li>
<li><b>Keep all high-confidence</b> keeps every <b>Likely</b> AI guess in one tap. Check the others one by one.</li>
<li>The red number on the tab counts payees to sort plus guesses to check.</li>
</ul>`],

  ['yourai', 'Using your own AI chat', `
<p><b>You stay in control.</b> This app has no AI built in and never contacts one. You talk directly with <b>your own AI account</b>, in its own app or website. It's a separate service, between you and that company.</p>
<ol>
<li>In <b>Review</b>, tap <b>Sort with AI</b>. The app copies a request to your clipboard: payee names and a sample of their statement text. No exact amounts, dates, balances or account numbers, and payments to and from people are left out.</li>
<li>Open your AI chat and paste it in. You can read it first and decide whether to send it.</li>
<li>The AI replies with a category for each payee. Copy its whole reply.</li>
<li>Paste it into the app. <b>Only this result is loaded</b>: the category matches. You check them in a preview before tapping <b>Apply</b>, and they then wait in <b>Review</b> for you to keep or change.</li>
</ol>
<ul>
<li><b>Which AI?</b> Any works. If you don't have one, <b>Google Gemini</b> is a good free choice: sign in at gemini.google.com or in the Gemini app with a Google account. ChatGPT, Microsoft Copilot and Claude work just as well.</li>
<li><b>Your AI account's privacy setting.</b> On free plans, the AI company may use your chats to improve its AI unless you turn that off: in Gemini, <i>Gemini Apps Activity</i>; in ChatGPT, <i>Improve the model for everyone</i>.</li>
<li><b>Reply cut short?</b> Free plans limit how much you can paste. Try again later, or sort some payees by hand first so the list is shorter.</li>
<li><b>Prefer no AI?</b> Sort payees by hand in <b>Review</b> instead.</li>
<li><b>New bank layouts work the same way.</b> The app copies a masked sample (names, numbers and amounts hidden). Your AI replies with a description of the columns, and only that description is loaded back.</li>
</ul>
<p>Step by step, with pictures: <b>Categories with an AI</b> below.</p>`],

  ['ai', 'Categories with an AI (Gemini, ChatGPT…)', `
<p>An AI chat can design categories for you and sort most payees in a few minutes. Open it from the setup categories step, from <b>Review → Sort with AI</b>, or from <b>Settings → Your categories</b>.</p>
<ol>
<li>Describe your situation in a sentence or two (household, business, pets, cars).</li>
<li>Tap <b>Copy request</b>, open <b>your own AI chat</b> (Google Gemini, ChatGPT, Copilot, Claude or another), paste and send.</li>
</ol>
<figure><img src="help/ai-copy.png" alt="The describe box and the Copy request button, highlighted" loading="lazy" width="585" height="747"></figure>
<ol start="3">
<li>Copy the AI's whole reply, paste it into the app and tap <b>Check suggestions</b>.</li>
<li>Check the list. Open a category to see its payees; tap <b>Show transactions</b> under a payee to see its dates, amounts and full statement text, and tap one for all its details. Nothing changes until you tap <b>Apply</b>.</li>
<li>The AI's answers become <b>best guesses</b>: they count straight away and wait in <b>Review → Check these guesses</b> for you to keep or change. Tap <b>Keep all high-confidence</b> for the ones the AI was sure of.</li>
</ol>
<figure><img src="help/ai-preview.png" alt="Suggested categories with a type label and a Move link highlighted" loading="lazy" width="585" height="870"><figcaption>× deletes a category; its payees go to Review.</figcaption></figure>
<ul>
<li><b>Types:</b> essential (needed), discretionary (optional), income, capital (savings, super, tax, loan principal; not spending). Budget and the essentials figures use them. You can change essential or discretionary later (see <b>Essential or discretionary</b>).</li>
<li><b>What is sent:</b> payee names, sample statement text, in or out, and how often. Optional rough yearly sizes. No exact amounts, dates, balances or account numbers; payments to and from people are left out. You do the copying, so nothing leaves the app by itself.</li>
<li>Choices you made yourself are never overwritten.</li>
<li>Later, after new statements, run it again: it sends only payees still unsorted and uses your categories.</li>
<li>If the AI changes payee names, those lines are skipped. Ask it to keep the PAYEE KEY exactly.</li>
<li>The request asks the AI to search the web for payees it doesn't recognise and to say how sure it is (high, medium or low). Claude and ChatGPT can search the web when it's turned on in the chat. The search is done by the AI, not by this app.</li>
</ul>`],

  ['overview', 'Overview and category pages', `
<ul>
<li>Choose the period with the chips at the top: this month, quarter, 12 months, financial year, a calendar year, or <b>Custom…</b> dates.</li>
<li>Filter by account, and with or without trips.</li>
<li><b>Living spending</b> leaves out transfers, capital, tax and one-offs, so it shows normal spending.</li>
<li>Tap any group or category to open its page: a trend chart (Week, Month, Quarter or FY), totals, a financial year × quarter table, top payees and transactions.</li>
<li>The <b>On trips</b> tile shows only when there's trip spending in the period, and the <b>One-offs</b> tiles only when there are one-offs. Charts show a trip line only when there's trip spending.</li>
<li>Charts are lines by default. To use bars instead: <b>Settings → Features → Charts</b>. Tap a point (or bar) for its figures. Budget tracking is always a line.</li>
<li>The back arrow returns to where you were.</li>
</ul>`],

  ['tx', 'Transactions', `
<ul>
<li>Search by payee, amount or note. Filter by category (the category button), trip, account and period: <b>This month</b>, <b>Last month</b>, 1/3/6/12 months, <b>All</b> or <b>Dates…</b>.</li>
<li>"Months" count back from your newest statement, not today.</li>
<li>Tap a transaction to see its details and change its category, trip, one-off flag or note. <b>Reset to automatic</b> undoes your changes.</li>
<li>Spending shows without a sign; money in is green with a +.</li>
<li><b>Balance after</b> is the account balance straight after that transaction, as printed on the statement.</li>
<li><b>Select several</b> lets you give many transactions one category, or put them on a trip with <b>Trip…</b>.</li>
</ul>`],

  ['budget', 'Budget', `
<ol>
<li>Open the <b>Budget</b> tab. It starts at your average monthly spending for the last 12 months, without one-offs.</li>
<li>Drag the slider to set a monthly target. Essentials stay at their average; discretionary categories shrink first.</li>
<li>Tap any amount to set your own (it then stays fixed). Leave it blank to go back to automatic.</li>
<li>Tap <b>Save budget</b> to turn on tracking.</li>
</ol>
<p>The <b>Ideas</b> list suggests where savings are most likely.</p>`],

  ['budcard', 'Budget check (how this month is going)', `
<p>Once a budget is saved, a <b>Budget check</b> bar sits at the top of <b>Overview</b>: discretionary % used and whether you're under or over pace. Tap it to open the full Budget check, so you can decide before you spend.</p>
<ul>
<li><b>Discretionary</b> and <b>Whole budget</b> (essentials included) at the top, then each discretionary category. The ones you usually use most often are at the top, so the order stays about the same each month.</li>
<li><b>Too many categories?</b> Tap <b>×</b> on a category to hide it from Budget check (<b>Undo</b> appears for a few seconds). It stays in your budget and in the totals. To show it again: tap <b>N hidden · show</b> at the bottom of Budget check, or open the category's page (tap it on Overview) and tap <b>show</b> next to “Hidden from Budget check”.</li>
<li><b>Change a budget here:</b> tap <b>✎</b> on a category and type the new monthly amount. Your monthly total goes up or down by the difference; every other category keeps its amount. Leave it blank to go back to the automatic amount. It's the same as setting your own amount on the Budget page, so moving the Budget slider won't change it.</li>
<li><b>% used</b> = spent so far ÷ the month's budget. The bar turns red past 100%.</li>
<li><b>Under or over pace</b> compares what you've spent with where you'd be by now at an even pace through the month. The small mark on each bar is that point. Regular bills count on their due dates, so a bill early in the month doesn't make you look over.</li>
<li>Green: on or under pace. Amber: over pace but still within the month's budget. Red: over the month's budget.</li>
<li>Tap a line to see its transactions this month, newest first. The total there matches the card. <b>Open in History</b> shows the same in the full list with its filters.</li>
<li><b>As at</b> is the date of your newest transaction, not today. The card only knows what's in the statements you've loaded: load a transaction update from ING for an up-to-date figure. Pending card payments aren't on a statement yet.</li>
<li>One-offs aren't counted, the same as Budget.</li>
<li>Small budgets jump around: one purchase can move a $40 line from under to over. The Discretionary total is the steadier guide. A planned big purchase early in the month will also show as over pace for a while.</li>
</ul>`],

  ['flex', 'Essential or discretionary', `
<p>Each household spending category counts as <b>essential</b> (needed, such as groceries and power) or <b>discretionary</b> (optional, such as dining out). Budget uses this: essentials stay at their average when you lower your target, and discretionary categories shrink first. The Essentials and Discretionary totals on Overview use it too.</p>
<ul>
<li><b>To see or change one category:</b> Settings → Your categories, open a group and tap the tag next to the category. It switches between essential and discretionary.</li>
<li>You can also tap <b>change</b> under the name on a category's page (tap a category on Overview), or tap the tag on a line in Budget.</li>
<li><b>A whole group:</b> in Settings → Your categories, open the group and tap <b>Make all in this group: essential</b> or <b>discretionary</b>.</li>
<li><b>Discretionary · not set</b> means the category hasn't been given a type yet. Budget treats it as discretionary. Overview shows its total on a separate “Not set” line. Tap the tag to set it.</li>
<li>A change applies at once to all your past figures and to Budget. Amounts you set yourself in Budget stay as they are.</li>
<li>Business categories, income, capital and transfers have no tag: they aren't household spending.</li>
<li>Spending on a trip always counts as discretionary.</li>
</ul>`],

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
<li><b>Trips are found from where you spent.</b> Most card purchases show a town. The app looks it up in a built-in list of Australian places (on the device, no internet) and works out how far it is from home.</li>
<li><b>Home:</b> guessed from where you spend most often. Check it on the Trips tab (<b>That's right</b> or <b>Change</b>). Add <b>another usual place</b>, such as a holiday house or where you work, so spending there isn't a trip.</li>
<li><b>Possible trips:</b> card spending 100 km or more from home (or overseas) on 2 or more days. Tap <b>OK</b> to add it, <b>Change</b> to fix the name or dates, or <b>Not a trip</b>. Nothing is tagged until you say OK.</li>
<li><b>Overseas:</b> a card purchase in another currency (the statement says “Foreign currency amount NZD …”) means you were overseas, wherever that town is. The trip is named after the country, worked out from the currency (NZD = New Zealand; EUR shows as Europe). Online purchases in another currency, such as subscriptions and bookings, don't count. International transaction fees on the trip dates join the trip.</li>
<li><b>What's tagged</b> on the trip dates: card spending 100 km or more from home, such as fuel, meals and groceries there; on the first and last day, spending 30 km or more away (the drive there and back); and bookings with no town, like flights or campsites.</li>
<li><b>What's left out:</b> phone, internet and other bills, BPAY, direct debits, transfers, payees you pay most months, spending near home, and online shops (they show their head-office city, not where you were).</li>
<li><b>Trips → + Add a trip</b>: give it a name and first and last day.</li>
<li><b>Join these trips?</b> If two trips you saved now look like one (you didn't come home in between), the Trips tab suggests joining them. Tap <b>Join</b> or <b>Keep separate</b>.</li>
<li>The list of places is from <b>GeoNames</b> (geonames.org), licensed CC BY 4.0.</li>
<li><b>A stack at once:</b> in <b>Transactions</b>, pick the dates (<b>Dates…</b>), tap <b>Select several</b>, then <b>Select all shown</b>, untick any that don't belong and tap <b>Trip…</b>. Choose a trip, or <b>New trip…</b> (its dates are filled in from your selection). Use this for things the dates miss, like bookings paid weeks before or spending from another account.</li>
<li>Use <b>With trips / No trips / Trips only</b> on Overview to see their effect.</li>
</ul>`],

  ['tripend', 'When a trip ends', `
<p>A trip keeps going until one of these happens:</p>
<ol>
<li><b>You spend near home in an in-person category.</b> Near home means within 30 km (the first-and-last-day distance). In-person categories are ones where you have to be there: fuel, groceries, cafes and dining, takeaway, alcohol, pharmacy and medical, hardware, haircuts. A coffee or a fill-up in Brisbane means you're back.</li>
<li><b>Several days in a row with no spending away</b> (5 by default). Days you didn't use your card at all don't end a trip until there are that many in a row.</li>
</ol>
<ul>
<li><b>These never mean you're home:</b> phone, internet, power and water, insurance, subscriptions, online shopping, direct debits, BPAY and transfers. They're charged wherever you are.</li>
<li><b>Choose the in-person categories:</b> Settings → Your categories: tap <b>in person</b> / <b>not in person</b> next to a category (or on the category's page). Categories start from their names; check them once, because your names may differ.</li>
<li><b>Change the number of days:</b> Trips → <b>A trip is → Change</b> (or Settings → Trips). Raise it if you camp or pay cash for days at a time; lower it if separate trips are being joined.</li>
<li><b>Cash isn't on a statement.</b> If you pay cash at home and use the card only away, the app can't see you came home. Use <b>Not a trip</b>, or fix the dates with <b>Change</b>.</li>
<li>Saved trips keep their dates. When two of them now look like one, the Trips tab suggests <b>Join these trips?</b></li>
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
<li>Tap <b>Download Excel file</b>, then <b>Open</b>. Use the share icon in Numbers (or the preview) to email it or save it to Files.</li>
<li>The spreadsheet is not encrypted: send it only to your accountant.</li>
</ol>
<ul>
<li><b>Summary</b> has totals by category (income, expenses, capital, transfers). They are formulas, so if your accountant moves a row the totals follow.</li>
<li><b>Transactions</b> lists every transaction with its category. <b>Check</b> should show a difference of 0.00; if not, a statement is missing.</li>
<li>No GST is shown.</li>
</ul>`],

  ['categories', 'Categories, files and choices', `
<ul>
<li><b>Settings → Your categories</b>: add a category, rename groups and categories, or <b>Sort with AI</b>.</li>
<li><b>Categories file</b>: your categories and payee rules. <b>Replace</b> loads a new version; <b>Export</b> saves the current one (keep it private).</li>
<li><b>Transaction spreadsheet</b>: your past transactions with agreed categories, matched by account, amount and date.</li>
<li><b>Your payee choices</b>: payees you set with "Always" or with an AI. Tap × to remove one.</li>
<li><b>Your "Always for" texts</b>: shortened texts that cover every payee containing them, like "AMPOL". Tap × to remove one; its payees go back to how they were.</li>
<li>Which wins: your edit to one transaction, then payee choices, then the spreadsheet, then "Always for" texts (the longest, most specific first), then the file's rules.</li>
<li><b>Deleting a category in use:</b> Settings → Your categories → <b>delete</b>. You choose the category its transactions move to; your payee choices, “Always for” texts, rules and budget amount for it move too.</li>
<li><b>A category's type</b> (spending, income or capital) is set when you add it and can't be changed. To change it, add a new category with the right type, then delete the old one and move its transactions to the new one.</li>
<li><b>Investments and trading must be Capital</b>, or they count as spending. Settings warns you if a category named investment, trading, shares, crypto or super isn't Capital.</li>
</ul>`],

  ['business', 'Business accounts', `
<p>For a business with its own bank accounts (for example a sole trader). Turn on <b>Settings → Features → Business accounts</b>, then switch on each account that belongs to the business.</p>
<ul>
<li><b>Own categories:</b> business accounts use only categories in groups whose names start with <b>Business</b>. A standard set (sales, supplies, vehicle, phone, software, fees…) is added when you mark the first account; rename or add more in Settings → Your categories. Household accounts never use them.</li>
<li><b>Kept apart:</b> business spending and income are left out of household spending, <b>Budget</b> and month tracking.</li>
<li><b>Household / Business</b> switch at the top of Overview and Transactions shows one side at a time.</li>
<li><b>Payee choices are kept apart:</b> Officeworks can be Office supplies for the business and Stationery at home. Review marks business payees with a <b>Business</b> tag and suggests business categories.</li>
<li><b>Owner drawings</b> (business to you) and <b>Owner funds in</b> (you to the business) are found from matching transfers between the two sides. They are shown on Overview, tagged in Transactions, and named in the accountant spreadsheet. They aren't spending or income.</li>
<li>Business accounts are never tagged to trips automatically.</li>
<li>Money into a business account gets a best guess of your sales category, to check in Review.</li>
<li>The accountant spreadsheet starts on the business account.</li>
<li>With Sort with AI, business payees are sent as <b>biz:NAME</b> so the AI puts them in Business groups.</li>
</ul>`],

  ['passphrase', 'Your passphrase: where it\'s used', `
<p>You choose one passphrase when you set up the app: your <b>app passphrase</b>. It's new and just for this app, and can be anything (4 random words is best: tap <b>Suggest one for me</b>).</p>
<ul>
<li><b>It encrypts your data on this device.</b> Your transactions are stored locked with it.</li>
<li><b>Opening the app.</b> Normally the app opens straight in, protected by your device's own lock (Face ID or code), so you aren't asked. It asks for the passphrase only if you turn on <b>Settings → Security → ask every time</b>, or if the app can't open automatically.</li>
<li><b>Backups.</b> Each time you back up, you choose: <b>your app passphrase</b> (recommended: one passphrase to remember, and the app checks you typed it correctly) or <b>a different passphrase just for that backup</b> (write it down with the backup's date; the app keeps no record of it).</li>
<li><b>Restoring.</b> You type the passphrase that backup was made with, usually your app passphrase.</li>
<li><b>Changing it</b> (Settings → Security → Change passphrase) changes it for the app from then on. <b>Older backups still need the passphrase they were made with</b>, so make a fresh backup after changing it.</li>
<li><b>Forgotten?</b> Nobody can recover it, including us. That's what keeps your data private. Keep it written down somewhere safe.</li>
</ul>
<h4>Letting your device save it</h4>
<p>Your phone or browser may offer to save the passphrase. That's optional and fine on your own device. It's saved under this app's web address, <b class="nolig">muz4x4.github.io</b>, with the name <b>Muz Spend Analyser</b>, so you can tell it apart from other apps at the same address. It can then fill in the passphrase when the app asks, and in the backup and restore boxes. Anyone who can unlock your device could look it up, so write it down as well.</p>`],

  ['backup', 'Backups', `
<p><b>Why:</b> your data lives on this device. Unless you connect Google Drive, there's no cloud copy. If this phone or iPad is lost, replaced or reset, or Safari clears its storage, a backup is the only way to get your categories, choices, notes, trips and budget back. The app reminds you on Overview after a lot of work (loading statements, sorting with AI, about 25 review changes, saving a budget) or after a month with changes. <b>Later</b> waits a week, or until you've done more.</p>
<h4>Making a backup</h4>
<ol>
<li><b>Settings → Data → Export encrypted backup</b> (or <b>Back up now</b> on the reminder).</li>
<li>Choose the passphrase for the file: <b>My app passphrase</b> (recommended; the app checks it's right) or <b>A different passphrase just for this backup</b> (type it twice, or tap <b>Suggest one for me</b>, and write it down with the backup's date). Without it the file can't be opened, by anyone, including the developer. See <b>Your passphrase: where it's used</b>.</li>
<li>Tap <b>Save</b>, then <b>Download</b>. The file goes to the Files app → <b>Downloads</b> in iCloud Drive, which keeps it safe if this device is lost.</li>
</ol>
<p>The backup holds everything: transactions, categories file, payee choices and rules, notes, trips, budget, saved CSV layouts, spreadsheet and settings. It's encrypted (AES-256) and compressed, so even years of data make a small file.</p>
<p>A backup file leaves your device only if you move it yourself. For backups that make themselves, see <b>Google Drive backup</b> below.</p>
<h4>Restoring</h4>
<ol>
<li><b>Settings → Data → Restore from backup</b>, pick the file and enter the passphrase it was made with: usually your app passphrase, or the one you chose for that backup (even if this device now uses a different one). Your device may offer to fill it in.</li>
<li>The app shows when the backup was made, and warns you if this device has newer changes that would be lost.</li>
<li>Everything comes back, except two settings that belong to the device: <b>Face ID unlock</b> and <b>open without passphrase</b>. Switch them on again in Settings → Security if you use them.</li>
</ol>
<h4>Moving your data to another device (iPhone to iPad, or a new phone)</h4>
<ol>
<li>On the device that has your data: <b>Settings → Data → Export encrypted backup</b>. Save the file to iCloud Drive, or AirDrop it to the other device.</li>
<li>On the other device: open the app (install it from the same address), create a passphrase, then <b>Settings → Data → Restore from backup</b>, pick the file and enter the backup's passphrase.</li>
</ol>
<ul>
<li><b>A restore replaces everything</b> on that device with the backup. It's a copy, not a sync or a merge: changes made on one device don't reach the other.</li>
<li>To use two devices, turn on <b>syncing</b> (below). Without it, pick one to work on: changes on the other are lost at the next restore.</li>
<li>Backups made with this version need this version or newer to open, so update the app on both devices first (it updates itself when online).</li>
<li>The file moves only the way you choose (iCloud Drive, AirDrop, a cable). Or connect Google Drive on both devices, then restore the first one's backup on the second.</li>
</ul>`],

  ['drive', 'Google Drive backup', `
<p>The app can keep encrypted backups in <b>your own</b> Google Drive, by itself. It's off until you turn it on.</p>
<h4>Turning it on</h4>
<ol>
<li><b>Ask first.</b> Google lets in only people on this app's list, so ask the person who gave you the app to add your Google account.</li>
<li><b>Settings → Data → Google Drive backup → Connect</b>, type your app passphrase, then sign in to Google and allow the app to keep its own files.</li>
</ol>
<h4>How it works</h4>
<ul>
<li>It backs up about 20 seconds after you stop making changes, while the app is open and online. <b>Back up now</b> does it straight away.</li>
<li>It keeps the <b>newest 7 from each device</b>, in the folder <b>Muz Spend Analyser</b>. A day's later automatic backup replaces its earlier one. Old ones go to the Drive bin.</li>
<li><b>Restore</b> lists the backups from all your devices. It asks for the passphrase, shows what's inside, then replaces everything on this device.</li>
<li><b>A backup isn't syncing.</b> To keep devices the same, see <b>Syncing your devices</b> below.</li>
<li>Google's sign-in lasts about an hour. The app renews it by going to Google and straight back when you're not using it, or at the lock screen if the passphrase lock is on. If it can't, Overview asks you to sign in.</li>
<li>After you <b>change your passphrase</b>, new backups use the new one. Older backups still need the old one.</li>
<li><b>Disconnect</b> stops the backups, and syncing on this device. Those already in your Drive stay until you delete them there.</li>
</ul>`],

  ['sync', 'Syncing your devices', `
<p>Keeps your own devices the same, through your own Google Drive. It's off until you turn it on for each device.</p>
<h4>Turning it on</h4>
<ol>
<li>Start on the device that has your data: connect <b>Google Drive backup</b>, then <b>Settings → Data → Sync this device → Turn on</b>.</li>
<li>On each other device, connect the <b>same Google account</b>, then turn syncing on there. Type the app passphrase from the first device.</li>
<li>If that device already has data, choose <b>Use the synced data</b> or <b>Combine both</b>. It's backed up to your Drive first.</li>
</ol>
<h4>How it works</h4>
<ul>
<li>Changes are sent a few seconds after you make them and looked for about once a minute, while the app is open and online. The app waits until you've finished what's on screen.</li>
<li>Changes made <b>offline</b> wait on the device and are sent by themselves once it's back online, usually within seconds. If the sign stays red, tap it to see why.</li>
<li>The sign beside the version number shows how it's going. Tap it for details. <b>Synced</b> means your other devices can get every change made here.</li>
<li><b>Statements, transactions, choices, categories, notes, trips and budget</b> all sync. The same statement loaded on two devices counts once.</li>
<li><b>If two devices change the same thing while apart, the later change wins.</b> Changes to different things are all kept.</li>
<li><b>Deleting something, or restoring a backup, does it on every synced device.</b></li>
<li><b>Syncing isn't a backup:</b> a mistake syncs too. The backups in your Drive carry on as well.</li>
<li>Each device keeps its own passphrase, Face ID and lock settings. If you change the passphrase on one, the others ask for the new one before they sync again.</li>
<li>The synced files are encrypted before they leave, like the backups. They're in the folder <b>Muz Spend Analyser</b>. If they're deleted, a synced device makes them again.</li>
<li><b>Reset app</b> clears only that device.</li>
</ul>`],

  ['update', 'Updating the app', `
<ol>
<li><b>New versions arrive by themselves</b> when you're online. The app switches when you open it, come back to it, or haven't touched it for 10 seconds.</li>
<li>It <b>waits</b> while something is saving, typed, ticked, open or not finished. A bar at the top then says what it's waiting for, with <b>Update now</b>.</li>
<li>If the app asks for your passphrase, it switches while it's locked, so you never have to unlock twice.</li>
<li>To check straight away, tap the <b>version number</b> at the top. It changes colour when a new version is ready.</li>
<li><b>Stuck on an old version?</b> Close the app fully (swipe it away) and open it again. Never remove the app from your Home Screen to update it: that deletes your data.</li>
</ol>`],

  ['trouble', 'Troubleshooting', `
<ul>
<li><b>"The numbers don't add up" for a statement:</b> the PDF couldn't be read reliably. Try downloading it again; if it still fails, send a screenshot.</li>
<li><b>A feature described here is missing:</b> the app hasn't updated yet. Tap the version number at the top, or close the app fully and open it again.</li>
<li><b>Spreadsheet doesn't open:</b> after <b>Download Excel file</b>, tap <b>Open</b> in the panel that appears.</li>
<li><b>A regular payment shows as stopped:</b> load the latest interim statement.</li>
<li><b>Totals look low:</b> check the Statements tab for gaps and load the missing statements.</li>
<li><b>A trip is found that wasn't a trip</b> (or home is wrong): check <b>Trips → Home</b>, add another usual place, or tap <b>Not a trip</b>.</li>
<li><b>A trip purchase isn't tagged:</b> some statements cut the town off. Tap the transaction and choose the trip, or use <b>Select several → Trip…</b>.</li>
<li><b>Wrong category everywhere for one payee:</b> tap one of its transactions, choose the right category and keep <b>Always</b> ticked.</li>
<li><b>“Your data couldn't be opened”:</b> nothing has been deleted. Tap <b>Try again</b>, then close and reopen the app, then restart the device. Only erase and restore a backup if it still won't open.</li>
<li><b>“Your last change wasn't saved”:</b> usually the app is open in two windows or tabs, and the other one saved first. Tap <b>Reload</b>, make the change again, and keep one window open.</li>
<li><b>Data gone after a reset or new device:</b> restore from your backup.</li>
</ul>`],

  ['credits', 'Licences and credits', `
<p>${OWN_RISK}</p>
<p>All rights reserved. Other people's work in this app keeps its own licence:</p>
<ul>
<li><b>pdf.js</b> by Mozilla reads the PDFs. Apache License 2.0.</li>
<li><b>EFF Short Wordlist</b> by the Electronic Frontier Foundation (eff.org/dice) suggests passphrases. CC BY 3.0 US. A few words were removed.</li>
<li><b>GeoNames</b> (geonames.org) supplies the Australian place names and locations. CC BY 4.0. Filtered and simplified.</li>
</ul>
<button class="linkbtn" data-act="licence">Show the Apache licence</button>`],
];
