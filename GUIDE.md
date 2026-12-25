# Getting started

Money is a personal expense tracker. You type in what you spend and earn, and it shows your balances and monthly totals.
There is no account to create. What you enter stays on your device unless you save a file or set up sync.

## 1. Put it on your device

Open **https://holkwen.github.io/moneyapp/** and install it. After that it works offline, too.

- **iPhone and iPad:** open the address in Safari, tap **Share**, then **Add to Home Screen**. Open the app from the home screen
  *before* you enter anything: it keeps its own data there, so entries made in Safari would not appear in it. Safari can also
  delete the data of websites you have not used for a while.
- **Android:** open it in Chrome, then menu **⋮ > Add to home screen** (or **Install app**). The app has been used on an iPhone and on
  Windows, but not yet tested on a real Android phone, so reports are welcome.
- **PC:** it runs in any current browser. Edge and Chrome can install it from the address bar, and can stay connected to a file on your disk.

Do not use a private window, because the browser deletes its data when you close it.

## 2. Start

| Start | Add an entry | Reports |
|---|---|---|
| <img src="docs/1-start.png" width="240" alt="The start page with currency, first account and its balance"> | <img src="docs/2-add.png" width="240" alt="The form for a new entry"> | <img src="docs/3-reports.png" width="240" alt="The report of one month"> |

1. Choose your **main currency**. Reports and totals use it, and it cannot be changed later. Accounts in other currencies come afterwards.
2. Name your **first account**, such as Checking or Cash, and enter the balance it has now.
3. Leave **Add common categories** ticked for a first set to choose from, or start without any.

More accounts, such as a credit card or savings, are added under **Accounts**. A credit card starts with 0, or with what you owe:
add it, tap it, and use **Correct balance** with **Below zero**.

## 3. Everyday use

- **Expense** and **Income:** amount, category, account, **Save**. Your most frequent categories appear as buttons.
- **Transfer:** money between two of your own accounts, such as withdrawing cash or paying the credit card bill. It is neither income nor an expense.
- **Refund:** enter money you got back as **Income** in the category **Refunds**. It then reduces your expenses.
- **Investment:** enter the money as an **Expense** in the category **Investments**. Reports show it separately from your spending.
- **New category:** choose **＋ New…** in the category list.
- **Change or delete:** find the entry under **History** and tap it.
- **The balance does not match your bank:** enter what is missing first. Then tap the account under **Accounts** and enter the real balance.

**Backup > Categories** shows what each category counts as: expense, income, refund or investment. You can change that, and hide categories
you do not need. Under **Backup > Language**, you can switch between 18 European languages (it starts in your browser's language automatically).
**Start page**, just below, is the page the app opens with: **Add**, **History**, **Reports** or **Accounts**. Each device has its own.

### Recurring payments

Rent, salary, subscriptions or monthly savings need to be entered only once. Choose **Repeats** in the form for a new entry, or in an entry you already have.

- **How often:** weekly, monthly, yearly, or on the last working day of the month. **Interval** 3 with **Monthly** means every quarter.
- **On days off:** a payment planned for a weekend moves to the next or the previous working day, or keeps its date. In euros, bank holidays such as Good Friday count as days off, too.
- **Ask me first:** for amounts that vary, such as electricity. The app shows the payment when it is due, and you confirm it, change the amount, or skip it.
- **Credit card:** if your card collects its balance from your checking account every month, enter that once as a **Transfer** from the checking account to the card, choose when it **Repeats**, and tick **Pay all that is owed**. The app then works out the amount from the card's balance, warns you if the checking account may not have enough, and lets you confirm the amount when it is due. What you still buy with the card until then is added as you enter it.
- **Accounts > Recurring payments** lists them all, and what comes in the next 31 days. It also shows each account's balance after every payment, and the lowest one, to help you keep enough money on it. On the same day, expenses count before income. Everyday spending is not included, so leave a margin. If an account may fall below zero, the app says so under **Add** and **Accounts**. **Accounts** shows what each account and all together should have at the end of the month. Tap a recurring payment to change, pause or delete it. Past entries stay as they are.

Entries are added when you open the app, also those due while it was closed. Before their day, they do not count in your balances. Recurring payments work with accounts in your main currency.

Update the app on **all** your devices before you set up the first one, and again before you first use **Pay all that is owed**: older versions cannot open the file after that, and say so.

### Several currencies

Each account can have its own currency: under **Accounts > Add an account**, choose one of the common currencies or cryptocurrencies, or **Other currency…**
for anything else, with a short code of your own. Give the exchange rate once. An account keeps its currency.

- **Transfer between currencies:** enter what you sent, then either what arrived or the rate. The other one is worked out. Tap **1 EUR =** to turn the rate round.
- **Expense or income:** enter the amount in the account's currency. The app suggests your last rate, which you can change.
- **Reports** are in your main currency. Each entry keeps the rate it was made with, so past months never change.
- **Balances** show both the account's currency and its value at your newest rate. Update a rate under **Accounts > Exchange rates**.

Rates are only what you type in. The app never looks them up online.

Update the app on **all** your devices before you add the first account in another currency: older versions cannot open the file after that, and say so.

## 4. Save your data

**Do this early.** Until you save a file, your entries exist only in this one app. They are gone if you delete it, lose the phone, or clear the browser's data.

1. Under **Backup**, choose a password with at least 12 characters and keep it in a password manager. It encrypts the file.
   **Nobody can recover it**, and without it the file cannot be opened.
2. Save the file, which is called `money.moneyapp`. The app offers what your browser supports: **Save file** lets you choose a place, such as iCloud Drive or
   Google Drive. **Download file** puts it into your downloads, so move a copy somewhere safe. **Create a new file** (Edge and Chrome on a PC) stays connected to it.
3. Test it once with **Check or merge a file**.

A red number next to **Backup** counts the changes that are not in the file yet.

**Several devices, or no saving by hand:** the app can sync by itself through your own Google Drive. You set this up once on a PC,
as described in [`sync/README.md`](sync/README.md).

## Questions

**How do I move to a new phone?** Save the file on the old one. Install the app on the new one and choose **Restore a backup**. With sync, connect the new phone afterwards as well.

**I forgot the password.** The file cannot be opened any more. If the app itself still has your entries, set a new one with **Backup > Change backup password** and save the file again. With sync, tap **Sync now** instead.
If that reports another password, because a different device saved in the meantime, delete `money.moneyapp` in Google Drive and tap it again. Every other device then has to open the new
file once with **Check or merge a file**.

**How do I get updates?** The app loads them by itself and shows "A new version of the app is ready" above the tabs, on every page. Tap it to update. Your entries stay.

**Can I import data?** Only from a Money file or an AndroMoney CSV export. After an AndroMoney import, choose under **Backup > Categories**
which categories are refunds and investments, because the export does not say so. The app does not connect to banks.

**Can others see my entries?** Not through this project: it has no server. Anyone who can unlock your device can open the app, though. The [README](README.md) has the details.

**How do I remove everything?** Delete the app from the home screen (in a browser, delete the site's data), and the file wherever you saved it. With sync, also delete the script in your Google account.

## Help and problems

This is a hobby project, shared as it is. There is no guaranteed support, and it comes without any warranty.

You can report a problem under [Issues](https://github.com/holkwen/moneyapp/issues). They are public, so please **never** post your file, password, access key,
sync address, or screenshots with real amounts. Invented figures are enough to show a problem.
