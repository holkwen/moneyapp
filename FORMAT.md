# Backup file format, version 1

The file `money.moneyapp` is JSON text:

| Field | Meaning |
|---|---|
| `format`, `version` | `moneyapp-backup`, `1` |
| `created` | UTC time, ISO 8601 |
| `iterations`, `salt` | PBKDF2 settings; the salt is 16 bytes in base64 |
| `iv` | 12 random bytes in base64, new for every backup |
| `data` | AES-256-GCM ciphertext followed by its 16-byte tag, in base64 |

- Key: PBKDF2-HMAC-SHA256 of the password (UTF-8, Unicode NFC), 32 bytes.
- Additional authenticated data: the UTF-8 string `format|version|created|iterations|salt|iv`, using the exact text in the file.

The decrypted data is JSON: `{ "schema": 1, "currency": "EUR", "entries": [...], "deleted": {...} }`.

Each entry has `id` (unique text), `n` (order number), `date` (`YYYY-MM-DD`), `time` (`HH:MM` or empty),
`cents` (whole number), `category`, `subcategory`, `from`, `to`, `note`. Money leaves account `from` and arrives in `to`:
only `from` is an expense, only `to` is income, both is a transfer. Opening balances have `opening: true` and an empty date.

`modified` is the UTC time of the entry's last change (empty for imported entries). `deleted` maps the `id` of each deleted entry to
the time it was deleted. To merge two files, keep the version of each entry with the latest time.

`decrypt.mjs` opens a backup using only Node.js and `core.js`.
