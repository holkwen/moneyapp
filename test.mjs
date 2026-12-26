// node test.mjs [AndroMoney.csv [backup-to-write.json password [groups as JSON, such as {"Wages":"income"}]]]
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import * as core from "./core.js";
import * as invest from "./invest.js";
import * as recur from "./recur.js";

for (const [text, cents] of [["12,50", 1250], ["12.5", 1250], ["1.234,56", 123456], ["1,234.56", 123456], ["1.234", 123400],
  ["0,07", 7], ["19.99", 1999], ["1 500", 150000], ["$1,234.50", 123450], ["£7", 700], ["12,50 €", 1250], ["", null], ["12,345,6", null], ["1.2.3", null], ["-5", null], ["abc", null]])
  assert.equal(core.parseAmount(text), cents, `amount ${text}`);

const entry = (n, cents, category, from, to) => ({ id: "e" + n, n, date: "2026-12-01", time: "", cents, category, subcategory: "", from, to, note: 'quote " and ü €', modified: "" });
const sample = { schema: 1, currency: "EUR", deleted: {}, entries: [
  { ...entry(1, 10000, "", "", "Cash"), date: "", opening: true }, entry(2, 3000, "Meals", "Cash", ""), entry(3, 500, "Refunds", "", "Cash"),
  entry(4, 1000, "Investments", "Cash", ""), entry(5, 200, "Investments", "", "Cash"), entry(6, 2500, "Move", "Cash", "Bank")] };
// only the group decides, never the name
const groups = { Refunds: { group: "refund", names: {}, modified: "" }, Investments: { group: "investment", names: {}, modified: "" } };
assert.deepEqual(core.totals(sample.entries, "2026-12"), { income: 700, expense: 4000, investment: 0 });
assert.deepEqual(core.totals(sample.entries, "2026-12", groups), { income: 200, expense: 2500, investment: 1000 });
assert.deepEqual([...core.balances(sample.entries)], [["Cash", 4200], ["Bank", 2500]]);

assert.deepEqual(core.spending(sample.entries, "2026-12", undefined, groups), [{ name: "Meals", cents: 3000, count: 1 }, { name: "Refunds", cents: -500, count: 1 }]);
{ // income by category adds up to the income
  const income = core.spending(sample.entries, "2026", undefined, groups, true);
  assert.equal(income.reduce((s, g) => s + g.cents, 0), core.totals(sample.entries, "2026", groups).income);
  assert.ok(income.every(g => g.name !== "Refunds" && g.cents > 0), "refunds are not income");
}
assert.equal(core.spending(sample.entries, "2026", undefined, groups).reduce((s, g) => s + g.cents, 0), core.totals(sample.entries, "2026", groups).expense);
assert.deepEqual([core.shift("2026-12", 1), core.shift("2026-01", -1), core.shift("2026-03", -14), core.shift("2026", -1)], ["2027-01", "2025-12", "2025-01", "2025"]);

// correcting a balance changes the opening balance only
for (const [account, target] of [["Cash", 5000], ["Cash", -100], ["Bank", 0], ["Bank", 2500]]) {
  const fixed = { id: "new", n: 99, modified: "", ...core.openingFor(sample.entries, account, target) };
  const all = [...sample.entries.filter(e => e.id !== fixed.id), fixed];
  core.checkData({ ...sample, entries: all });
  assert.equal(core.balances(all).get(account), target, `${account} becomes ${target}`);
  assert.deepEqual(core.totals(all), core.totals(sample.entries), "income and expenses unchanged");
  assert.equal(fixed.id, account === "Cash" ? "e1" : "new");
}

// groups decide what counts, names are only shown
const cat = (group, names = {}, more = {}) => ({ group, names, hidden: false, modified: "2026-12-19T10:00:01.000Z", ...more });
const categories = { "Meals": cat("expense", { en: "Food", de: "Essen" }), "Meals\nBäcker": cat("", { en: "Bread" }), "Investments": cat("expense"), "Wages": cat("income"), "Old": cat("expense", {}, { hidden: true }), "Eats": cat("", { en: "Food" }) };
assert.deepEqual(core.totals(sample.entries, "", categories), { income: 500, expense: 3800, investment: 0 }, "the group wins over the name");
assert.equal(core.kindOf(entry(9, 1, "Meals", "", "Cash"), categories), "refund");
for (const [from, to] of [["Cash", ""], ["", "Cash"]]) assert.deepEqual(core.totals([entry(9, 1, "Fix", from, to)], "", { Fix: cat("correction") }), { income: 0, expense: 0, investment: 0 });
assert.equal(core.kindOf(entry(9, 1, "Meals", "", "Cash")), "income", "without a group the direction decides");
const en = core.labels(sample.entries, categories, "en"), plain = core.labels(sample.entries, categories);
assert.deepEqual([en.category("Eats"), en.category("Meals"), en.subcategory("Meals", "Bäcker"), en.category("Move"), plain.category("Meals")], ["Food", "Food (Meals)", "Bread", "Move", "Meals"]);
assert.deepEqual([en.categoryKey("Food (Meals)"), en.categoryKey("Food"), en.subcategoryKey("Meals", "Bread"), en.categoryKey("New")], ["Meals", "Eats", "Bäcker", "New"]);
assert.deepEqual(core.choices([], categories, "expense").sort(), ["Investments", "Meals"].sort(), "no hidden ones");
assert.deepEqual([core.choices([], categories, "income"), core.choices([], categories, "expense", "Meals")], [["Wages"], ["Bäcker"]]);
const named = { ...sample, schema: 2, categories }, renamed = { ...named, categories: { ...categories, "Wages": cat("income", { "": "Pay" }, { modified: "2026-12-19T10:00:02.000Z" }) } };
core.checkData(named);
assert.throws(() => core.checkData({ ...named, categories: { x: cat("nonsense") } }), /not valid/);
assert.throws(() => core.checkData({ ...named, schema: 7 }), /newer version/);
{ // holdings from broker records
  const line = (type, when, more) => ({ source: "x", broker: "Broker", type, when, isin: "US0378331005", name: "Apple", shares: "0", cash: "0", text: "", original: {}, modified: "", ...more });
  const own = (type, date, more) => ({ source: "own", broker: "Broker", type, date, isin: "US0378331005", name: "Apple", shares: "0", amount: "0", tax: "0", plan: false, known: "2026-12-10T10:00:00", entered: date, modified: "", ...more });
  const base = { "x|1": line("Transfer", "2026-12-01T10:00:00", { isin: "", cash: "1000" }), "x|2": line("Buy", "2026-12-10T10:00:00", { shares: "4", cash: "-400" }), "prices|latest": { source: "prices", values: { US0378331005: { price: "150", time: "2026-12-18T20:00:00" } }, modified: "" } };
  const apple = r => invest.portfolio(r).holdings[0];
  assert.deepEqual([apple(base).shares, apple(base).cost, apple(base).worth], [4, 400, 600]);
  const typed = { ...base, "own|a": own("Buy", "2026-12-12", { shares: "1", amount: "140" }), "own|b": own("Sell", "2026-12-13", { shares: "2.5", amount: "350", tax: "10" }) };
  assert.deepEqual([apple(typed).shares, apple(typed).cost, apple(typed).realised], [2.5, 270, 90]);
  assert.deepEqual(invest.portfolio({ ...typed, "x|3": line("Buy", "2026-12-12T09:00:00", { shares: "1", cash: "-140" }) }).lines.map(l => l.state), ["in-export", "counted"], "an export replaces typed trades");
  assert.equal(invest.portfolio({ ...base, "own|c": own("Sell", "2026-12-13", { shares: "5", amount: "1" }) }).oversold, "Apple");
  const entries = [{ date: "2026-12-01", cents: 100000, from: "Giro", to: "My broker" }, { date: "2026-12-12", cents: 5000, from: "Giro", to: "My broker" }], w = invest.wealth(invest.portfolio(base), entries, new Map([["Giro", 20000], ["My broker", 105000]]));
  assert.deepEqual([w.total, w.other], [200 + 600 + 600 + 50, 200], "later deposits count");
  assert.equal(invest.portfolio({}), null);
  const examples = JSON.parse(readFileSync(new URL("invested-cases.json", import.meta.url), "utf8"));
  const moved = c => invest.portfolio(Object.fromEntries(c.moves.map(([date, type, cash], i) => [`x|${i}`, line(type, `${date}T10:00:00`, { isin: type === "Transfer" ? "" : "US0378331005", cash: String(cash), shares: type === "Buy" ? "1" : type === "Sell" ? "-1" : "0" })])));
  for (const c of examples.income) {
    const list = [{ opening: true, date: "", cents: 0, from: "", to: "My Broker" }, ...c.entries.map(([date, amount, to]) => ({ date, cents: Math.round(amount * 100), from: "", to, category: "Income", subcategory: "Yield" }))];
    const x = invest.income(moved(c), list, () => "income", { dividends: "Dividends", interest: "Interest", investments: "Investments" });
    assert.equal(x.reduce((s, e) => s + e.cents, 0), Math.round(c.missing * 100), c.name);
    if (c.name === "nothing entered") assert.deepEqual(x.map(e => `${e.category}/${e.subcategory}`), ["Investments/Dividends", "Investments/Interest"]);
    if (c.name.startsWith("a month")) assert.deepEqual(x.map(e => `${e.category}/${e.subcategory}`), ["Investments/Interest"]);
  }
  // the user's own category is used, whatever its language
  for (const [category, subcategory, want] of [["Доход", "Проценты", "Доход/Проценты"], ["zinsen", "", "zinsen/"], ["Проценты", "Bank", "Проценты/"], ["Einkommen", "Rente", "Investments/Interest"]])
    assert.deepEqual(invest.income(moved(examples.income[0]), [{ date: "2025-01-01", cents: 100, from: "", to: "Giro", category, subcategory }], () => "income", { dividends: "Dividends", interest: "Interest", investments: "Investments" }).map(e => `${e.category}/${e.subcategory}`), ["Investments/Dividends", want]);
  for (const c of examples.cases) {
    const p = moved(c);
    const list = [{ opening: true, date: "", cents: 0, from: "", to: "My Broker" }, { opening: true, date: "", cents: 0, from: "", to: "Giro" }, ...c.entries.map(([date, amount, from, to], n) => ({ n, date, cents: amount * 100, from, to }))];
    const x = invest.invested(p, list, e => (e.to ? "transfer" : "investment"));
    assert.deepEqual([x.own.map(e => e.n).sort(), invest.investedIn(x, "2026")], [c.own, c.invested * 100], c.name);
  }
  assert.deepEqual(["US0378331005", "US0378331006", "x"].map(invest.isIsin), [true, false, false]);
  assert.deepEqual(["1,5", "10", "1.000,5", "0", "x"].map(invest.parseShares), ["1.5", "10", null, null, null]);
}
{ // broker records are kept and merged without being understood
  const rec = (x, modified = "2026-12-19T10:00:00.000Z") => ({ source: "own", nested: { b: "1", a: "2" }, x, modified });
  const held = { ...named, schema: 3, investments: { "own|1": rec("a"), "own|2": rec("b") } };
  const later = { ...held, investments: { "own|1": rec("changed", "2026-12-19T11:00:00.000Z"), "own|3": { deleted: true, modified: "2026-12-19T11:00:00.000Z" } } };
  core.checkData(held);
  assert.throws(() => core.checkData({ ...held, investments: { x: { modified: 1 } } }), /not valid/);
  assert.throws(() => core.checkData({ ...held, investments: undefined }), /not valid/);
  const both = core.merge(held, later);
  assert.equal(both.schema, 3);
  assert.deepEqual([both.investments["own|1"].x, both.investments["own|2"].x, both.investments["own|3"].deleted], ["changed", "b", true]);
  assert.equal(core.differences(both, core.merge(later, held)), 0, "the order of merging does not matter");
  assert.deepEqual(core.merge(sample, held).investments, held.investments, "a device without records gets them");
  assert.deepEqual([core.differences(held, named), core.differences(named, held), core.differences(later, held)], [2, 0, 2]);
  const turned = { ...held, investments: { ...held.investments, "own|1": { modified: "2026-12-19T10:00:00.000Z", x: "a", nested: { a: "2", b: "1" }, source: "own" } } };
  assert.equal(core.differences(turned, held), 0, "the order of fields does not matter");
  assert.deepEqual(core.replacement(held, sample).investments, held.investments, "importing again keeps them");
}
assert.deepEqual(core.merge(named, renamed), core.merge(renamed, named));
assert.equal(core.merge(named, renamed).categories.Wages.names[""], "Pay", "later name wins");
assert.deepEqual(core.merge(sample, named).categories, categories, "a device without categories gets them");
assert.equal(core.merge(sample, sample).schema, 1);
assert.deepEqual([core.differences(named, sample), core.differences(sample, named), core.differences(renamed, named)], [6, 0, 1]);
assert.deepEqual(core.replacement(named, sample).categories, categories, "importing again keeps the categories");

{ // accounts in other currencies
  const day = "2026-12-01", at = s => `2026-12-19T10:00:0${s}.000Z`;
  for (const [text, decimals, units] of [["0,00012345", 8, 12345], ["1.234", 8, 123400000], ["1.234,5", 8, 123450000000], ["1.234.567", 8, 123456700000000], ["0.123456789", 8, null], ["100000000", 8, null], ["12,5", 2, 1250], ["x", 8, null]])
    assert.equal(core.parseUnits(text, decimals), units, `${text} with ${decimals} decimals`);
  for (const [text, known, point, rate] of [["1,085", undefined, ",", 1.085], ["1.085", undefined, ",", 1085], ["1.085", 1.1, ",", 1.085], ["88.000", 90000, ".", 88000], ["88.000,5", undefined, ".", 88000.5], ["88000", undefined, ",", 88000], ["0", 1, ",", null], ["0,000", 1, ",", null], ["-1", 1, ",", null], ["abc", 1, ",", null]])
    assert.equal(core.parseRate(text, known, point), rate, `rate ${text}`);
  assert.deepEqual([0.0061, 1e-9, 88000.5, 1 / 3].map(core.rateText), ["0.0061", "0.000000001", "88000.5", "0.3333333333"]);
  let currencies = core.noteRate({}, "USD", "2026-12-01", 0.9);
  currencies = core.noteRate(currencies, "USD", "2026-12-10", 0.95); currencies = core.noteRate(currencies, "BTC", day, 80000); currencies = core.noteRate(currencies, "XAU", day, 3500, "Gold");
  assert.equal(core.noteRate(currencies, "USD", "2026-12-12", 0.95), currencies, "a rate that already applies is not stored again");
  assert.deepEqual([currencies.USD.decimals, currencies.BTC.decimals, currencies.BTC.name, currencies.XAU.name], [2, 8, "Bitcoin", "Gold"]);
  const accounts = { Dollars: { currency: "USD", modified: at(1) }, Coins: { currency: "BTC", modified: at(1) } }, money = { accounts, currencies };
  assert.deepEqual(["2026-11-01", "2026-12-05", undefined].map(d => core.rateOf("USD", money, d).rate), [0.9, 0.9, 0.95]);
  const list = [{ ...entry(1, 100000, "", "", "Cash"), date: "", opening: true }, { ...entry(2, 9000, "Move", "Cash", "Dollars"), toUnits: 10000 },
    { ...entry(3, 1800, "Meals", "Dollars", ""), fromUnits: 2000 }, { ...entry(4, 4500, "Move", "Dollars", "Coins"), fromUnits: 5000, toUnits: 56250 }];
  assert.deepEqual([...core.balances(list, money)], [["Cash", 91000], ["Dollars", 3000], ["Coins", 56250]], "each in its own currency");
  assert.deepEqual([...core.worth(list, money)], [["Cash", 91000], ["Dollars", 2850], ["Coins", 4500]], "at the newest rates");
  assert.deepEqual(core.totals(list, "2026-12"), { income: 0, expense: 1800, investment: 0 }, "a past expense keeps its rate");
  const opening = core.openingFor(list, "Coins", 100000000, money), fixed = [...list, { id: "o", n: 9, modified: "", ...opening }];
  assert.deepEqual([core.balances(fixed, money).get("Coins"), opening.toUnits, opening.cents], [100000000, 99943750, 7995500]);
  const below = core.openingFor(fixed, "Coins", -5, money); assert.ok(below.fromUnits && !("toUnits" in below));
  const full = core.bundle("EUR", list, {}, {}, {}, accounts, currencies); assert.equal(full.schema, 4); core.checkData(full);
  for (const bad of [{ accounts: undefined }, { currencies: { USD: { ...currencies.USD, rates: { [day]: "0" } } } }, { currencies: { USD: { ...currencies.USD, decimals: 9 } } }, { accounts: { x: {} } }, { entries: [{ ...list[1], toUnits: 1.5 }] }])
    assert.throws(() => core.checkData({ ...full, ...bad }), /not valid/, JSON.stringify(bad).slice(0, 60));
  // two devices enter rates
  const a = { ...full, currencies: core.noteRate(currencies, "USD", "2026-12-15", 0.96) }, b = { ...full, currencies: core.noteRate(currencies, "USD", "2026-12-16", 0.97) };
  assert.deepEqual(core.merge(a, b), core.merge(b, a)); assert.deepEqual(Object.keys(core.merge(a, b).currencies.USD.rates).length, 4, "both rates kept");
  assert.equal(core.differences(core.merge(a, b), core.merge(b, a)), 0); assert.equal(core.differences(a, full), 1); assert.equal(core.differences({ ...full, entries: [{ ...list[1], toUnits: 1 }] }, full), 1);
  assert.deepEqual(core.merge(sample, full).accounts, accounts, "a device without them gets them");
  const again = core.replacement(full, sample); core.checkData(again); assert.equal(core.currencyOf("Dollars", again), "", "an import in one currency starts over");
  assert.deepEqual([...core.balances([{ ...entry(5, 9000, "x", "", "Dollars") }], money)], [["Dollars", 10000]], "an amount without units is converted");
}

const key = await core.deriveKey("correct horse battery");
const text = await core.encryptBackup(sample, key);
const open = async (t, password = "correct horse battery") => {
  const b = core.readHeader(t);
  return core.decryptBackup(b, await core.deriveKey(password, b.salt, b.iterations));
};
assert.deepEqual(await open(text), sample);
assert.deepEqual(await open(await core.encryptBackup(named, key)), named);
assert.ok(!text.includes("Cash"), "nothing readable in the file");
assert.notEqual(JSON.parse(await core.encryptBackup(sample, key)).iv, JSON.parse(text).iv, "a new iv every time");
await assert.rejects(open(text, "wrong password"), /Wrong password/);
for (const change of [{ created: "2030-01-01T00:00:00.000Z" }, { data: JSON.parse(text).data.replace(/^./, c => c === "A" ? "B" : "A") }])
  await assert.rejects(open(JSON.stringify({ ...JSON.parse(text), ...change })), /Wrong password/);
assert.equal(JSON.parse(text).version, 2, "compressed");
await assert.rejects(open(JSON.stringify({ ...JSON.parse(text), version: 1 })), /Wrong password/, "the version is authenticated, too");
{ // version 1, as written by browsers without CompressionStream and by older versions, is still read
  const saved = globalThis.CompressionStream; globalThis.CompressionStream = undefined;
  const old = await core.encryptBackup(sample, key); globalThis.CompressionStream = saved;
  assert.equal(JSON.parse(old).version, 1); assert.deepEqual(await open(old), sample);
  const many = { ...sample, entries: Array.from({ length: 500 }, (_, i) => ({ ...sample.entries[0], id: "id-" + i, n: i + 1 })) };
  globalThis.CompressionStream = undefined; const big1 = await core.encryptBackup(many, key); globalThis.CompressionStream = saved;
  const big2 = await core.encryptBackup(many, key);
  assert.ok(big2.length * 5 < big1.length, `compressed ${big2.length} vs ${big1.length}`); assert.deepEqual(await open(big2), many);
}
assert.throws(() => core.readHeader("{}"), /not a backup/);
assert.throws(() => core.checkData({ ...sample, entries: [...sample.entries, sample.entries[0]] }), /not valid/);

// merging: two devices start from the same data, then both change it
const at = s => `2026-12-19T10:00:0${s}.000Z`, sort = d => ({ ...d, entries: [...d.entries].sort((x, y) => x.n - y.n) });
const change = (d, n, props) => ({ ...d, entries: d.entries.map(e => e.n === n ? { ...e, ...props } : e) });
const drop = (d, n, time) => ({ ...d, entries: d.entries.filter(e => e.n !== n), deleted: { ...d.deleted, ["e" + n]: time } });
const add = (d, n, time) => ({ ...d, entries: [...d.entries, { ...entry(n, 100, "Meals", "Cash", ""), modified: time }] });
const phone = drop(add(change(sample, 2, { cents: 1, modified: at(1) }), 7, at(1)), 5, at(3));
const desktop = change(add(change(sample, 2, { cents: 2, modified: at(2) }), 8, at(1)), 5, { cents: 9, modified: at(2) });
const merged = sort(core.merge(phone, desktop));
assert.deepEqual(merged, sort(core.merge(desktop, phone)), "order does not matter");
assert.deepEqual(merged.entries.map(e => e.n), [1, 2, 3, 4, 6, 7, 8], "both additions kept, later deletion wins");
assert.equal(merged.entries[1].cents, 2, "later edit wins");
assert.equal(core.merge(drop(sample, 5, at(1)), desktop).entries.find(e => e.n === 5).cents, 9, "an edit after a deletion wins");
assert.deepEqual(sort(core.merge(merged, phone)), merged, "merging an old file again changes nothing");
assert.equal(core.differences(merged, merged), 0);
assert.ok(core.differences(merged, phone) > 0);
const replaced = core.replacement(merged, sample);
assert.deepEqual(sort(core.merge(replaced, merged)), sort(replaced), "a replacement wins over the old data");
assert.ok(core.stamp("2999-01-01T00:00:00.000Z") > "2999-01-01T00:00:00.000Z");

// starting without data
{
  const starter = core.bundle("USD", [], {}, core.STARTER);
  core.checkData(starter);
  assert.deepEqual(["en-GB", "en-US", "de", "de-CH", "cs", "bg-BG", "ru", "", "ja"].map(core.currencyFor), ["GBP", "USD", "EUR", "CHF", "CZK", "EUR", "EUR", "EUR", "JPY"]);
  for (const c of core.CURRENCIES) assert.ok(new Intl.NumberFormat("en", { style: "currency", currency: c }).resolvedOptions().maximumFractionDigits <= 2, c);
  assert.deepEqual(core.choices([], core.STARTER, "transfer"), ["Transfer"]);
  assert.ok(core.choices([], core.STARTER, "income").includes("Refunds") && !core.choices([], core.STARTER, "expense").includes("Refunds"));
  assert.equal(core.kindOf({ category: "Refunds", from: "", to: "A" }, core.STARTER), "refund");
  // a new device that has not entered anything takes the currency of the file; otherwise different currencies are refused
  const blank = core.bundle("EUR", [], {}), dollars = { ...sample, currency: "USD" };
  assert.deepEqual([core.merge(blank, dollars).currency, core.merge(dollars, blank).currency], ["USD", "USD"]);
  assert.throws(() => core.merge(sample, dollars), /different currencies/);
  assert.throws(() => core.merge({ ...blank, deleted: { x: "2026-12-19T10:00:00.000Z" } }, dollars), /different currencies/);
  // starting on a second device never undoes a change made on the first
  const edited = { ...core.STARTER, Other: { ...core.STARTER.Other, hidden: true, modified: core.stamp("") } }, first = core.bundle("USD", sample.entries, {}, edited);
  assert.ok(core.merge(first, starter).categories.Other.hidden && core.merge(starter, first).categories.Other.hidden);
}

// recurring payments: the dates, with the same cases as the desktop app
for (const c of JSON.parse(readFileSync(new URL("./recurring-cases.json", import.meta.url), "utf8"))) {
  const rule = { since: c.rule.start, end: "", ask: false, paused: false, ...c.rule };
  assert.deepEqual(recur.due({ a: rule }, [], {}, c.today, c.currency).map(p => [p.planned, p.date]), c.due, c.name);
  assert.deepEqual(recur.next(rule, c.today, c.currency, Math.max(1, c.next.length)), c.next, `${c.name}: next`);
}
// what comes, with the same cases as the desktop app
for (const c of JSON.parse(readFileSync(new URL("./outlook-cases.json", import.meta.url), "utf8"))) {
  const blank = { from: "", to: "", category: "", subcategory: "", note: "" }, rules = Object.fromEntries(Object.entries(c.rules).map(([k, r]) => [k, { ...blank, every: 1, unit: "month", last: false, shift: "keep", since: r.start, end: "", ask: false, paused: false, ...r }]));
  const { moves, accounts, expected } = recur.outlook(rules, c.entries.map(e => ({ ...blank, ...e })), Object.fromEntries((c.deleted ?? []).map(id => [id, ""])), {}, c.today, "EUR");
  assert.deepEqual(moves.map(m => [m.id, m.date, m.fromAfter ?? null, m.toAfter ?? null]), c.moves, c.name);
  assert.deepEqual(accounts.map(a => [a.account, a.now, a.lowest, a.date || null, a.id || null, a.about, a.below || null]), c.accounts, `${c.name}: accounts`);
  if (c.end) assert.deepEqual(Object.fromEntries(expected), c.end, `${c.name}: month end`);
}
{ // an account in another currency, in its own units
  const money = { accounts: { Dollars: { currency: "USD" } }, currencies: { USD: { name: "", decimals: 2, rates: { "2027-01-01": "0.5" } } } };
  const e = { id: "x", date: "2027-01-20", from: "Dollars", to: "", cents: 1000, fromUnits: 2000 };
  assert.deepEqual(recur.outlook({}, [e], {}, money, "2027-01-10", "EUR").accounts.map(a => [a.lowest, a.below]), [[-2000, "2027-01-20"]]);
}
{ // two devices, both offline
  const rent = { start: "2026-08-01", every: 1, unit: "month", last: false, shift: "next", since: "2026-08-01", end: "", ask: false, paused: false,
    cents: 90000, category: "Housing", subcategory: "", from: "Bank", to: "", note: "", modified: "2026-07-20T10:00:00.000Z" };
  const base = core.bundle("EUR", sample.entries, {}, {}, {}, {}, {}, { rent });
  core.checkData(base);
  assert.equal(base.schema, 5);
  assert.ok(!("recurring" in core.bundle("EUR", sample.entries, {}, {}, {}, { A: {} })), "files without rules stay as they were");
  const add = (d, today, n) => ({ ...d, entries: [...d.entries, ...recur.due(d.recurring, d.entries, d.deleted, today, "EUR").map((p, i) => recur.entryOf(p, n + i))] });
  const a = add(base, "2026-09-02", 7), b = add(base, "2026-09-05", 20), rents = d => d.entries.filter(e => recur.isFromRule(e.id)), both = (x, y) => { const m = core.merge(x, y); core.checkData(m); assert.deepEqual(rents(m).map(e => e.id).sort(), rents(core.merge(y, x)).map(e => e.id).sort()); return m; };
  assert.deepEqual(rents(a).map(e => e.date), ["2026-08-03", "2026-09-01"]);
  assert.equal(rents(both(a, b)).length, 2, "one entry for each payment");
  const id = recur.idOf("rent", "2026-08-01"), fixed = { ...a, entries: a.entries.map(e => (e.id === id ? { ...e, cents: 91000, modified: "2026-08-04T10:00:00.000Z" } : e)) };
  assert.equal(both(fixed, b).entries.find(e => e.id === id).cents, 91000, "a correction survives");
  const gone = { ...a, entries: a.entries.filter(e => e.id !== id), deleted: { [id]: "2026-08-04T10:00:00.000Z" } };
  assert.equal(rents(both(gone, b)).length, 1, "a deletion survives");
  assert.deepEqual(recur.due(gone.recurring, gone.entries, gone.deleted, "2026-09-02", "EUR"), [], "and is not added again");
  const early = recur.entryOf({ id: "r|x|2027-08-01", rule: rent, planned: "2027-08-01", date: "2027-07-30" }, 1);
  assert.ok(core.stamp(early.modified) > early.modified, "a change before the planned date wins, too");
  // changing a rule
  const now = "2026-09-20", dearer = recur.revise(rent, { ...rent, cents: 95000 }, now), later = recur.revise(rent, { ...rent, start: "2026-08-10" }, now);
  assert.deepEqual([dearer.since, later.since, recur.revise({ ...rent, paused: true }, rent, now).since, recur.revise(rent, { ...rent, paused: true }, now).since], ["2026-08-01", now, now, "2026-08-01"]);
  const over = { ...rent, end: "2026-08-31" };
  assert.deepEqual([recur.revise(over, { ...over, end: "" }, now).since, recur.revise(over, { ...over, cents: 1 }, now).since, recur.revise(rent, { ...rent, end: "2026-12-31" }, now).since], [now, "2026-08-01", "2026-08-01"], "going on after the end adds nothing for the time between");
  assert.deepEqual([[rent, dearer], [rent, later], [{ ...rent, ask: true }, rent], [rent, { ...rent, ask: true }]].map(([a, b]) => recur.needsAnswers(a, b)), [false, true, true, false]);
  assert.deepEqual(recur.due({ rent: later }, a.entries, {}, "2026-10-15", "EUR").map(p => p.date), ["2026-10-12"], "no past payments with a new schedule");
  assert.deepEqual(recur.outlook({ rent }, a.entries, {}, {}, "2026-09-02", "EUR").moves.map(p => p.date), ["2026-10-01"]);
  assert.deepEqual([...core.balances(a.entries)], [...core.balances(core.merge(a, base).entries)], "what is to come does not count");
  // paying all that is owed: older versions refuse the file, and turning it off leaves nothing behind
  const card = { ...rent, from: "Bank", to: "Card", ask: true, owed: true, cents: 0 }, cards = core.bundle("EUR", sample.entries, {}, {}, {}, {}, {}, { card });
  core.checkData(cards); assert.equal(cards.schema, 6); assert.equal(core.merge(base, cards).schema, 6);
  assert.ok(!("owed" in recur.revise(card, { ...rent, to: "Card" }, now)) && recur.revise(card, { ...card, paused: true }, now).owed);
  for (const bad of [{ cents: 5 }, { ask: false }, { from: "" }, { to: "" }, { owed: 1 }]) assert.throws(() => core.checkData({ ...cards, recurring: { card: { ...card, ...bad } } }), /not valid/, JSON.stringify(bad));
  // merging and replacing rules
  const changed = { ...base, recurring: { rent: { ...dearer, modified: "2026-09-20T10:00:00.000Z" } } }, ended = { ...base, recurring: { rent: { deleted: true, modified: "2026-09-21T10:00:00.000Z" } } };
  assert.equal(both(base, changed).recurring.rent.cents, 95000);
  assert.ok(both(ended, changed).recurring.rent.deleted);
  assert.equal(core.differences(changed, base), 1);
  assert.ok(core.merge(core.replacement(changed, sample), changed).recurring.rent.deleted, "an older file without the rule ends it");
  assert.equal(core.merge(core.replacement(ended, changed), ended).recurring.rent.cents, 95000);
  for (const bad of [{ every: 0 }, { every: 1.5 }, { unit: "day" }, { shift: "" }, { start: "2026-13-01" }, { cents: 0 }, { from: "" }, { ask: 1 }, { end: undefined }])
    assert.throws(() => core.checkData({ ...base, recurring: { rent: { ...rent, ...bad } } }), /not valid/, JSON.stringify(bad));
}

const [csv, out, password, groupsOf = "{}"] = process.argv.slice(2);
if (csv) {
  const { entries, currency, skipped } = core.fromAndroMoney(readFileSync(csv, "utf8")), chosen = Object.fromEntries(Object.entries(JSON.parse(groupsOf)).map(([k, group]) => [k, { group, names: {}, hidden: false, modified: "" }]));
  core.checkData(core.bundle(currency, entries, {}, chosen));
  const b = core.balances(entries);
  console.log(`${entries.length} entries, ${skipped} skipped, total ${[...b.values()].reduce((a, x) => a + x, 0) / 100} ${currency}`);
  console.log(Object.fromEntries([...b].map(([k, v]) => [k, v / 100])), "2026:", core.totals(entries, "2026", chosen));
  if (process.env.MONEYAPP_FILE_VERSION === "1") globalThis.CompressionStream = undefined; // a file as older versions wrote it
  if (out) writeFileSync(out, await core.encryptBackup(core.bundle(currency, entries, {}, chosen), await core.deriveKey(password)));
}
console.log("all tests passed");
