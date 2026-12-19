# Money

A small expense tracker that runs in the browser and installs to a phone's home screen. Entries stay on the device
(IndexedDB); backups are encrypted files that other devices can merge and AndroMoneyViewer can open.

- Try it on this PC: `start.cmd` (needs Node.js), then http://localhost:8080
- Test: `node test.mjs` or `node test.mjs "path\to\AndroMoney.csv"`
- Open a backup without either app: `node decrypt.mjs <file>`; the format is in `FORMAT.md`

`core.js` has the rules, encryption and merging; `store.js` saves to the browser; `app.js` is the interface.
For a phone, host these files over HTTPS. After changing any file, also change `VERSION` in `sw.js`.
The category names Возврат and Инвестиции have a special meaning in `core.js` and in the viewer's `Ledger.cs`.
