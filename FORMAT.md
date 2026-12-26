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

- From an export (`source` names the importer, such as `my-broker`): `broker`, `when`, `type` (`Buy`, `Sell`, `Dividend`, `Interest`,
  `Transfer`, `Internal`, `Fee`, `Tax`, `SharesOut`, `SharesIn`, or `Unknown` if the line was not understood), `isin`, `name`, `shares`,
  `cash` (change of the cash balance after fee and tax), `fee`, `tax`, `price`, `value`, `partner`, `partnerAccount`, `text`, `planned`
  (bought by a savings plan), and `original`: the line of the export by column name, so that it can be read again later.
- Typed by the user (`source` is `own`): `broker`, `date`, `type`, `isin`, `name`, `shares`, `amount`, `tax`, `plan`, `entered`, and `known`,
  the time of the broker's last exported line at that moment. It counts only until an export covers it.
- `prices|latest` (`source` is `prices`): `values` maps an ISIN to its last known `price` in the main currency and the local `time` of that price.

## Several currencies (schema 4)

Once an account in another currency was added, `schema` is `4` and the data also has `categories`, `investments` (both possibly empty),
`accounts` and `currencies`. `currency` stays the main currency.

- `accounts` maps an account's name to `{ "currency", "modified" }`. Accounts missing there, or with an empty `currency`, are in the main one.
- `currencies` maps a code to `{ "name", "decimals", "rates", "modified" }`. `decimals` (0 to 8) says how small a unit is: 2 for cents, 8 for
  satoshis. `rates` maps a day (`YYYY-MM-DD`) to what one whole unit was worth in the main currency from that day on, as text with a decimal
  point. Only the user enters rates. On a day before the first rate, the first one counts.
- `cents` of an entry is always its value in the main currency, fixed when the entry was made. If `from` or `to` is an account in another
  currency, `fromUnits` or `toUnits` is the exact amount that left or arrived there, as a whole number of units. `cents` can then be 0.
  Balances add up units; everything else uses `cents`. If the units are missing, convert `cents` at the rate of that day.

When merging, the latest `modified` wins for each account and currency; rates entered on different days are all kept.

## Recurring payments (schema 5)

Once a recurring payment was set up, `schema` is `5` and the data also has `categories`, `investments`, `accounts`, `currencies` (all possibly
empty) and `recurring`. It maps a key to a rule; when merging, the latest `modified` wins. A deleted rule is `{ "deleted": true, "modified" }`.

- `start` (`YYYY-MM-DD`), `every` (1 to 99) and `unit` (`week`, `month` or `year`) give the planned dates. Day 31 is the last day in shorter months.
  With `last`, a payment is planned for the last day of the month and happens on its last working day.
- `shift`: what happens if the planned date is not a working day: `next`, `previous` or `keep`. Not working days are Saturdays and Sundays,
  and if the main currency is EUR also 1 January, Good Friday, Easter Monday, 1 May, 25 and 26 December.
- `since`: planned dates before it do not count. `end`: the last planned date that counts, or empty.
- `ask`: the user confirms each payment. `paused`: nothing is due.
- `cents`, `category`, `subcategory`, `from`, `to`, `note`: as in an entry. The accounts are in the main currency.
- `owed` (schema 6, only if `true`): a transfer of all that the account `to` owes, such as the monthly payment of a credit card. `cents` is 0 and `ask` is
  `true`. The amount offered is what the account is below zero at the end of the payment's day, less what was transferred to it since. If that is
  nothing, nothing is asked. `schema` is `6` while there is such a rule.

A payment is due once its date is reached. The app then adds an entry with the `id` `r|key|planned date`, and the planned date at `00:00:00.000Z` as
`modified`. Every device so adds the same entry, and whatever the user changes later wins. If that `id` is in `deleted`, the payment was deleted or
skipped and is not added again. `recur.js` works out the dates, and `recurring-cases.json` has examples to test other programs with.

`invest.js` works out the holdings from these records. It also says what was invested: purchases less sales, and the investment entries that are not
about the same money; and which dividends and interest were not entered. `invested-cases.json` has examples to test other programs with.

`decrypt.mjs` opens a backup using only Node.js and `core.js`.
