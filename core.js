// Data rules and the encrypted backup format. No browser UI here, so Node can test it.
// An entry: { id, n, date: "YYYY-MM-DD", time: "HH:MM" | "", cents, category, subcategory, from, to, note, modified }
// Money leaves `from` and arrives in `to`. Both set = transfer. Opening balances also have opening: true.
// `cents` is always the value in the main currency. For an account in another currency, fromUnits or toUnits is the exact amount there.

export const ITERATIONS = 600_000;
const FORMAT = "moneyapp-backup";

// ---- rules (the Windows viewer uses the same ones) ----

/**
 * What an entry counts as. The category's group decides, never its name; without a group, the direction of the money does.
 * Money that comes back in an expense category is a refund; interest and dividends in an investment category are income.
 */
export function kindOf(e, categories = {}) {
  if (e.opening) return "opening";
  if (e.from && e.to) return "transfer";
  const group = groupOf(e.category, categories);
  if (group === "correction") return "correction"; // changes the balance, but is neither income nor an expense
  if (e.from) return group === "investment" ? "investment" : "expense";
  return group === "refund" || group === "expense" ? "refund" : "income";
}

// ---- categories ----
// Entries keep the name a category was created with. `categories` maps it, or "category\nsubcategory", to
// { group, names, hidden, modified }: names[""] is a new name, names.en and names.de are translations.

export const GROUPS = ["expense", "income", "transfer", "investment", "refund", "correction"];
export const LANGUAGES = [["", "As entered"], ["en", "English"], ["de", "Deutsch"], ["fr", "Français"], ["es", "Español"], ["it", "Italiano"], ["pt", "Português"],
  ["nl", "Nederlands"], ["pl", "Polski"], ["uk", "Українська"], ["cs", "Čeština"], ["sv", "Svenska"], ["da", "Dansk"], ["no", "Norsk"], ["fi", "Suomi"],
  ["ro", "Română"], ["hu", "Magyar"], ["el", "Ελληνικά"], ["tr", "Türkçe"]];
const FITTING = { expense: ["expense", "investment", "correction"], income: ["income", "refund", "investment", "correction"], transfer: ["transfer"] };

export const groupOf = (category, categories = {}) =>
  categories[category]?.group ?? "";

// The first set of categories in every language of the app: English name|group|then one name per language after English in LANGUAGES.
// The same table is in MoneyAppDesktop\NewFile.cs; tests/phone/new-file.mjs there checks that both agree.
// STARTER TABLE BEGIN
const STARTER_TABLE = `
Groceries|expense|Lebensmittel|Courses|Alimentación|Spesa|Supermercado|Boodschappen|Zakupy spożywcze|Продукти|Potraviny|Matvaror|Dagligvarer|Dagligvarer|Ruokaostokset|Alimente|Élelmiszer|Τρόφιμα|Market
Eating out|expense|Essen gehen|Restaurants|Restaurantes|Ristoranti|Restaurantes|Uit eten|Jedzenie na mieście|Кафе й ресторани|Stravování|Restaurang|Restaurant|Spise ute|Ravintolat|Restaurante|Étterem|Φαγητό έξω|Dışarıda yemek
Housing|expense|Wohnen|Logement|Vivienda|Casa|Habitação|Wonen|Mieszkanie|Житло|Bydlení|Boende|Bolig|Bolig|Asuminen|Locuință|Lakhatás|Στέγαση|Konut
Utilities|expense|Nebenkosten|Charges|Suministros|Utenze|Contas da casa|Vaste lasten|Media|Комунальні послуги|Energie|Driftkostnader|Forsyning|Strøm og avgifter|Sähkö ja vesi|Utilități|Rezsi|Λογαριασμοί|Faturalar
Transport|expense|Verkehr|Transport|Transporte|Trasporti|Transportes|Vervoer|Transport|Транспорт|Doprava|Transport|Transport|Transport|Liikenne|Transport|Közlekedés|Μετακινήσεις|Ulaşım
Health|expense|Gesundheit|Santé|Salud|Salute|Saúde|Gezondheid|Zdrowie|Здоров'я|Zdraví|Hälsa|Sundhed|Helse|Terveys|Sănătate|Egészség|Υγεία|Sağlık
Clothing|expense|Kleidung|Vêtements|Ropa|Abbigliamento|Vestuário|Kleding|Odzież|Одяг|Oblečení|Kläder|Tøj|Klær|Vaatteet|Îmbrăcăminte|Ruházat|Ένδυση|Giyim
Children|expense|Kinder|Enfants|Hijos|Figli|Filhos|Kinderen|Dzieci|Діти|Děti|Barn|Børn|Barn|Lapset|Copii|Gyerekek|Παιδιά|Çocuklar
Leisure|expense|Freizeit|Loisirs|Ocio|Tempo libero|Lazer|Vrije tijd|Rozrywka|Дозвілля|Volný čas|Fritid|Fritid|Fritid|Vapaa-aika|Timp liber|Szabadidő|Ψυχαγωγία|Eğlence
Travel|expense|Reisen|Voyages|Viajes|Viaggi|Viagens|Reizen|Podróże|Подорожі|Cestování|Resor|Rejser|Reiser|Matkat|Călătorii|Utazás|Ταξίδια|Seyahat
Subscriptions|expense|Abos|Abonnements|Suscripciones|Abbonamenti|Assinaturas|Abonnementen|Subskrypcje|Підписки|Předplatné|Prenumerationer|Abonnementer|Abonnementer|Tilaukset|Abonamente|Előfizetések|Συνδρομές|Abonelikler
Gifts|expense|Geschenke|Cadeaux|Regalos|Regali|Presentes|Cadeaus|Prezenty|Подарунки|Dárky|Presenter|Gaver|Gaver|Lahjat|Cadouri|Ajándékok|Δώρα|Hediyeler
Other|expense|Sonstiges|Autres|Otros|Altro|Outros|Overig|Inne|Інше|Ostatní|Övrigt|Andet|Annet|Muut|Altele|Egyéb|Άλλα|Diğer
Salary|income|Gehalt|Salaire|Nómina|Stipendio|Salário|Salaris|Wynagrodzenie|Зарплата|Mzda|Lön|Løn|Lønn|Palkka|Salariu|Fizetés|Μισθός|Maaş
Interest|income|Zinsen|Intérêts|Intereses|Interessi|Juros|Rente|Odsetki|Відсотки|Úroky|Ränta|Renter|Renter|Korot|Dobânzi|Kamat|Τόκοι|Faiz
Other income|income|Sonstige Einnahmen|Autres revenus|Otros ingresos|Altre entrate|Outros rendimentos|Overige inkomsten|Inne przychody|Інші доходи|Ostatní příjmy|Övriga inkomster|Anden indkomst|Andre inntekter|Muut tulot|Alte venituri|Egyéb bevétel|Άλλα έσοδα|Diğer gelirler
Refunds|refund|Erstattungen|Remboursements|Reembolsos|Rimborsi|Reembolsos|Terugbetalingen|Zwroty|Повернення|Vratky|Återbetalningar|Refusioner|Refusjoner|Palautukset|Rambursări|Visszatérítések|Επιστροφές|İadeler
Investments|investment|Geldanlage|Investissements|Inversiones|Investimenti|Investimentos|Beleggingen|Inwestycje|Інвестиції|Investice|Investeringar|Investeringer|Investeringer|Sijoitukset|Investiții|Befektetések|Επενδύσεις|Yatırımlar
Transfer|transfer|Umbuchung|Virement|Transferencia|Trasferimento|Transferência|Overboeking|Przelew|Переказ|Převod|Överföring|Overførsel|Overføring|Siirto|Transfer|Átvezetés|Μεταφορά|Transfer
`;
// STARTER TABLE END
const STARTER_ROWS = STARTER_TABLE.trim().split("\n").map(line => line.split("|"));

/** The starter categories' names by English name, then language code. */
export const STARTER_NAMES = Object.fromEntries(STARTER_ROWS.map(([en, , ...names]) =>
  [en, Object.fromEntries([["en", en], ...LANGUAGES.slice(2).map(([code], i) => [code, names[i]])])]));

/** A first set of categories for someone who starts without data. Without a time, so that any change made by the user wins when devices are merged. */
export const STARTER = Object.fromEntries(STARTER_ROWS.map(([name, group, de]) => [name, { group, names: { de }, hidden: false, modified: "" }]));

// Amounts are kept in hundredths, so currencies with three decimals are not offered.
export const CURRENCIES = ["AUD", "BRL", "CAD", "CHF", "CNY", "CZK", "DKK", "EUR", "GBP", "HKD", "HUF", "ILS", "INR", "JPY", "MXN", "NOK", "NZD", "PLN", "RON", "SEK", "SGD", "TRY", "UAH", "USD", "ZAR"];
const OF_REGION = { LI: "CHF", GG: "GBP", JE: "GBP", IM: "GBP", GL: "DKK", FO: "DKK", EC: "USD", SV: "USD", PR: "USD" };

/** The currency to propose for a language setting such as "en-GB"; the euro if it is not clear. */
export function currencyFor(locale) {
  let region;
  try { region = new Intl.Locale(locale).maximize().region; } catch { /* not a language setting */ }
  return OF_REGION[region] ?? CURRENCIES.find(c => c !== "EUR" && c.slice(0, 2) === region) ?? "EUR";
}

/** The categories, or the subcategories of one, to offer for "expense", "income" or "transfer". `used` are the entries of that type. */
export function choices(used, categories, type, category) {
  const inner = category !== undefined, prefix = category + "\n";
  const defined = Object.keys(categories).filter(k => (inner ? k.startsWith(prefix) : !k.includes("\n") && FITTING[type].includes(groupOf(k, categories))));
  const names = inner ? [...used.filter(e => e.category === category).map(e => e.subcategory), ...defined.map(k => k.slice(prefix.length))]
    : [...used.map(e => e.category), ...defined];
  return [...new Set(names)].filter(n => n && !categories[inner ? prefix + n : n]?.hidden);
}

/**
 * The names to show in a language. Two different categories never get the same name. The starter categories are shown in
 * `app`, the app's language, unless a language was chosen or the user renamed them.
 */
export function labels(entries, categories, language = "", app = "en") {
  const all = new Map([["", new Set()]]); // category -> its subcategories; "" holds the categories
  const note = (category, subcategory) => {
    if (category) all.get("").add(category);
    if (!all.has(category)) all.set(category, new Set());
    if (category && subcategory) all.get(category).add(subcategory);
  };
  for (const e of entries) note(e.category, e.subcategory);
  for (const k of Object.keys(categories)) note(...k.split("\n"));
  const shown = new Map();
  for (const [parent, keys] of all) {
    const names = new Map(), taken = new Set();
    const wanted = k => {
      const n = categories[parent ? `${parent}\n${k}` : k]?.names ?? {};
      return n[language] || n[""] || (!parent && Object.hasOwn(STARTER_NAMES, k) && STARTER_NAMES[k][language || app]) || k;
    };
    for (const k of [...keys].sort((a, b) => (wanted(b) === b) - (wanted(a) === a) || (a < b ? -1 : 1))) {
      const name = taken.has(wanted(k)) ? `${wanted(k)} (${k})` : wanted(k);
      taken.add(name);
      names.set(k, name);
    }
    shown.set(parent, names);
  }
  const key = (parent, text) => { // of a typed name
    const names = shown.get(parent) ?? new Map();
    return names.has(text) ? text : [...names].find(([, name]) => name === text)?.[0] ?? text;
  };
  return {
    category: k => shown.get("").get(k) ?? k, subcategory: (category, k) => shown.get(category)?.get(k) ?? k,
    categoryKey: text => key("", text), subcategoryKey: (category, text) => key(category, text),
  };
}

const canonicalCategory = c => JSON.stringify([c.group, Object.entries(c.names).sort(([a], [b]) => (a < b ? -1 : 1)), !!c.hidden, c.modified]);

// ---- several currencies ----
// `money` is { accounts, currencies }, as in the file. accounts maps an account to { currency, modified }; accounts missing there, or with
// an empty currency, are in the main currency. currencies maps a code to { name, decimals, rates, modified }; rates maps a date to
// the value of one unit in the main currency, as text. Only the user enters rates. Desktop: Currencies.cs has the same rules.

export const COINS = { BTC: "Bitcoin", ETH: "Ether", USDT: "Tether", USDC: "USD Coin", BNB: "BNB", XRP: "XRP", SOL: "Solana", ADA: "Cardano", DOGE: "Dogecoin", TRX: "TRON", LTC: "Litecoin" };

/** The currency of an account; empty for the main currency. */
export const currencyOf = (account, money = {}) => money.accounts?.[account]?.currency ?? "";

/** Hundredths for the known national currencies, eight decimals for everything else, on all devices. The file says which. */
export const decimalsOf = (code, money = {}) => money.currencies?.[code]?.decimals ?? (!code || CURRENCIES.includes(code) ? 2 : 8);

/** The rate on a day: the last one entered until then, or else the first one after it. Without a date, the newest. */
export function rateOf(code, money = {}, date = "9999") {
  const rates = money.currencies?.[code]?.rates ?? {}, days = Object.keys(rates).sort(), day = days.findLast(d => d <= date) ?? days[0];
  return day ? { rate: Number(rates[day]), date: day } : null;
}

/** Units of a currency in cents of the main one. */
export const toCents = (units, code, rate, money = {}) => Math.round(units / 10 ** decimalsOf(code, money) * rate * 100);

/** A number as plain text with a decimal point, never 1e-7. */
export function rateText(rate) {
  const s = String(Number(rate.toPrecision(10)));
  return s.includes("e") ? rate.toFixed(18).replace(/0+$/, "").replace(/\.$/, "") : s;
}

/** The currencies with one more rate. Nothing changes if that rate already applies on that day. */
export function noteRate(currencies, code, date, rate, name) {
  const old = currencies[code], text = rateText(rate), known = rateOf(code, { currencies }, date);
  if (known && known.date <= date && rateText(known.rate) === text) return currencies;
  return { ...currencies, [code]: { name: name ?? COINS[code] ?? "", decimals: decimalsOf(code), ...old, rates: { ...old?.rates, [date]: text }, modified: stamp(old?.modified) } };
}

/** What an entry moves on one side ("from" or "to"), in units of that account's currency. */
export function unitsOf(e, side, money = {}) {
  const code = currencyOf(e[side], money);
  if (!code) return e.cents;
  // missing only if two devices gave accounts with the same name different currencies
  return e[side + "Units"] ?? Math.round(e.cents / 100 / (rateOf(code, money, e.date || undefined)?.rate ?? 1) * 10 ** decimalsOf(code, money));
}

/** Balances in each account's own currency. */
export function balances(entries, money = {}) {
  const result = new Map();
  for (const e of entries) {
    if (e.from) result.set(e.from, (result.get(e.from) ?? 0) - unitsOf(e, "from", money));
    if (e.to) result.set(e.to, (result.get(e.to) ?? 0) + unitsOf(e, "to", money));
  }
  return result;
}

/** What the balances are worth now, in cents of the main currency. */
export const worth = (entries, money = {}) => worthOf(balances(entries, money), money);
export const worthOf = (balances, money = {}) => new Map([...balances].map(([account, units]) => {
  const code = currencyOf(account, money);
  return [account, code ? toCents(units, code, rateOf(code, money)?.rate ?? 0, money) : units];
}));

/**
 * The account's opening balance, changed so that its balance now is `target`, in the account's currency. Income and expenses stay as they are.
 * Returns the fields to save; `id` and `n` are missing if the account has no opening balance yet.
 */
export function openingFor(entries, account, target, money = {}) {
  const old = entries.find(e => e.opening && (e.from === account || e.to === account)), code = currencyOf(account, money);
  const start = (old ? (old.to === account ? unitsOf(old, "to", money) : -unitsOf(old, "from", money)) : 0) + target - (balances(entries, money).get(account) ?? 0);
  const { fromUnits, toUnits, ...rest } = old ?? {}, units = Math.abs(start), below = start < 0;
  return { date: "", time: "", category: "", subcategory: "", note: "", ...rest, opening: true, from: below ? account : "", to: below ? "" : account,
    cents: code ? toCents(units, code, rateOf(code, money)?.rate ?? 0, money) : units, ...(code && { [below ? "fromUnits" : "toUnits"]: units }) };
}

/** Totals for dates starting with the prefix, such as "2026-12". Refunds reduce expenses. */
export function totals(entries, prefix = "", categories = {}) {
  const t = { income: 0, expense: 0, investment: 0 };
  for (const e of entries) {
    if (e.opening || !e.date.startsWith(prefix)) continue;
    const kind = kindOf(e, categories);
    if (kind === "refund") t.expense -= e.cents;
    else if (kind in t) t[kind] += e.cents;
  }
  return t;
}

/** Expenses by category for dates starting with the prefix, refunds deducted, largest first. With `income`, the income instead. */
export function spending(entries, prefix, category, categories = {}, income = false) {
  const groups = new Map();
  for (const e of entries) {
    if (e.opening || !e.date.startsWith(prefix)) continue;
    const kind = kindOf(e, categories), key = category === undefined ? e.category : e.subcategory;
    if (!(income ? kind === "income" : kind === "expense" || kind === "refund") || (category !== undefined && e.category !== category)) continue;
    const g = groups.get(key) ?? { name: key, cents: 0, count: 0 };
    g.cents += kind === "refund" ? -e.cents : e.cents;
    g.count++;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.cents - a.cents);
}

/** Moves "2026-01" or "2026" by some months or years. */
export function shift(period, by) {
  const [y, m] = period.split("-").map(Number);
  if (!m) return String(y + by).padStart(4, "0");
  const n = y * 12 + m - 1 + by;
  return `${String(Math.floor(n / 12)).padStart(4, "0")}-${String(n % 12 + 1).padStart(2, "0")}`;
}

export const newestFirst = (a, b) =>
  a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.time !== b.time ? (a.time < b.time ? 1 : -1) : b.n - a.n;

/** Accepts 12,50  12.50  1.234,56  $1,234.56. Returns whole cents, or null if it is not a clear amount. */
export function parseAmount(text) {
  const s = text.replace(/[\s'\p{Sc}]/gu, "");
  let m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(s);
  if (!m) {
    m = /^(\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(s) ?? /^(\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(s);
    if (!m) return null;
  }
  const cents = Number(m[1].replace(/[.,]/g, "")) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

/** An amount in units of a currency with that many decimals. With more than two, a single separator is always the decimal one: 1.234 BTC. */
export function parseUnits(text, decimals = 2) {
  if (decimals === 2) return parseAmount(text);
  const s = text.replace(/[\s'\p{Sc}]/gu, "");
  const m = /^(\d+)(?:[.,](\d+))?$/.exec(s) ?? /^(\d{1,3}(?:\.\d{3})+),(\d+)$/.exec(s) ?? /^(\d{1,3}(?:,\d{3})+)\.(\d+)$/.exec(s) ?? /^(\d{1,3}(?:\.\d{3}){2,}|\d{1,3}(?:,\d{3}){2,})$/.exec(s);
  if (!m || (m[2] ?? "").length > decimals) return null;
  const units = Number(m[1].replace(/[.,]/g, "")) * 10 ** decimals + Number((m[2] ?? "").padEnd(decimals, "0"));
  return Number.isSafeInteger(units) ? units : null;
}

/**
 * An exchange rate. 88.000 can mean 88 or 88000: then the one closer to the known rate counts, or without one, `point`, the decimal
 * separator of the user's region.
 */
export function parseRate(text, known, point = ".") {
  const s = text.replace(/[\s'\p{Sc}]/gu, "");
  let rate;
  if (/^\d{1,3}[.,]\d{3}$/.test(s)) {
    const small = Number(s.replace(",", ".")), big = Number(s.replace(/[.,]/, "")), far = x => Math.abs(Math.log(x / known));
    rate = known && small ? (far(small) <= far(big) ? small : big) : s.includes(point) || !small ? small : big;
  } else if (/^\d+([.,]\d+)?$/.test(s)) rate = Number(s.replace(",", "."));
  else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) rate = Number(s.replaceAll(".", "").replace(",", "."));
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) rate = Number(s.replaceAll(",", ""));
  return rate > 0 && rate < 1e12 ? rate : null;
}

// ---- AndroMoney import ----

export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export function fromAndroMoney(text) {
  const rows = parseCsv(text.replace(/^\uFEFF/, ""));
  const header = rows.findIndex((r, i) => i < 6 && r.length >= 14 && r[0].trim() === "Id");
  if (header < 0) throw new Error("This does not look like an AndroMoney CSV export.");
  const entries = [], currencies = new Set(), ids = new Set();
  let skipped = 0;
  for (const r of rows.slice(header + 1)) {
    if (r.every(x => !x.trim())) continue;
    const amount = /^(\d+)(?:\.(\d{1,2})0*)?$/.exec(r[2] ?? "");
    const date = /^(\d{4})(\d\d)(\d\d)$/.exec(r[5] ?? "");
    const from = (r[6] ?? "").trim(), to = (r[7] ?? "").trim(), id = (r[12] ?? "").trim();
    if (r.length < 14 || !/^\d+$/.test(r[0]) || !amount || !date || (!from && !to) || !id || ids.has(id)) { skipped++; continue; }
    ids.add(id);
    currencies.add(r[1]);
    const opening = r[3] === "SYSTEM" && r[4] === "INIT_AMOUNT";
    const t = r[13] === "0" || !/^\d{1,4}$/.test(r[13]) ? "" : r[13].padStart(4, "0");
    const e = {
      id, n: Number(r[0]),
      date: opening ? "" : date.slice(1).join("-"),
      time: t && t < "2400" && t.slice(2) < "60" ? `${t.slice(0, 2)}:${t.slice(2)}` : "",
      cents: Number(amount[1]) * 100 + Number((amount[2] ?? "").padEnd(2, "0")),
      category: opening ? "" : r[3].trim(), subcategory: opening ? "" : r[4].trim(),
      from, to, note: [r[8], r[11], r[10]].map(x => x.trim()).filter(Boolean).join(" · "),
      modified: "", // older than any change made in this app
    };
    if (opening) e.opening = true;
    entries.push(e);
  }
  if (!entries.length) throw new Error("The file contains no entries.");
  if (currencies.size > 1) throw new Error("This export uses several currencies, which is not supported.");
  return { entries, currency: [...currencies][0], skipped };
}

// ---- merging files from several devices ----
// Data is { schema, currency, entries, deleted, categories, investments, accounts, currencies, recurring }, where deleted maps an entry id to the time it was deleted.
// categories exists from schema 2 on, investments from 3, accounts and currencies from 4, recurring from 5, payments of all that is owed from 6. Versions of the app that do not know them refuse the file instead of dropping them.
// Here investments (broker records) are only kept and merged by their `modified`. invest.js looks inside.

export const bundle = (currency, entries, deleted, categories = {}, investments = {}, accounts = {}, currencies = {}, recurring = {}) =>
  Object.keys(recurring).length ? { schema: Object.values(recurring).some(r => r.owed) ? 6 : 5, currency, entries, deleted, categories, investments, accounts, currencies, recurring }
  : Object.keys(accounts).length || Object.keys(currencies).length ? { schema: 4, currency, entries, deleted, categories, investments, accounts, currencies }
  : Object.keys(investments).length ? { schema: 3, currency, entries, deleted, categories, investments }
  : Object.keys(categories).length ? { schema: 2, currency, entries, deleted, categories } : { schema: 1, currency, entries, deleted };

/** The current time, but always later than the change it replaces, even if this device's clock is behind. */
export function stamp(previous = "") {
  const now = new Date().toISOString();
  return now > previous ? now : new Date(Date.parse(previous) + 1).toISOString();
}

const canonical = e => JSON.stringify([e.id, e.n, !!e.opening, e.date, e.time, e.cents, e.category, e.subcategory, e.from, e.to, e.note, e.modified, e.fromUnits ?? null, e.toUnits ?? null]);

/** The same text for the same contents, whatever the order of the fields. */
const canonicalRecord = r => JSON.stringify(r, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

/** The later version of each item of two maps. */
function latest(a = {}, b = {}, canonicalOf) {
  const all = { ...a };
  for (const [k, x] of Object.entries(b)) {
    const old = all[k];
    if (!old || x.modified > old.modified || (x.modified === old.modified && canonicalOf(x) > canonicalOf(old))) all[k] = x;
  }
  return all;
}

/** The later version of each currency, with the rates entered on either side. */
function latestCurrencies(a = {}, b = {}) {
  const all = latest(a, b, canonicalRecord);
  for (const k of Object.keys(all)) if (a[k] && b[k]) all[k] = { ...all[k], rates: { ...a[k].rates, ...b[k].rates, ...all[k].rates } };
  return all;
}

/** Keeps the latest version of every entry. The result does not depend on the order of a and b. */
export function merge(a, b) {
  // a side where nothing was ever entered has not really chosen a currency
  const unused = d => !d.entries.length && !Object.keys(d.deleted).length;
  const currency = a.currency === b.currency || unused(b) ? a.currency : unused(a) ? b.currency : null;
  if (!currency) throw new Error(`The two files use different currencies (${a.currency} and ${b.currency}), so they cannot be merged.`);
  const deleted = { ...a.deleted }, byId = new Map(a.entries.map(e => [e.id, e]));
  for (const [id, time] of Object.entries(b.deleted)) if (!(deleted[id] >= time)) deleted[id] = time;
  for (const e of b.entries) {
    const old = byId.get(e.id);
    if (!old || e.modified > old.modified || (e.modified === old.modified && canonical(e) > canonical(old))) byId.set(e.id, e);
  }
  const entries = [...byId.values()].filter(e => !(deleted[e.id] >= e.modified));
  for (const e of entries) delete deleted[e.id];
  return bundle(currency, entries, deleted, latest(a.categories, b.categories, canonicalCategory), latest(a.investments, b.investments, canonicalRecord),
    latest(a.accounts, b.accounts, canonicalRecord), latestCurrencies(a.currencies, b.currencies), latest(a.recurring, b.recurring, canonicalRecord));
}

/** How many entries, deletions, categories, broker records, accounts, currencies or recurring payments in `data` are missing from `file` or different there. */
export function differences(data, file) {
  const known = new Map(file.entries.map(e => [e.id, canonical(e)]));
  return data.entries.filter(e => known.get(e.id) !== canonical(e)).length
    + Object.keys(data.deleted).filter(id => data.deleted[id] !== file.deleted[id]).length
    + Object.entries(data.categories ?? {}).filter(([k, c]) => !file.categories?.[k] || canonicalCategory(c) !== canonicalCategory(file.categories[k])).length
    + ["investments", "accounts", "currencies", "recurring"].reduce((n, part) => n + Object.entries(data[part] ?? {}).filter(([k, r]) => !file[part]?.[k] || canonicalRecord(r) !== canonicalRecord(file[part][k])).length, 0);
}

/** Makes `next` win over `current` in every later merge, including entries and recurring payments it no longer contains. Categories and broker records it does not know are kept. */
export function replacement(current, next) {
  if (!current.entries.length) return next;
  const last = [current, next].flatMap(d => [...d.entries, ...Object.values(d.categories ?? {}), ...Object.values(d.investments ?? {}), ...Object.values(d.accounts ?? {}), ...Object.values(d.currencies ?? {}), ...Object.values(d.recurring ?? {})]).reduce((m, e) => (e.modified > m ? e.modified : m), ""), now = stamp(last);
  const keep = new Set(next.entries.map(e => e.id));
  const gone = [...current.entries.map(e => e.id), ...Object.keys(current.deleted)].filter(id => !keep.has(id));
  const over = name => ({ ...current[name], ...Object.fromEntries(Object.entries(next[name] ?? {}).map(([k, x]) => [k, { ...x, modified: now }])) });
  return bundle(next.currency, next.entries.map(e => ({ ...e, modified: now })), { ...next.deleted, ...Object.fromEntries(gone.map(id => [id, now])) }, over("categories"), over("investments"),
    { ...Object.fromEntries(Object.keys(current.accounts ?? {}).map(name => [name, { currency: "", modified: now }])), ...Object.fromEntries(Object.entries(next.accounts ?? {}).map(([k, x]) => [k, { ...x, modified: now }])) }, over("currencies"),
    { ...Object.fromEntries(Object.keys(current.recurring ?? {}).map(k => [k, { deleted: true, modified: now }])), ...Object.fromEntries(Object.entries(next.recurring ?? {}).map(([k, x]) => [k, { ...x, modified: now }])) });
}

// ---- encrypted backups (described in FORMAT.md) ----

const utf8 = new TextEncoder();

function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromBase64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export const sha256 = async text => toBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(text))));

/** The header is authenticated, so changing any part of it makes decryption fail. */
const headerOf = b => utf8.encode([b.format, b.version, b.created, b.iterations, b.salt, b.iv].join("|"));

// Version 2 compresses the data with gzip before it is encrypted. Version 1 files are still read.
const canCompress = () => typeof CompressionStream === "function" && typeof DecompressionStream === "function";
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

/** Slow on purpose. The resulting key can be stored by the browser but never read out again. */
export async function deriveKey(password, salt = toBase64(crypto.getRandomValues(new Uint8Array(16))), iterations = ITERATIONS) {
  const base = await crypto.subtle.importKey("raw", utf8.encode(password.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: fromBase64(salt), iterations },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  return { key, salt, iterations };
}

export async function encryptBackup(data, { key, salt, iterations }, created = new Date()) {
  const iv = crypto.getRandomValues(new Uint8Array(12)); // must be new for every backup
  const compress = canCompress(); // browsers without it write version 1, which every version of the app reads
  const backup = { format: FORMAT, version: compress ? 2 : 1, created: created.toISOString(), iterations, salt, iv: toBase64(iv) };
  const plain = utf8.encode(JSON.stringify(data));
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: headerOf(backup) }, key, compress ? await through(plain, new CompressionStream("gzip")) : plain);
  return JSON.stringify({ ...backup, data: toBase64(new Uint8Array(sealed)) });
}

export function readHeader(text) {
  let b;
  try { b = JSON.parse(text); } catch { /* reported below */ }
  if (b?.format !== FORMAT) throw new Error("This is not a backup from this app.");
  if (b.version !== 1 && b.version !== 2) throw new Error("This backup was made by a newer version of the app.");
  if (b.version === 2 && !canCompress()) throw new Error("This browser is too old to open this backup. Please update it.");
  if (!Number.isInteger(b.iterations) || b.iterations < 100_000 || b.iterations > 10_000_000) throw new Error("The backup header is damaged.");
  return b;
}

/** Throws if the password is wrong or anything in the file was changed. */
export async function decryptBackup(backup, { key }) {
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(backup.iv), additionalData: headerOf(backup) }, key, fromBase64(backup.data));
  } catch { throw new Error("Wrong password, or the file is damaged."); }
  if (backup.version === 2) {
    try { plain = await through(new Uint8Array(plain), new DecompressionStream("gzip")); } catch { throw new Error("The file is damaged."); }
  }
  const data = JSON.parse(new TextDecoder().decode(plain));
  checkData(data);
  return data;
}

/** Whether a recurring payment has everything needed to work out its dates and entries. */
const isRule = r => r !== null && typeof r === "object" && typeof r.modified === "string" && (r.deleted === true
  || [r.start, r.since].every(d => /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d))) && /^(\d{4}-\d\d-\d\d)?$/.test(r.end)
  && Number.isInteger(r.every) && r.every >= 1 && r.every <= 99 && ["week", "month", "year"].includes(r.unit) && ["next", "previous", "keep"].includes(r.shift)
  && [r.last, r.ask, r.paused].every(x => typeof x === "boolean") && (r.owed ? r.owed === true && r.cents === 0 && r.ask && !!r.from && !!r.to : Number.isSafeInteger(r.cents) && r.cents > 0)
  && [r.category, r.subcategory, r.from, r.to, r.note].every(x => typeof x === "string") && !!(r.from || r.to));

export function checkData(data) {
  const text = x => typeof x === "string";
  if (data?.schema > 6) throw new Error("This file was saved by a newer version of the app. Please update this one.");
  const ok = [1, 2, 3, 4, 5, 6].includes(data?.schema) && text(data.currency) && Array.isArray(data.entries)
    && new Set(data.entries.map(e => e.id)).size === data.entries.length
    && data.entries.every(e => text(e.id) && e.id && Number.isSafeInteger(e.n) && Number.isSafeInteger(e.cents) && e.cents >= 0
      && [e.fromUnits, e.toUnits].every(u => u === undefined || Number.isSafeInteger(u) && u >= 0)
      && (e.opening ? e.date === "" : /^\d{4}-\d\d-\d\d$/.test(e.date)) && /^(\d\d:\d\d)?$/.test(e.time)
      && [e.category, e.subcategory, e.from, e.to, e.note, e.modified].every(text) && (e.from || e.to))
    && data.deleted !== null && typeof data.deleted === "object" && Object.values(data.deleted).every(text)
    && (data.schema === 1 || (data.categories !== null && typeof data.categories === "object" && Object.entries(data.categories).every(([k, c]) =>
      k && (c?.group === "" || GROUPS.includes(c?.group)) && text(c.modified) && c.names !== null && typeof c.names === "object" && Object.values(c.names).every(text))))
    && (data.schema < 3 || (data.investments !== null && typeof data.investments === "object" && Object.entries(data.investments).every(([k, r]) => k && r !== null && typeof r === "object" && text(r.modified))))
    && (data.schema < 4 || [data.accounts, data.currencies].every(x => x !== null && typeof x === "object")
      && Object.values(data.accounts).every(a => text(a?.currency) && text(a.modified))
      && Object.entries(data.currencies).every(([k, c]) => k && text(c?.name) && text(c.modified) && Number.isInteger(c.decimals) && c.decimals >= 0 && c.decimals <= 8
        && c.rates !== null && typeof c.rates === "object" && Object.entries(c.rates).every(([d, r]) => /^\d{4}-\d\d-\d\d$/.test(d) && text(r) && /^\d+(\.\d+)?$/.test(r) && Number(r) > 0)))
    && (data.schema < 5 || (data.recurring !== null && typeof data.recurring === "object" && Object.entries(data.recurring).every(([k, r]) => k && isRule(r))));
  if (!ok) throw new Error("The backup opened, but its contents are not valid.");
}
