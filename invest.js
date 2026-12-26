// Works out holdings from the broker records in the file (see FORMAT.md). No browser UI here, so Node can test it.
// MoneyAppDesktop\Brokers.cs uses the same rules. Amounts are in whole currency units, not cents.

const OWN = "own", PRICES = "prices";
export const PRICES_ID = "prices|latest";
const days = date => Date.parse(date.slice(0, 10) + "T00:00Z") / 864e5;
const zero = x => Math.abs(x) < 0.000001;
const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);

/** Moves from exports, trades typed by the user, and the last prices, without deleted records. */
export function read(investments = {}) {
  const moves = [], trades = [];
  let prices = {}, skipped = 0;
  for (const [id, r] of Object.entries(investments)) {
    if (r.deleted) continue;
    const key = id.slice(id.indexOf("|") + 1), number = name => Number(r[name] ?? 0);
    if (r.source === PRICES) prices = r.values ?? {};
    else if (r.source === OWN) trades.push({ id: key, broker: r.broker, date: r.date, type: r.type, isin: r.isin, name: r.name, shares: number("shares"), amount: number("amount"), tax: number("tax"), plan: !!r.plan, known: r.known, entered: r.entered, record: r });
    else if (r.type === "Unknown") skipped++;
    else moves.push({ key: id, broker: r.broker, when: r.when, date: r.when.slice(0, 10), type: r.type, isin: r.isin, name: r.name, shares: number("shares"), cash: number("cash"), tax: number("tax"), price: number("price"), value: number("value"), text: r.text ?? "", planned: !!r.planned });
  }
  const order = (a, b) => (a.when < b.when ? -1 : a.when > b.when ? 1 : (a.type !== "SharesOut") - (b.type !== "SharesOut")); // shares leave before they arrive
  return { moves: moves.sort(order), trades, prices: Object.fromEntries(Object.entries(prices).map(([isin, p]) => [isin, { value: Number(p.price), time: p.time }])), skipped };
}

const isPlanPayment = m => m.type === "Transfer" && /sparplan/i.test(m.text);

/** Whether an export's line is this trade. The day may differ a little, as orders can take time. */
export const matches = (t, m) => m.broker === t.broker && m.isin === t.isin && m.type === t.type && Math.abs(days(m.date) - days(t.date)) <= 5
  && (t.type === "Dividend" ? Math.abs(m.cash - t.amount) <= 0.0201 : Math.abs(Math.abs(m.shares) - t.shares) <= t.shares * 0.001);

/** Adds the typed trades that the exports do not cover yet, and says what became of each one. */
function addTrades(exported, trades, last) {
  const moves = [...exported], lines = [], used = new Set();
  const waiting = exported.filter(isPlanPayment); // collected, but not spent yet when the export was made
  const take = (broker, amount, date) => {
    const i = waiting.findIndex(d => d.broker === broker && Math.abs(d.cash - amount) <= 0.0201 && days(date) - days(d.date) >= 0 && days(date) - days(d.date) <= 14);
    if (i >= 0) waiting.splice(i, 1);
    return i >= 0;
  };
  for (const m of exported) if (m.planned) take(m.broker, -m.cash, m.date);

  const sorted = trades.map((t, i) => ({ t, i })).sort((a, b) => (a.t.date !== b.t.date ? (a.t.date < b.t.date ? -1 : 1) : a.t.entered !== b.t.entered ? (a.t.entered < b.t.entered ? -1 : 1) : a.i - b.i));
  sorted.forEach(({ t }, n) => {
    const until = last[t.broker];
    if (!until) { lines.push({ trade: t, state: "no-export" }); return; }
    const same = exported.find(m => m.when > t.known && !used.has(m.key) && matches(t, m));
    if (same) { used.add(same.key); lines.push({ trade: t, state: "in-export" }); return; }
    if (t.date < until.slice(0, 10)) { lines.push({ trade: t, state: "not-in-export" }); return; }
    const when = `${t.date}T23:${String(Math.floor(n / 60) % 60).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`, base = { broker: t.broker, when, date: t.date, own: t.id, value: 0 };
    if (t.plan && !take(t.broker, t.amount, t.date)) moves.push({ ...base, key: `own|${t.id}|paid`, type: "Transfer", isin: "", name: "", shares: 0, cash: t.amount, tax: 0, price: 0, text: "Sparplan" });
    moves.push({ ...base, key: `own|${t.id}`, type: t.type, isin: t.isin, name: t.name, shares: t.type === "Buy" ? t.shares : t.type === "Sell" ? -t.shares : 0,
      cash: t.type === "Buy" ? -t.amount : t.amount, tax: t.tax, price: t.shares ? (t.amount + t.tax) / t.shares : 0, text: t.name, planned: t.plan });
    lines.push({ trade: t, state: "counted" });
  });
  return { moves: moves.map((m, i) => [m, i]).sort(([a, i], [b, j]) => (a.when < b.when ? -1 : a.when > b.when ? 1 : i - j)).map(([m]) => m), lines };
}

/** Holdings, newest state. Null if the file has no broker data. `trades` replaces the saved ones, to try a change. */
export function portfolio(investments, trades) {
  const data = read(investments);
  if (!data.moves.length) return null;
  const last = {};
  for (const m of data.moves) if (!(last[m.broker] >= m.when)) last[m.broker] = m.when;
  const { moves, lines } = addTrades(data.moves, trades ?? data.trades, last);
  const holdings = new Map(), transit = new Map(); // transit: shares on their way between brokers
  let exchanged = null, oversold = null; // exchanged: an ISIN replaced by another one

  for (const m of moves) {
    if (!m.isin) continue;
    const id = `${m.broker}|${m.isin}`;
    if (!holdings.has(id)) holdings.set(id, { broker: m.broker, isin: m.isin, name: "", shares: 0, cost: 0, dividends: 0, realised: 0, estimated: false });
    const h = holdings.get(id);
    if (m.name) h.name = m.name;
    if (m.type === "Buy") { h.shares += m.shares; h.cost -= m.cash; }
    else if (m.type === "Dividend") h.dividends += m.cash;
    else if (m.type === "Sell") {
      // a merger pays the money and removes the shares in two separate lines
      const sold = m.shares ? -m.shares : h.shares;
      let cost = h.shares ? h.cost * Math.min(1, sold / h.shares) : 0;
      if (!m.shares && !h.shares && transit.has(m.isin)) { cost = transit.get(m.isin).cost; transit.delete(m.isin); }
      h.realised += m.cash + m.tax - cost;
      h.cost -= cost;
      h.shares -= sold;
    } else if (m.type === "SharesOut" && h.shares) {
      const left = h.cost * Math.min(1, -m.shares / h.shares);
      h.shares += m.shares;
      h.cost -= left;
      if (m.text.startsWith("EXCHANGE")) exchanged = { cost: left, estimated: h.estimated };
      else {
        const t = transit.get(m.isin) ?? { shares: 0, cost: 0, estimated: false };
        transit.set(m.isin, { shares: t.shares - m.shares, cost: t.cost + left, estimated: t.estimated || h.estimated });
      }
    } else if (m.type === "SharesIn") {
      h.shares += m.shares;
      const t = transit.get(m.isin);
      if (m.text === "Split") { /* only the number changes */ }
      else if (m.text.startsWith("EXCHANGE") && exchanged) { h.cost += exchanged.cost; h.estimated ||= exchanged.estimated; exchanged = null; }
      else if (t && t.shares >= m.shares - 0.000001) {
        const part = t.cost * Math.min(1, m.shares / t.shares);
        h.cost += part;
        h.estimated ||= t.estimated;
        if (zero(t.shares - m.shares)) transit.delete(m.isin); else transit.set(m.isin, { shares: t.shares - m.shares, cost: t.cost - part, estimated: t.estimated });
      } else { h.cost += m.value; h.estimated = true; }
    }
    if (m.own && h.shares < -0.000001) oversold ??= h.name;
    if (zero(h.shares)) h.shares = h.cost = 0;
  }
  const all = [...holdings.values()];
  for (const h of all) {
    h.open = h.shares !== 0;
    h.price = h.open ? data.prices[h.isin] ?? null : null;
    h.worth = h.price ? h.shares * h.price.value : h.cost; // at cost until there is a price
  }
  return { moves, lines, holdings: all.sort((a, b) => b.worth - a.worth || a.name.localeCompare(b.name)), prices: data.prices, skipped: data.skipped, last, oversold };
}

/** The app's account for a broker: the one that carries its name. */
export const accountFor = (broker, accounts) => accounts.filter(a => a.toLowerCase().includes(broker.toLowerCase())).sort((a, b) => a.length - b.length || (a < b ? -1 : 1))[0];

/**
 * What is at each broker, and everything together. `balances` maps the app's accounts to cents. The brokers' accounts are replaced by what is
 * really there; savings is a cash account at the broker that its export leaves out, worked out from the entries.
 */
export function wealth(p, entries, balances) {
  const used = new Set();
  const brokers = Object.keys(p.last).sort().map(broker => {
    const own = p.moves.filter(m => m.broker === broker), account = accountFor(broker, [...balances.keys()]), until = p.last[broker].slice(0, 10);
    const transfers = own.filter(m => m.type === "Transfer"), securities = sum(p.holdings.filter(h => h.broker === broker), h => h.worth);
    let cash = sum(own, m => m.cash), elsewhere = -sum(own.filter(m => m.type === "Internal"), m => m.cash), savings = 0, later = 0;
    if (cash < -0.005 && elsewhere > 0) { elsewhere += cash; cash = 0; } // a typed purchase was paid from the savings
    if (account) {
      used.add(account);
      if (elsewhere > 0.005) savings = elsewhere + balances.get(account) / 100 - sum(transfers.filter(m => !isPlanPayment(m)), m => m.cash);
      else later = sum(entries.filter(e => !e.opening && e.date > until), e => (e.to === account ? e.cents : 0) - (e.from === account ? e.cents : 0)) / 100;
    }
    return { broker, account, until, securities, cash, savings, total: securities + cash + savings + later };
  });
  const other = sum([...balances].filter(([a]) => !used.has(a)), ([, c]) => c) / 100;
  return { brokers, other, total: other + sum(brokers, b => b.total) };
}

const PLAN_DAYS = 14; // a savings plan is collected first and buys later, and an entry may have either day

/**
 * What was invested: `trades` are purchases (sales are negative) from the broker data, `own` the investment entries that are not about the same
 * money. `kind` says what an entry counts as. MoneyAppDesktop\Investing.cs uses the same rules.
 */
export function invested(p, entries, kind) {
  const byDate = entries.filter(e => !e.opening).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)), own = byDate.filter(e => kind(e) === "investment");
  if (!p) return { trades: [], own };
  const names = [...new Set(entries.flatMap(e => [e.from, e.to]).filter(Boolean))], of = new Map(); // account: its brokers
  for (const b of Object.keys(p.last)) { const a = accountFor(b, names); if (a) of.set(a, [...(of.get(a) ?? []), b]); }
  const paidIn = p.moves.filter(m => m.type === "Transfer" && m.cash > 0), bought = p.moves.filter(m => m.type === "Buy");
  const same = (a, b) => Math.abs(a - b) <= 0.0201, apart = (a, b) => Math.abs(days(a) - days(b));
  const nearest = (list, date) => list.filter(x => apart(x.date, date) <= PLAN_DAYS).reduce((a, x) => (a && apart(a.date, date) <= apart(x.date, date) ? a : x), null);
  const remove = (list, gone) => { for (const x of gone) list.splice(list.indexOf(x), 1); return gone.length > 0; };
  const take = (moves, e, brokers) => { const m = nearest(moves.filter(m => same(Math.abs(m.cash), e.cents / 100) && (!brokers || brokers.includes(m.broker))), e.date); return remove(moves, m ? [m] : []); };
  const groups = (list, key, amount) => [...new Set(list.map(key))].map(k => { const items = list.filter(x => key(x) === k); return { date: items[0].date, items, sum: sum(items, amount) }; });

  // money that the user entered as a transfer to the broker explains a payment there, so no investment entry can be about it
  for (const e of byDate) if (e.from && of.has(e.to)) take(paidIn, e, of.get(e.to));
  // entered as paid from the account at the broker: the purchase itself. From another account: the payment to the broker, as for savings plans
  const left = own.filter(e => !(of.has(e.from) ? take(bought, e, of.get(e.from)) : take(paidIn, e)));
  // one payment entered in several parts, or several payments entered as one
  const outside = () => left.filter(e => !of.has(e.from));
  for (const m of [...paidIn]) {
    const parts = nearest(groups(outside(), e => e.date, e => e.cents / 100).filter(g => same(g.sum, m.cash)), m.date);
    if (parts) { remove(paidIn, [m]); remove(left, parts.items); }
  }
  for (const e of outside()) {
    const several = nearest(groups(paidIn, m => `${m.broker}|${m.date}`, m => m.cash).filter(g => same(g.sum, e.cents / 100)), e.date);
    if (several) { remove(paidIn, several.items); remove(left, [e]); }
  }
  return { trades: p.moves.filter(m => m.type === "Buy" || m.type === "Sell").map(m => ({ date: m.date, broker: m.broker, amount: -m.cash })), own: left };
}

// Names the user may have given these categories, in any language. The Dutch "Rente" is left out: in German it is a pension.
const INTEREST_WORDS = "Interest|Zinsen|Проценты|Процент|Intérêts|Intereses|Interessi|Juros|Odsetki|Відсотки|Úroky|Ränta|Räntor|Renter|Korko|Korot|Dobândă|Dobânzi|Kamat|Kamatok|Τόκοι|Faiz";
const DIVIDEND_WORDS = "Dividends|Dividend|Dividenden|Dividende|Дивиденды|Дивиденд|Dividendes|Dividendos|Dividendo|Dividendi|Dividenda|Dividendy|Дивіденди|Дивіденд|Dywidendy|Dywidenda|Utdelning|Utdelningar|Udbytte|Udbytter|Utbytte|Utbytter|Osinko|Osingot|Osztalék|Osztalékok|Μέρισμα|Μερίσματα|Temettü|Temettüler";

/**
 * Dividends and interest at the brokers, after tax, that the user did not enter, in the form of entries. They get the category of those that were
 * entered. `names` are the words for { dividends, interest, investments }. MoneyAppDesktop\Investing.cs uses the same rules.
 */
export function income(p, entries, kind, names) {
  if (!p) return [];
  const accounts = [...new Set(entries.flatMap(e => [e.from, e.to]).filter(Boolean))], of = new Map(); // account: its brokers
  for (const b of Object.keys(p.last)) { const a = accountFor(b, accounts); if (a) of.set(a, [...(of.get(a) ?? []), b]); }
  let left = p.moves.filter(m => (m.type === "Dividend" || m.type === "Interest") && m.cash);
  const entered = entries.filter(e => !e.opening && kind(e) === "income").sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)), found = [];
  const same = (cash, e) => Math.abs(cash - e.cents / 100) <= 0.0201, apart = (m, e) => Math.abs(days(m.date) - days(e.date));
  const take = (e, within, brokers) => {
    const m = left.filter(x => same(x.cash, e) && apart(x, e) <= within && (!brokers || brokers.includes(x.broker))).reduce((a, x) => (a && apart(a, e) <= apart(x, e) ? a : x), null);
    if (m) { left = left.filter(x => x !== m); found.push([m.type, e]); }
    return !!m;
  };
  const open = entered.filter(e => of.has(e.to) && !take(e, PLAN_DAYS, of.get(e.to)));
  for (const e of entered) if (!of.has(e.to)) take(e, 5); // paid out to another account
  // everything of a month entered as one sum
  for (const e of open) for (const types of [["Dividend"], ["Interest"], ["Dividend", "Interest"]]) {
    const month = left.filter(m => types.includes(m.type) && of.get(e.to).includes(m.broker) && m.date.slice(0, 7) === e.date.slice(0, 7));
    if (month.length < 2 || !same(sum(month, m => m.cash), e)) continue;
    if (types.length === 1) found.push([types[0], e]);
    left = left.filter(m => !month.includes(m));
    break;
  }
  const usual = list => {
    const n = new Map();
    for (const e of list) { const k = JSON.stringify([e.category, e.subcategory]); n.set(k, (n.get(k) ?? 0) + 1); }
    return n.size ? JSON.parse([...n].reduce((a, x) => (x[1] > a[1] ? x : a))[0]) : null;
  };
  const place = (type, name, words) => {
    const all = [...words.split("|"), name].map(w => w.toLowerCase()), named = s => all.includes((s ?? "").trim().toLowerCase());
    return usual(found.filter(f => f[0] === type).map(f => f[1])) ?? usual(entered.filter(e => named(e.subcategory) || (!e.subcategory && named(e.category)))) 
      ?? usual(entered.filter(e => named(e.category)).map(e => ({ ...e, subcategory: "" }))) ?? [names.investments, name];
  };
  const places = { Dividend: place("Dividend", names.dividends, DIVIDEND_WORDS), Interest: place("Interest", names.interest, INTEREST_WORDS) };
  return left.map(m => ({ date: m.date, time: "", cents: Math.sign(m.cash) * Math.round(Math.abs(m.cash) * 100), category: places[m.type][0], subcategory: places[m.type][1], from: "", to: "", note: m.name, broker: m.broker }));
}

/** Cents invested on dates starting with the prefix. */
export const investedIn = (x, prefix) => Math.round(sum(x.trades.filter(t => t.date.startsWith(prefix)), t => t.amount) * 100) + sum(x.own.filter(e => e.date.startsWith(prefix)), e => e.cents);

/** Savings plans that were active lately, with the next purchase. */
export function plansDue(p) {
  const latest = new Map();
  for (const m of p.moves) if (m.planned && m.type === "Buy") latest.set(`${m.broker}|${m.isin}`, m);
  return [...latest.values()].filter(m => days(m.date) >= days(p.last[m.broker]) - 45).map(m => {
    const [y, mo, d] = m.date.split("-").map(Number), end = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate(); // the 31st becomes the 30th
    return { broker: m.broker, isin: m.isin, name: m.name, amount: Math.round(-m.cash * 100) / 100, due: new Date(Date.UTC(y, mo, Math.min(d, end))).toISOString().slice(0, 10), price: p.prices[m.isin]?.value ?? m.price };
  }).sort((a, b) => (a.due < b.due ? -1 : 1));
}

/** Checks the last digit too, which finds nearly every typing mistake. */
export function isIsin(s) {
  if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(s)) return false;
  const digits = [...s].map(c => parseInt(c, 36)).join("");
  return [...digits].reverse().reduce((t, c, i) => { const d = Number(c) * (i % 2 ? 2 : 1); return t + (d > 9 ? d - 9 : d); }, 0) % 10 === 0;
}

/** 1,554533 or 1.554533 as text with a decimal point; null if it is not a clear number. The only separator is always the decimal one. */
export function parseShares(text) {
  const s = text.trim().replace(",", ".");
  return /^\d{1,9}(\.\d{1,10})?$/.test(s) && Number(s) > 0 ? s.replace(/^0+(?=\d)/, "") : null;
}

/** The record to save for a typed trade. Amounts are cents, shares a text. */
export const record = t => ({
  source: OWN, broker: t.broker, date: t.date, type: t.type, isin: t.isin, name: t.name, shares: t.type === "Dividend" ? "0" : t.shares,
  amount: (t.cents / 100).toFixed(2), tax: ((t.taxCents ?? 0) / 100).toFixed(2), plan: !!t.plan, known: t.known, entered: t.entered,
});
