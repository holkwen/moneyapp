// Recurring payments: works out the dates of a rule and what is due. No browser UI here, so Node can test it.
// A rule: { start, every, unit: "week" | "month" | "year", last, shift: "next" | "previous" | "keep", since, end, ask, paused,
//   cents, owed, category, subcategory, from, to, note, modified }, or { deleted: true, modified }. FORMAT.md describes it.
// Every payment has a planned date, which only depends on the schedule, and the date on which it happens, which skips closed days.
// Desktop: Recurring.cs has the same rules, and recurring-cases.json tests both.

import { balances, unitsOf } from "./core.js";

const DAY = 864e5, SPARE = 10; // SPARE: more days than any payment is moved
const number = date => Date.parse(date + "T00:00:00Z") / DAY;
const text = n => new Date(n * DAY).toISOString().slice(0, 10);
const months = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
const length = month => new Date(Date.UTC(Math.floor(month / 12), month % 12 + 1, 0)).getUTCDate();

export const addDays = (date, days) => text(number(date) + days);
export const firstOfNextMonth = date => addDays(date.slice(0, 8) + "01", length(months(date)));

/** Easter Sunday in the Gregorian calendar, as a day number. */
function easter(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return Date.UTC(year, Math.floor(n / 31) - 1, n % 31 + 1) / DAY;
}

/** Weekends are closed everywhere. In euros, so are the days on which banks do not settle payments between each other. */
function open(n, currency) {
  const date = new Date(n * DAY), weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  if (currency !== "EUR") return true;
  const fromEaster = n - easter(date.getUTCFullYear());
  return !["01-01", "05-01", "12-25", "12-26"].includes(text(n).slice(5)) && fromEaster !== -2 && fromEaster !== 1;
}

function moved(planned, rule, currency) {
  const step = rule.last || rule.shift === "previous" ? -1 : rule.shift === "next" ? 1 : 0;
  let n = number(planned);
  while (step && !open(n, currency)) n += step;
  return text(n);
}

/** The planned date number k. The 31st is the last day in shorter months. */
function planned(rule, k) {
  if (rule.unit === "week") return addDays(rule.start, 7 * rule.every * k);
  const month = months(rule.start) + k * rule.every * (rule.unit === "year" ? 12 : 1), days = length(month);
  const day = rule.last ? days : Math.min(Number(rule.start.slice(8)), days);
  return `${String(Math.floor(month / 12)).padStart(4, "0")}-${String(month % 12 + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** The payments of a rule in order, from `since` on: { planned, date }. */
function* payments(rule, currency, from = rule.since) {
  const distance = rule.unit === "week" ? (number(from) - number(rule.start)) / 7 : (months(from) - months(rule.start)) / (rule.unit === "year" ? 12 : 1);
  for (let k = Math.max(0, Math.floor(distance / rule.every) - 1); ; k++) {
    const p = planned(rule, k);
    if (rule.end && p > rule.end || p > "9990") return;
    if (p >= rule.since && p >= from) yield { planned: p, date: moved(p, rule, currency) };
  }
}

/** The same on every device, so that a payment two devices add is one entry after merging. */
export const idOf = (rule, planned) => `r|${rule}|${planned}`;
export const isFromRule = id => id.startsWith("r|");
const active = recurring => Object.entries(recurring).filter(([, r]) => !r.deleted && !r.paused);

/** Payments up to today that are neither in the entries nor deleted (or skipped, which is the same): { id, key, rule, planned, date }. */
export function due(recurring, entries, deleted, today, currency) {
  const rules = active(recurring);
  if (!rules.length) return [];
  const known = new Set(entries.map(e => e.id)), found = [], limit = addDays(today, SPARE);
  for (const [key, rule] of rules) for (const p of payments(rule, currency)) {
    if (p.planned > limit) break;
    const id = idOf(key, p.planned);
    if (p.date <= today && !known.has(id) && !Object.hasOwn(deleted, id)) found.push({ id, key, rule, ...p });
  }
  return found.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.id < b.id ? -1 : 1));
}

/** What leaves an account comes first on a day, then transfers, last of them those that pay what is owed, then income. */
const rank = ({ from, to, owed }) => (!to ? 0 : !from ? 3 : owed ? 2 : 1);

/** What an account owes at the end of a day, such as a credit card. What was transferred to it since, up to today, is already paid. */
export function owed(account, date, entries, today, money) {
  let units = 0;
  for (const e of entries) {
    const counts = e.opening || e.date <= date;
    if (e.from === account && counts) units += unitsOf(e, "from", money);
    if (e.to === account && (counts || e.from && e.date <= today)) units -= unitsOf(e, "to", money);
  }
  return Math.max(0, units);
}

/** Due payments with their amounts: those that pay what is owed get it from the entries and the payments before them, and are left out if it is nothing. */
export function priced(payments, entries, today, money) {
  if (!payments.some(p => p.rule.owed)) return payments;
  const known = [...entries], result = [];
  for (const p of [...payments].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : rank(a.rule) - rank(b.rule)))) {
    const { from, to } = p.rule, cents = p.rule.owed ? owed(to, p.date, known, today, money) : p.rule.cents;
    if (!cents) continue;
    known.push({ date: p.date, from, to, cents });
    result.push({ ...p, rule: { ...p.rule, cents } });
  }
  return result;
}

/** The next dates after a day. */
export function next(rule, after, currency, count = 1) {
  const dates = [], from = addDays(after, -SPARE);
  for (const p of payments(rule, currency, from > rule.since ? from : rule.since)) {
    if (p.date > after) dates.push(p.date);
    if (dates.length === count) break;
  }
  return dates;
}

/**
 * What the known payments of the next days do to each account: recurring ones, and entries with a later date. Everyday spending is not guessed.
 * What still waits for an answer counts today. On the same day, money leaves an account before any arrives, so the lowest balance is the worst case.
 * moves: { id, key, date, open, about, item, fromAfter, toAfter }, where item is the rule or entry, `about` means that the amount may differ, and
 * the balances after it are in units of each account. accounts, only those that pay something: { account, now, lowest, date, id, about, below };
 * date and id say what leads to the lowest balance (empty if it is today's), below is the first day under zero, unless it is so already or the
 * account is one that is paid off regularly, such as a credit card.
 * expected: the balance of every account at the end of the month, whose last day is `end`, in units of each account.
 * Desktop: Outlook.cs has the same rules, and outlook-cases.json tests both.
 */
export function outlook(recurring, entries, deleted, money, today, currency, days = 31) {
  const until = addDays(today, days), later = e => !e.opening && e.date > today;
  const cards = new Set(Object.values(recurring).filter(r => !r.deleted && r.owed).map(r => r.to));
  const moves = [
    ...priced(due(recurring, entries, deleted, until, currency), entries, today, money).map(p => ({ id: p.id, key: p.key, date: p.date > today ? p.date : today, open: p.date <= today, about: p.rule.ask, item: p.rule })),
    ...entries.filter(e => later(e) && e.date <= until).map(e => ({ id: e.id, key: "", date: e.date, open: false, about: false, item: e })),
  ].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : rank(a.item) - rank(b.item) || (a.id < b.id ? -1 : 1)));
  const start = balances(entries.filter(e => !later(e)), money), accounts = [];
  for (const account of [...new Set(moves.flatMap(m => [m.item.from, m.item.to]))].filter(Boolean).sort()) {
    const now = start.get(account) ?? 0, result = { account, now, lowest: now, date: "", id: "", about: false, below: "" };
    const steps = moves.flatMap(m => ["from", "to"].filter(side => m.item[side] === account).map(side => ({ m, side })));
    steps.sort((a, b) => (a.m.date !== b.m.date ? (a.m.date < b.m.date ? -1 : 1) : (a.side === "to") - (b.side === "to")));
    let balance = now, about = false;
    for (const { m, side } of steps) {
      balance += (side === "to" ? 1 : -1) * unitsOf(m.item, side, money);
      m[side + "After"] = balance;
      about ||= m.about;
      if (balance < result.lowest) Object.assign(result, { lowest: balance, date: m.date, id: m.id, about });
      if (now >= 0 && balance < 0 && !cards.has(account)) result.below ||= m.date;
    }
    if (steps.some(s => s.side === "from")) accounts.push(result);
  }
  const end = addDays(firstOfNextMonth(today), -1), expected = new Map(start);
  for (const m of moves) if (m.date <= end) for (const side of ["from", "to"]) {
    const account = m.item[side];
    if (account) expected.set(account, (expected.get(account) ?? 0) + (side === "to" ? 1 : -1) * unitsOf(m.item, side, money));
  }
  return { moves, accounts, end, expected };
}

/** The entry of a payment. Its time of change is fixed, so that a correction or deletion on any device is always later. */
export const entryOf = ({ id, rule, planned, date }, n) => ({
  id, n, date, time: "", cents: rule.cents, category: rule.category, subcategory: rule.subcategory, from: rule.from, to: rule.to, note: rule.note, modified: planned + "T00:00:00.000Z",
});

export const sameSchedule = (a, b) => ["start", "every", "unit", "last"].every(k => a[k] === b[k]);

/** A changed rule. With another schedule, after a pause or after its end, it counts from today on, so that no past payments appear. */
export const revise = ({ owed, ...old }, rule, today) => {
  const same = sameSchedule(old, rule) && !(old.paused && !rule.paused) && !(old.end && old.end < today && rule.end !== old.end);
  return { ...old, ...rule, since: same ? old.since : today };
};

/** Whether payments waiting for an answer have to be settled first, because the change would drop them or add them unasked. */
export const needsAnswers = (old, rule) => rule.since !== old.since || old.ask && !rule.ask;
