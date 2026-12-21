# Backup file format, version 2

The file `money.moneyapp` is JSON text:

| Field | Meaning |
|---|---|
| `format`, `version` | `moneyapp-backup`, `2` (or `1`, see below) |
| `created` | UTC time, ISO 8601 |
| `iterations`, `salt` | PBKDF2 settings; the salt is 16 bytes in base64 |
| `iv` | 12 random bytes in base64, new for every backup |
| `data` | AES-256-GCM ciphertext followed by its 16-byte tag, in base64 |

- Key: PBKDF2-HMAC-SHA256 of the password (UTF-8, Unicode NFC), 32 bytes.
- Additional authenticated data: the UTF-8 string `format|version|created|iterations|salt|iv`, using the exact text in the file.
- Version 2: the plaintext is the data as UTF-8 JSON, compressed with gzip (RFC 1952). Version 1: the same JSON without compression.
  Apps read both and write version 2; a browser without `CompressionStream` writes version 1.

The decrypted data is JSON: `{ "schema": 1, "currency": "EUR", "entries": [...], "deleted": {...} }`.

Each entry has `id` (unique text), `n` (order number), `date` (`YYYY-MM-DD`), `time` (`HH:MM` or empty),
`cents` (whole number), `category`, `subcategory`, `from`, `to`, `note`. Money leaves account `from` and arrives in `to`:
only `from` is an expense, only `to` is income, both is a transfer. Opening balances have `opening: true` and an empty date.

`modified` is the UTC time of the entry's last change (empty for imported entries). `deleted` maps the `id` of each deleted entry to
the time it was deleted. To merge two files, keep the version of each entry with the latest time.

## Categories (schema 2)

Once a category was set up, `schema` is `2` and the data also has `categories`. It maps the name used in the entries, or
`category` + line feed + `subcategory`, to `{ "group", "names", "hidden", "modified" }`:

- `group`: `expense`, `income`, `transfer`, `investment`, `refund`, `correction`, or empty if not chosen (always empty for subcategories).
  It decides what an entry with only one account counts as. Money spent in an investment category is invested, other money spent
  is an expense. Money received in a refund or expense category reduces expenses, other money received is income.
  Corrections change the balance only.
- `names`: names to show instead; the key is empty for a new name, or a language code such as `en` or `de`.
- `hidden`: no longer offered for new entries.

Entries always keep the original name, so renaming changes no entry. When merging, the latest `modified` wins for each category.

## Investments (schema 3)

Once the desktop app saved broker data, `schema` is `3` and the data has `categories` (possibly empty) and `investments`. It maps an
id to a record with at least `modified`; when merging, the latest one wins. A deleted record is `{ "deleted": true, "modified" }`.
Apps that do not use these records must keep them unchanged. Numbers are text with a decimal point, so nothing is rounded.

- From an export (`source` names the importer, such as `trade-republic`): `broker`, `when`, `type` (`Buy`, `Sell`, `Dividend`, `Interest`,
  `Transfer`, `Internal`, `Fee`, `Tax`, `SharesOut`, `SharesIn`, or `Unknown` if the line was not understood), `isin`, `name`, `shares`,
  `cash` (change of the cash balance after fee and tax), `fee`, `tax`, `price`, `value`, `partner`, `partnerAccount`, `text`, `planned`
  (bought by a savings plan), and `original`: the line of the export by column name, so that it can be read again later.
- Typed by the user (`source` is `own`): `broker`, `date`, `type`, `isin`, `name`, `shares`, `amount`, `tax`, `plan`, `entered`, and `known`,
  the time of the broker's last exported line at that moment. It counts only until an export covers it.
- `prices|latest` (`source` is `prices`): `values` maps an ISIN to its last known `price` in euros and the local `time` of that price.

`invest.js` works out the holdings from these records.

`decrypt.mjs` opens a backup using only Node.js and `core.js`.
