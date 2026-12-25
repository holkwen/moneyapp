# Money

A personal expense tracker that runs in the browser and can be added to a phone's home screen. You enter your own
expenses, income and transfers by hand, and it shows your account balances and monthly totals.

**App:** https://holkwen.github.io/moneyapp/

**Windows 11 app:** [moneyapp-desktop](https://github.com/holkwen/moneyapp-desktop) — a desktop app for household finances, with reports, comparison against your bank's exports, and investments. It shares the same encrypted file, `money.moneyapp`.

**New here?** [Getting started](GUIDE.md) explains installing it on a phone, the first steps, and saving your data.

This is a private hobby project. It is not a bank, a payment service or a shop, and it is not affiliated with one.
It never asks for bank details, card numbers, or the password of any other account, and it cannot move money.

## Where your data goes

- **On your device.** Entries are stored in your browser's own storage (IndexedDB). That is enough to use the app,
  including offline. There is no user account and no server belonging to this project.
- **In a file, if you save one.** The app can save everything to one encrypted file, `money.moneyapp`, in the place you choose.
- **In your own Google Drive, if you turn on automatic sync.** See below. It is off until you set it up.

The app sends your entries nowhere else. It has no analytics, advertising, tracking or third-party libraries.
The browser enforces this too: the content security policy in `index.html` only allows connections to the app's own site
and to Google's script service, which the optional sync uses.

The app's files are hosted on GitHub Pages, so GitHub sees ordinary page requests, as with any website. It does not see your entries.

## Why the app asks for a password

- **Backup password:** you invent it yourself, and it encrypts your file on your device before the file is saved or synced.
  The password is never sent anywhere, and nobody can recover it, so keep it in a password manager.
- **Access key:** only for automatic sync. It is a random value you create for your own script, so that nobody else can use it.

Do not enter the password of your bank, Google or any other account. The app has no use for it.

## Automatic sync (optional)

Without sync, the app works fully: you save and open the file yourself. In Edge and Chrome on a PC, it can also stay connected
to a file on your disk.

A web page cannot read or write a file in Google Drive by itself. `sync/Code.gs` is a small script that you install in
**your own** Google account to do that, so that several devices share one file:

- It reads and writes only `money.moneyapp`. Google asks for access to the whole Drive because scripts like this have no narrower choice.
- It receives only the encrypted file, never the password, so it cannot read your entries.
- It refuses every request without your access key.
- The app contacts only the script address that you enter. You can turn sync off at any time.

Setup is described in [`sync/README.md`](sync/README.md).

## Security

- Files are encrypted with AES-256-GCM. The key is derived from your password with PBKDF2-SHA-256 (600,000 rounds). Damaged or altered
  files are rejected. The format is documented in [`FORMAT.md`](FORMAT.md).
- Entries inside the app are **not** additionally encrypted. They are protected by your device's lock, like those of most apps.
- The browser can delete its storage, for example when you remove the home screen icon. Save the file or use sync.

## Features

- Expenses, income and transfers with categories, accounts and notes
- Monthly and yearly reports: income, expenses, savings, and spending by category
- Correcting an account's balance without counting it as income or an expense (tap the account)
- Recurring payments such as rent, salary and subscriptions, added by the app when they are due, and the lowest balance they lead to in the next 31 days
- Search, editing and undo
- Merging of changes from several devices, keeping the latest version of each entry
- Accounts in other currencies, cryptocurrencies or anything else you count, and transfers between them at the rate you enter
- Import of AndroMoney CSV exports
- A first set of common categories, and groups that decide what counts as an expense, refund or investment

Each file has one main currency, used for reports and totals. Exchange rates are only what you type in: the app never looks them up online. The interface supports 18 European languages (automatically matching your browser, switchable anytime under **Backup > Language**). The common categories are shown in the app's language, too.

## For developers

Plain JavaScript without a build step. Node.js is only needed to run it locally, for the tests, or for `decrypt.mjs`.

| File | Purpose |
|---|---|
| `core.js` | Rules, import, encryption and merging |
| `invest.js` | Holdings worked out from broker records |
| `recur.js`, `recurring-cases.json`, `outlook-cases.json` | Dates of recurring payments, what they do to balances, and test cases shared with the desktop app |
| `store.js` | Storage in the browser |
| `app.js` | User interface and sync |
| `i18n.js`, `locales/*.json` | UI translations (18 languages) |
| `sw.js` | Offline copy of the app's files. Change `VERSION` in it whenever an app file changes |
| `sync/Code.gs` | The optional Google Apps Script |
| `decrypt.mjs` | Opens a saved file without the app: `node decrypt.mjs money.moneyapp` |

- Run locally: `node serve.mjs`, then open http://localhost:8080 (or `start.cmd` on Windows)
- Test: `node test.mjs`

## Support

This is a hobby project, shared as it is, without guaranteed support. Problems can be reported under [Issues](https://github.com/holkwen/moneyapp/issues).
They are public: never post your file, password, access key, sync address or real amounts.

## License

[MIT](LICENSE)
