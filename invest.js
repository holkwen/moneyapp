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
