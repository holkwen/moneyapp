import * as core from "./core.js";
import * as store from "./store.js";
import * as invest from "./invest.js";
import * as i18n from "./i18n.js";
import * as recur from "./recur.js";

const { t, f: tf } = i18n;

let entries = [];
// changes: entries changed since the last backup. tested: a backup made with this password was opened again.
let meta = { currency: "EUR", changes: 0, lastBackup: null, key: null, tested: false, deleted: {}, file: null, remote: null, categories: {}, investments: {}, accounts: {}, currencies: {}, recurring: {}, language: "", uiLanguage: "", start: "" };
const FILE = "money.moneyapp"; // the same name everywhere; devices merge into it
let view = "add", form, search = "", limit = 100, opened = null, correcting = null, rating = null; // the account whose balance is being corrected, the currency whose rate is being changed

const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, "0");
const today = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const money = (cents, currency = meta.currency) => (cents / 100).toLocaleString(undefined, { style: "currency", currency });
const day = date => new Date(date + "T12:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

/** Builds an element. Text always goes in as text, never as HTML. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== "list") el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter(c => c != null && c !== false));
  return el;
}

/** Builds a part of a drawing. */
function drawn(tag, attributes, ...children) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}
const ICONS = {
  add: "M12 5v14 M5 12h14", history: "M8 6h12 M8 12h12 M8 18h12 M4 6h.01 M4 12h.01 M4 18h.01", reports: "M5 20v-9 M12 20V5 M19 20v-6",
  accounts: "M4 7h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4z M4 7l11-3v3 M16 13h.01", backup: "M7 18a4 4 0 0 1 0-8 5 5 0 0 1 10 0 4 4 0 0 1 0 8z",
  bank: "M4 10h16 M5 10l7-5 7 5 M7 10v7 M12 10v7 M17 10v7 M4 19h16", savings: "M5 12a7 6 0 0 1 14 0v4h-2v3h-3v-2h-4v2H7v-3a6 6 0 0 1-2-4z M15 11h.01", cash: "M3 7h18v10H3z M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  card: "M3 6h18v12H3z M3 10h18 M7 15h3", shares: "M4 17l5-5 4 3 7-8 M15 7h5v5", coin: "M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M12 8v8 M9.5 10h5 M9.5 14h5",
  in: "M12 5v14 M6 13l6 6 6-6", out: "M12 19V5 M6 11l6-6 6 6", move: "M4 9h15l-4-4 M20 15H5l4 4", repeat: "M4 11a8 8 0 0 1 14-4l2 2 M20 4v5h-5 M20 13a8 8 0 0 1-14 4l-2-2 M4 20v-5h5",
};
const icon = (name, size = 20) => drawn("svg", { class: "icon", viewBox: "0 0 24 24", width: size, height: size, "aria-hidden": "true" }, drawn("path", { d: ICONS[name] }));
const round = name => h("span", { class: "round" }, icon(name));

let toastTimer;
function toast(text, action, run) {
  $("toast").replaceChildren(h("span", {}, text), action ? h("button", { onclick: () => { $("toast").className = ""; run(); } }, action) : "");
  $("toast").className = "show";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").className = ""; }, 6000);
}
/** Wraps a handler so that a failure is always shown. */
const guard = f => async (...args) => {
  try { await f(...args); } catch (e) { console.error(e); toast(e.message || String(e)); }
};

// ---- data changes ----

const data = () => core.bundle(meta.currency, entries, meta.deleted, meta.categories, meta.investments, meta.accounts, meta.currencies, meta.recurring);

/** The names shown for categories, worked out again only when something changed. */
let shown = {};
function names() {
  const app = i18n.code();
  if (shown.entries !== entries || shown.categories !== meta.categories || shown.language !== meta.language || shown.app !== app)
    shown = { entries, categories: meta.categories, language: meta.language, app, ...core.labels(entries, meta.categories, meta.language, app) };
  return shown;
}

// Changes run one after another, so a sync can never overwrite an entry saved at the same moment. The lock does the same
// between tabs, and each change starts from what another tab may have saved. Never use serial inside serial: it would wait forever.
let queue = Promise.resolve();
const locked = (name, f) => (navigator.locks ? navigator.locks.request(name, f) : f());
const refresh = async () => {
  if (!await store.outdated()) return;
  const saved = await store.load();
  [entries, meta] = [saved.entries, { ...meta, ...saved.meta }];
};
const serial = f => { const run = queue.then(() => locked("money-data", async () => { await refresh(); return f(); })); queue = run.catch(() => {}); return run; };

/** Saves an entry, and together with it what `also` changes in the settings. */
const put = (entry, also = () => ({})) => serial(async () => {
  const { [entry.id]: deletedAt = "", ...deleted } = meta.deleted, before = entry.modified ?? "";
  entry = { ...entry, modified: core.stamp(deletedAt > before ? deletedAt : before) };
  const next = { ...meta, changes: meta.changes + 1, deleted, ...also(meta) };
  await store.save({ put: entry, meta: next });
  meta = next;
  entries = [...entries.filter(e => e.id !== entry.id), entry];
  changed();
});
const remove = entry => serial(async () => {
  const current = entries.find(e => e.id === entry.id);
  if (!current) return; // another tab was faster
  const next = { ...meta, changes: meta.changes + 1, deleted: { ...meta.deleted, [entry.id]: core.stamp(current.modified) } };
  await store.save({ remove: entry.id, meta: next });
  meta = next;
  entries = entries.filter(e => e.id !== entry.id);
  changed();
});
async function setAll(d, change, keepForm = false) {
  const next = { ...meta, currency: d.currency, deleted: d.deleted, categories: d.categories ?? {}, investments: d.investments ?? {}, accounts: d.accounts ?? {}, currencies: d.currencies ?? {}, recurring: d.recurring ?? {}, ...change };
  await store.replaceAll(d.entries, next);
  [entries, meta, form] = [d.entries, next, keepForm ? form : null];
}
async function setMeta(change) {
  const next = { ...meta, ...change };
  await store.save({ meta: next });
  meta = next;
}
/** A recurring payment that is new or changed; without one, it is deleted. */
const withRule = (key, rule) => m => ({ recurring: { ...m.recurring, [key]: { ...(rule ?? { deleted: true }), modified: core.stamp(m.recurring[key]?.modified) } } });
const putRule = (key, rule) => serial(async () => {
  await setMeta({ ...withRule(key, rule)(meta), changes: meta.changes + 1 });
  changed();
});

const duePayments = () => recur.due(meta.recurring, entries, meta.deleted, today(), meta.currency);
const toConfirm = () => recur.priced(duePayments(), entries, today(), meta).filter(p => p.rule.ask);
/** Adds the recurring payments that are due and need no question. Returns how many. */
const addDue = () => serial(async () => {
  const n = nextNumber(), fresh = duePayments().filter(p => !p.rule.ask).map((p, i) => recur.entryOf(p, n + i));
  if (!fresh.length) return 0;
  const next = { ...meta, changes: meta.changes + fresh.length };
  await store.save({ put: fresh, meta: next });
  meta = next;
  entries = [...entries, ...fresh];
  changed();
  return fresh.length;
});
/** A skipped payment is kept like a deleted entry, so no device adds it or asks again. */
const skipDue = id => serial(async () => {
  if (entries.some(e => e.id === id)) return; // confirmed elsewhere in the meantime
  await setMeta({ deleted: { ...meta.deleted, [id]: core.stamp(meta.deleted[id]) }, changes: meta.changes + 1 });
  changed();
});

const nextNumber = () => entries.reduce((max, e) => Math.max(max, e.n), 0) + 1;

// ---- entry form ----

const TYPES = ["expense", "income", "transfer"];
const typeOf = e => (e.from && e.to ? "transfer" : e.from ? "expense" : "income");
const ofType = type => entries.filter(e => !e.opening && typeOf(e) === type);
const accounts = () => [...core.balances(entries, meta).keys()].sort((a, b) => a.localeCompare(b));

// ---- several currencies ----
// An empty code stands for the main currency. Amounts are whole units, such as cents or satoshis.

const codeOf = account => core.currencyOf(account, meta);
const national = code => core.CURRENCIES.includes(code || meta.currency);
const scale = code => 10 ** core.decimalsOf(code, meta);
const valueOf = (code, date) => (code ? core.rateOf(code, meta, date)?.rate : 1);
const decimalPoint = () => (1.5).toLocaleString()[1];

function moneyIn(units, code) {
  if (!code) return money(units);
  if (national(code)) return money(units, code);
  return `${(units / scale(code)).toLocaleString(undefined, { maximumFractionDigits: core.decimalsOf(code, meta) })} ${code}`;
}

/** An amount as it is put into an input. */
function amountText(units, code) {
  const decimals = core.decimalsOf(code, meta), text = (units / 10 ** decimals).toFixed(decimals);
  return decimals > 2 ? text.replace(/\.?0+$/, "") : text;
}

const rateShown = rate => core.rateText(Number(rate.toPrecision(8))).replace(".", decimalPoint());

// A rate says how many b one a is worth. People know "1 BTC = 88000 EUR", not the reverse, so it is shown from the more valuable side.
// state: flip = shown the other way round, rate = the typed text, last = "rate" once the user typed one.
const flipped = (state, a, b, known) => state.flip ?? (known ? known < 1 : a ? national(a) : !national(b));
function typedRate(state, a, b, known) {
  const flip = flipped(state, a, b, known), rate = core.parseRate(state.rate ?? "", known ? (flip ? 1 / known : known) : undefined, decimalPoint());
  return rate && (flip ? 1 / rate : rate);
}

/** The field for a rate. Its `suggest` shows a rate that was not typed. */
function rateField(state, a, b, known, changed) {
  const input = h("input", {
    id: "f-rate", inputMode: "decimal", autocomplete: "off", "aria-label": t("Exchange rate"), value: state.last === "rate" ? state.rate : "",
    oninput: e => { state.flip = flipped(state, a, b, known()); state.rate = e.target.value; state.last = state.rate.trim() ? "rate" : null; changed(); },
    onblur: () => { if (state.last !== "rate") changed(); }, // until then an emptied field stays empty
  });
  const base = h("button", {
    type: "button", id: "f-swap", title: t("Swap direction"),
    onclick: () => {
      const rate = state.last === "rate" && typedRate(state, a, b, known());
      state.flip = !flipped(state, a, b, known());
      if (rate) input.value = state.rate = rateShown(state.flip ? 1 / rate : rate);
      label();
      changed();
    },
  }), other = h("span");
  const label = () => {
    const sides = [a || meta.currency, b || meta.currency];
    if (flipped(state, a, b, known())) sides.reverse();
    base.textContent = `1 ${sides[0]} =`;
    other.textContent = sides[1];
  };
  label();
  const field = h("div", { class: "field" }, h("span", {}, t("Exchange rate")), h("div", { class: "rate" }, base, input, other));
  field.suggest = rate => { label(); if (state.last !== "rate" && document.activeElement !== input) input.value = rate ? rateShown(flipped(state, a, b, known()) ? 1 / rate : rate) : ""; };
  return field;
}

/** The currencies on both sides of an entry; the same one twice if only one account is involved. */
const pairOf = f => (f.type === "transfer" ? [f.from, f.to] : f.type === "income" ? [f.to, f.to] : [f.from, f.from]).map(codeOf);

/** Works out an entry form: what leaves, what arrives, the value in the main currency, and the rates to remember. */
function deal(f) {
  const [a, b] = pairOf(f), same = a === b, y = same ? "" : b, sent = core.parseUnits(f.amount, core.decimalsOf(a, meta));
  if (same && !a) return { a, b, same, foreign: false, sent, got: sent, cents: sent, rates: [] };
  const o = f.original, before = o && String(pairOf({ ...o, type: typeOf(o) })) === String([a, b])
    ? { sent: core.unitsOf(o, o.from ? "from" : "to", meta), got: core.unitsOf(o, o.to ? "to" : "from", meta), cents: o.cents } : null;
  const known = (before?.sent && (same ? before.cents / 100 : before.got / scale(b)) / (before.sent / scale(a))) || valueOf(a, f.date) / valueOf(y, f.date) || null;
  let rate = f.last === "rate" ? typedRate(f, a, y, known) : known, got = sent;
  if (!same && f.last === "got") {
    got = core.parseUnits(f.got, core.decimalsOf(b, meta));
    rate = got && sent ? got / scale(b) / (sent / scale(a)) : null;
  } else if (!same) got = sent && rate ? Math.round(sent / scale(a) * rate * scale(b)) : null;

  // between two other currencies, the value comes from the national one, which moves less
  const anchor = national(a) || !national(b) ? a : b, untouched = before && f.last !== "rate" && sent === before.sent && got === before.got;
  const cents = untouched ? before.cents : !sent || !got || !rate ? null : same ? core.toCents(sent, a, rate, meta) : !a ? sent : !b ? got
    : core.toCents(anchor === a ? sent : got, anchor, valueOf(anchor, f.date) ?? NaN, meta);
  const rates = [];
  if (f.last && !untouched && cents !== null) {
    const code = same || !b ? a : !a ? b : anchor === a ? b : a, units = code === a ? sent : got;
    const value = f.last === "rate" && (same || !a || !b) ? (code === a ? rate : 1 / rate) : cents / 100 / (units / scale(code));
    if (value > 0 && Number.isFinite(value)) rates.push([code, value]);
  }
  return { a, b, y, same, foreign: true, sent, got, cents, rate, known, rates };
}

const withRates = (rates, date) => m => ({ currencies: rates.reduce((all, [code, rate, name]) => core.noteRate(all, code, date, rate, name), m.currencies) });

/** Undoes the rates an entry brought, unless they were changed again since. */
const withoutRates = (rates, before, after) => m => ({ currencies: rates.reduce((all, [code]) => {
  if (before[code] === after[code] || all[code] !== after[code]) return all;
  const { [code]: gone, ...rest } = all;
  return before[code] ? { ...rest, [code]: { ...before[code], modified: core.stamp(gone.modified) } } : all; // an account may use a new currency by now
}, m.currencies) });

function mostCommon(list) {
  const counts = new Map();
  for (const x of list) if (x) counts.set(x, (counts.get(x) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(x => x[0]);
}
const recent = type => { // the last 90 days, or everything if that is empty
  const all = ofType(type), since = today(new Date(Date.now() - 90 * 864e5));
  const some = all.filter(e => e.date >= since);
  return some.length ? some : all;
};

function newForm(type = "expense") {
  const used = recent(type);
  const transfer = type === "transfer" ? used : [];
  return {
    type, amount: "", date: today(), note: "",
    category: mostCommon(transfer.map(e => e.category))[0] ?? (type === "transfer" ? core.choices([], meta.categories, type)[0] : "") ?? "", subcategory: mostCommon(transfer.map(e => e.subcategory))[0] ?? "",
    from: type === "income" ? "" : mostCommon(used.map(e => e.from))[0] ?? accounts()[0] ?? "",
    to: type === "expense" ? "" : mostCommon(used.map(e => e.to))[0] ?? accounts()[0] ?? "",
  };
}

function edit(entry) {
  const type = typeOf(entry), [a, b] = pairOf({ ...entry, type });
  form = { ...entry, type, amount: amountText(core.unitsOf(entry, entry.from ? "from" : "to", meta), a), original: entry,
    ...(a !== b && { got: amountText(core.unitsOf(entry, "to", meta), b), last: "got" }) };
  show("add");
}

/** A list of known values that can also take a new one. */
function choice(label, name, options, allowNew = true, text = x => x) {
  if (form.adding === name)
    return h("label", {}, h("span", {}, label), h("input", {
      value: form[name], placeholder: t("New name"), autocapitalize: "sentences", id: "f-" + name, oninput: e => { form[name] = e.target.value; },
    }));
  const all = form[name] && !options.includes(form[name]) ? [form[name], ...options] : options;
  return h("label", {}, h("span", {}, label), h("select", {
    id: "f-" + name,
    onchange: e => {
      if (e.target.value === "\n") { form.adding = name; form[name] = ""; } else { form[name] = e.target.value; form.adding = null; }
      if (name === "category") form.subcategory = "";
      render();
      if (form.adding === name) $("f-" + name).focus();
    },
  }, h("option", { value: "", selected: !form[name] }, "–"),
    all.map(x => [x, text(x)]).sort((a, b) => a[1].localeCompare(b[1])).map(([x, tx]) => h("option", { value: x, selected: x === form[name] }, tx)),
    allowNew && h("option", { value: "\n" }, t("＋ New…"))));
}

const REPEATS = { "": "Does not repeat", week: "Weekly", month: "Monthly", last: "Monthly, last working day", year: "Yearly" };
const SHIFTS = { next: "Next working day", previous: "Previous working day", keep: "Keep the date" };
const newRepeat = (kind = "month") => ({ kind, every: "1", ask: false, end: "" });
const isDate = x => /^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x));

/** Whether the form is for a transfer that pays all that is owed. Its amount is worked out each time, so only an entry needs one. */
const settles = f => f.type === "transfer" && !!f.repeat?.owed;
const noAmount = f => settles(f) && !f.original;

/** The schedule in the form, and whether what was typed is itself an entry. Payments of a new rule start after that entry. */
function schedule(f) {
  const now = today(), { kind, every, shift, end, ask } = f.repeat, last = kind === "last";
  const rule = { start: f.date, every: Number(every), unit: last ? "month" : kind, last, shift: last ? "previous" : shift ?? (f.type === "income" ? "previous" : "next"),
    since: f.date, end, ask: ask || settles(f), paused: !!f.rule?.old.paused, ...(settles(f) && { owed: true }) };
  if (f.rule) return { rule: recur.revise(f.rule.old, rule, now), entry: false };
  const entry = !!f.original || !last && !settles(f) && f.date <= now, after = last ? recur.firstOfNextMonth(f.date) : recur.addDays(f.date, 1);
  if (entry) rule.since = f.original && after < now ? now : after; // an old entry does not bring back all the months since
  return { rule, entry };
}

function scheduleProblem(f, foreign) {
  const { every, end } = f.repeat;
  return !/^[1-9]\d?$/.test(every.trim()) ? t("Enter an interval from 1 to 99") : !isDate(f.date) ? t("Choose a date")
    : end && (!isDate(end) || end < f.date) ? t("The last date is before the first one")
    : !f.original && !f.rule && f.date < recur.addDays(today(), -366) ? t("The first date can be at most a year ago")
    : foreign ? tf("Recurring payments need accounts in {0}", meta.currency) : null;
}

/** Such as "Every 3 months, until 31/12/2027". */
function describe(rule) {
  const [one, many] = { week: ["Every week", "Every {0} weeks"], month: ["Every month", "Every {0} months"], year: ["Every year", "Every {0} years"] }[rule.unit];
  return [rule.every === 1 ? t(one) : tf(many, rule.every), rule.last && t("on the last working day"), rule.owed && t("all that is owed"), rule.end && tf("until {0}", shortDay(rule.end))].filter(Boolean).join(", ");
}

/** The fields for the schedule. Its `update` shows the dates that follow from the form. */
function repeatFields(f, foreign) {
  const r = f.repeat, set = name => e => { r[name] = e.target.value; update(); }, hint = h("p", { class: "quiet", id: "f-next" });
  const options = (names, chosen) => Object.entries(names).map(([value, text]) => h("option", { value, selected: value === chosen }, t(text)));
  function update() {
    if (!r) return;
    if (scheduleProblem(f, foreign)) { hint.textContent = foreign ? scheduleProblem(f, foreign) : ""; return; }
    const { rule } = schedule(f), dates = recur.next(rule, today(), meta.currency, 2), past = f.rule ? 0 : recur.due({ x: rule }, [], {}, today(), meta.currency).length;
    hint.textContent = [`${describe(rule)}.`, `${dates.length ? tf("Next: {0}", dates.map(day).join("; ")) : t("No more payments")}.`, rule.owed && f.to && tf("The amount is what {0} owes on that day. You confirm it each time.", f.to), past > 0 && !rule.ask && tf("Entries for past dates, added now: {0}", past)].filter(Boolean).join(" ");
  }
  const { "": none, ...always } = REPEATS;
  const fields = [
    h("label", {}, h("span", {}, t("Repeats")), h("select", { id: "f-repeat", onchange: e => {
      const kind = e.target.value;
      f.repeat = kind ? { ...(r ?? newRepeat()), kind } : null;
      render();
    } }, options(f.rule ? always : REPEATS, r?.kind ?? ""))),
    r && h("label", {}, h("span", {}, t("Interval")), h("input", { id: "f-every", inputMode: "numeric", autocomplete: "off", maxLength: 2, value: r.every, oninput: set("every") })),
    r && r.kind !== "last" && h("label", {}, h("span", {}, t("On days off")), h("select", { id: "f-shift", onchange: set("shift") }, options(SHIFTS, r.shift ?? (f.type === "income" ? "previous" : "next")))),
    r && h("label", {}, h("span", {}, t("Until (optional)")), h("input", { type: "date", id: "f-end", value: r.end, oninput: set("end") })),
    r && f.type === "transfer" && h("label", { class: "check" }, h("span", {}, t("Pay all that is owed")), h("input", { type: "checkbox", id: "f-owed", checked: !!r.owed, onchange: e => { r.owed = e.target.checked; render(); } })),
    r && !settles(f) && h("label", { class: "check" }, h("span", {}, t("Ask me first")), h("input", { type: "checkbox", id: "f-ask", checked: r.ask, onchange: e => { r.ask = e.target.checked; update(); } })),
    r && hint];
  update();
  return Object.assign(fields, { update });
}

function addView() {
  if (!accounts().length) return welcome();
  form ??= newForm();
  const f = form, known = ofType(f.type), special = f.original || f.rule || f.due;
  const pair = String(pairOf(f));
  if (f.pair !== undefined && f.pair !== pair) Object.assign(f, { last: null, got: "", rate: "", flip: undefined });
  f.pair = pair;
  const start = deal(f), { a, b, y, same, foreign } = start;
  const saveText = () => { const { sent } = deal(f); return sent && !noAmount(f) ? tf("Save {0}", moneyIn(sent, a)) : t("Save"); };
  const saveButton = h("button", { class: "primary", type: "button", id: "save", onclick: guard(saveForm) }, saveText());
  const account = x => (codeOf(x) ? `${x} (${codeOf(x)})` : x);
  const got = foreign && !same && h("input", {
    id: "f-got", inputMode: "decimal", autocomplete: "off", value: f.last === "got" ? f.got : "",
    oninput: e => { f.got = e.target.value; f.last = f.got.trim() ? "got" : null; update(); }, onblur: () => { if (f.last !== "got") update(); },
  });
  const rate = foreign && rateField(f, a, y, () => deal(f).known, () => update()), hint = foreign && h("p", { class: "quiet", id: "f-worth" });
  const repeat = !f.due && !(f.original && recur.isFromRule(f.original.id)) && (f.repeat || !foreign) && repeatFields(f, foreign);
  const leave = () => { form = null; show(f.original ? "history" : "recurring"); };
  /** Shows what follows from the field that was changed, without touching that field. */
  function update() {
    saveButton.textContent = saveText();
    if (!foreign) return;
    const d = deal(f), code = a || b, day_ = core.rateOf(code, meta, f.date)?.date;
    if (got && f.last !== "got" && document.activeElement !== got) got.value = d.got ? amountText(d.got, b) : "";
    rate.suggest(d.rate);
    hint.textContent = [d.cents !== null && a && (same || b) && tf("Counts as {0}.", money(d.cents)), !f.last && !f.original && day_ && tf("Your rate of {0}. Change it if it was different.", shortDay(day_))].filter(Boolean).join(" ");
  }
  const quick = special || f.type === "transfer" ? [] : mostCommon(recent(f.type).map(e => e.category + "\n" + e.subcategory))
    .filter(q => !meta.categories[q]?.hidden && !meta.categories[q.split("\n")[0]]?.hidden).slice(0, 8);

  update();
  return [
    h("h1", {}, f.original ? t("Edit entry") : f.rule ? t("Edit recurring payment") : f.due ? t("Confirm payment") : t("New entry")),
    ...(special ? [] : reminders()),
    h("div", { class: "segments" }, TYPES.map(tp => h("button", {
      "aria-pressed": f.type === tp, onclick: () => {
        const { amount, date, note, original, repeat, rule, due } = f;
        form = { ...newForm(tp), amount, date, note, original, repeat, rule, due };
        render();
      },
    }, t(tp[0].toUpperCase() + tp.slice(1))))),
    !noAmount(f) && h("input", {
      class: "amount", id: "amount", inputMode: "decimal", placeholder: a ? `0,00 ${a}` : "0,00", autocomplete: "off", "aria-label": t("Amount"), value: f.amount,
      oninput: e => { f.amount = e.target.value; update(); },
    }),
    quick.length > 0 && h("div", { class: "chips" }, quick.map(q => {
      const [category, subcategory] = q.split("\n");
      return h("button", {
        "aria-pressed": f.category === category && f.subcategory === subcategory,
        onclick: () => {
          const side = f.type === "income" ? "to" : "from";
          const usual = mostCommon(recent(f.type).filter(e => e.category === category && e.subcategory === subcategory).map(e => e[side]))[0];
          Object.assign(f, { category, subcategory, adding: null, [side]: usual ?? f[side] });
          render();
        },
      }, subcategory ? names().subcategory(category, subcategory) : names().category(category));
    })),
    h("div", { class: "card" },
      choice(t("Category"), "category", core.choices(known, meta.categories, f.type), true, names().category),
      choice(t("Subcategory"), "subcategory", core.choices(known, meta.categories, f.type, f.category), true, x => names().subcategory(f.category, x)),
      f.type !== "income" && choice(f.type === "transfer" ? t("From") : t("Account"), "from", accounts(), false, account),
      f.type !== "expense" && choice(f.type === "transfer" ? t("To") : t("Account"), "to", accounts(), false, account),
      got && h("label", {}, h("span", {}, tf("Received, {0}", b || meta.currency)), got), rate, hint,
      h("label", {}, h("span", {}, f.rule ? t("First date") : t("Date")), h("input", { type: "date", id: "f-date", value: f.date, oninput: e => { f.date = e.target.value; update(); repeat?.update?.(); } })),
      h("label", {}, h("span", {}, t("Note")), h("input", { value: f.note, id: "f-note", autocomplete: "off", oninput: e => { f.note = e.target.value; } })), repeat),
    saveButton,
    f.due && h("button", { class: "wide", id: "skip", onclick: guard(async () => {
      if (!confirm(t("Skip this payment? It will not be added on any device."))) return;
      await skipDue(f.due.id);
      leave();
      toast(t("Skipped"));
    }) }, t("Skip")),
    special && h("button", { class: "wide", onclick: leave }, t("Cancel")),
    f.rule && h("button", { class: "wide", onclick: guard(async () => {
      const { key, old } = f.rule;
      await addDue();
      await putRule(key, recur.revise(old, { ...old, paused: !old.paused }, today()));
      leave();
    }) }, f.rule.old.paused ? t("Resume") : t("Pause")),
    f.rule && h("button", { class: "wide link bad", onclick: guard(async () => {
      if (!confirm(t("Delete this recurring payment? Entries it already added stay."))) return;
      await putRule(f.rule.key, null);
      leave();
      toast(t("Deleted"));
    }) }, t("Delete recurring payment")),
    f.original && h("button", {
      class: "wide link bad", onclick: guard(async () => {
        const old = f.original;
        await remove(old);
        form = null;
        show("history");
        toast(t("Deleted"), t("Undo"), guard(async () => { await put(old); render(); }));
      }),
    }, t("Delete entry")),
  ];
}

async function saveForm() {
  const f = form, d = noAmount(f) ? { sent: 0, got: 0, cents: 0, rates: [], foreign: pairOf(f).some(Boolean) } : deal(f), clean = x => x.trim(), whole = Number.isSafeInteger;
  const problem = !d.sent && !noAmount(f) ? t("Enter an amount, such as 12,50") : !clean(f.category) ? t("Choose a category")
    : f.type !== "income" && !f.from || f.type !== "expense" && !f.to ? t("Choose an account")
    : f.type === "transfer" && f.from === f.to ? t("Choose two different accounts") : !/^\d{4}-\d\d-\d\d$/.test(f.date) ? t("Choose a date")
    : !d.got && (f.last === "got" || d.rate) ? t("Enter the amount received") : d.cents === null || Number.isNaN(d.cents) ? t("Enter the exchange rate")
    : !whole(d.cents) || !whole(d.got) ? t("Enter an amount, such as 12,50") : f.repeat ? scheduleProblem(f, d.foreign) : null;
  if (problem) { toast(problem); return; }
  const now = new Date(), old = f.original, category = names().categoryKey(clean(f.category)); // a typed name may already exist
  const entry = {
    id: old?.id ?? f.due?.id ?? crypto.randomUUID(), n: old?.n ?? nextNumber(), date: f.date,
    time: old ? old.time : f.date === today(now) ? `${pad(now.getHours())}:${pad(now.getMinutes())}` : "",
    cents: d.cents, category, subcategory: names().subcategoryKey(category, clean(f.subcategory)),
    from: f.type === "income" ? "" : f.from, to: f.type === "expense" ? "" : f.to, note: clean(f.note), modified: old?.modified ?? "",
    ...(d.a && f.type !== "income" && { fromUnits: d.sent }), ...(d.b && f.type !== "expense" && { toUnits: d.got }),
  };
  if (f.repeat) return saveRepeat(f, entry);
  const before = meta.currencies;
  $("save").disabled = true; // a double tap must not save twice
  try { await put(entry, withRates(d.rates, f.date)); } catch (e) { $("save").disabled = false; throw e; }
  const after = meta.currencies;
  form = null;
  if (old) show("history"); else if (f.due && toConfirm().length) show("recurring"); else render();
  // taking back a confirmed payment would count as skipping it, so it can only be changed or deleted
  toast(tf("Saved {0}", moneyIn(d.sent, d.a)), !f.due && t("Undo"), guard(async () => {
    await (old ? put({ ...old, modified: entries.find(e => e.id === old.id).modified }) : remove(entry));
    if (after !== before) await serial(() => setMeta(withoutRates(d.rates, before, after)(meta)));
    render();
  }));
}

/** Saves a recurring payment, and the entry it was typed with if that is already one. */
async function saveRepeat(f, entry) {
  const key = f.rule?.key ?? crypto.randomUUID(), old = f.original, { cents, category, subcategory, from, to, note } = entry;
  $("save").disabled = true;
  try {
    if (f.rule) await addDue(); // what was due until now still has the old amount
    const plan = schedule(f), rule = { ...plan.rule, cents: plan.rule.owed ? 0 : cents, category, subcategory, from, to, note };
    if (f.rule && recur.needsAnswers(f.rule.old, rule) && toConfirm().some(p => p.key === key)) { toast(t("Confirm or skip what is due first")); $("save").disabled = false; return; }
    if (plan.entry) await put(entry, withRule(key, rule)); else await putRule(key, rule);
    const added = await addDue(), [next] = recur.next(rule, today(), meta.currency);
    form = null;
    show(f.rule ? "recurring" : old ? "history" : "add");
    toast([t("Saved."), added > 0 && tf("Recurring entries added: {0}", added), next && !rule.paused && tf("Next: {0}", day(next))].filter(Boolean).join(" "), t("Undo"), guard(async () => {
      await putRule(key, f.rule?.old ?? null);
      if (!f.rule) for (const e of entries.filter(e => e.id.startsWith(recur.idOf(key, "")))) await remove(e);
      if (old) await put({ ...old, modified: entries.find(e => e.id === old.id).modified }); else if (plan.entry) await remove(entry);
      render();
    }));
  } catch (e) { if ($("save")) $("save").disabled = false; throw e; }
}

// ---- recurring payments ----

/** What needs attention. Shown under Add and on the page the app starts with. */
const reminders = () => [confirmReminder(), belowReminder(), backupReminder()];
const startReminders = name => (startPage() === name ? reminders() : []);

function confirmReminder() {
  const n = toConfirm().length;
  return n > 0 && h("div", { class: "card warn" }, h("button", { class: "row", onclick: () => show("recurring") }, h("span", {}, tf("Recurring payments to confirm: {0}", n)), "›"));
}

const outlook = () => recur.outlook(meta.recurring, entries, meta.deleted, meta, today(), meta.currency);

function belowReminder() {
  const low = outlook().accounts.filter(a => a.below);
  return low.length > 0 && h("div", { class: "card warn" }, low.map(a => h("button", { class: "row", onclick: () => show("recurring") }, h("span", {}, tf("{0} may fall below zero on {1}", a.account, day(a.below))), "›")));
}

function editRule(key) {
  const old = meta.recurring[key], { cents, category, subcategory, from, to, note, start, every, unit, last, shift, end, ask, owed } = old;
  form = { type: typeOf(old), amount: owed ? "" : amountText(cents, ""), date: start, category, subcategory, from, to, note, rule: { key, old }, repeat: { kind: last ? "last" : unit, every: String(every), shift: last ? undefined : shift, end, ask: ask && !owed, owed } };
  show("add");
}

function confirmDue({ id, rule, date }) {
  const { cents, category, subcategory, from, to, note } = rule;
  form = { type: typeOf(rule), amount: amountText(cents, ""), date, category, subcategory, from, to, note, due: { id } };
  show("add");
}

function recurringView() {
  const now = today(), rules = Object.entries(meta.recurring).filter(([, r]) => !r.deleted), open = toConfirm(), { moves, accounts: low } = outlook();
  const name = r => names().subcategory(r.category, r.subcategory) || names().category(r.category);
  const amount = r => h("span", { class: "num right" + (r.from ? "" : " good") }, (r.owed ? "≈ " : r.from && r.to ? "" : r.from ? "−" : "+") + money(r.cents));
  const balance = (account, units, about) => `${about ? "≈ " : ""}${moneyIn(units, codeOf(account))}`;
  const after = m => [m.item.from && `${m.item.from}: ${balance(m.item.from, m.fromAfter)}`, m.item.to && `${m.item.to}: ${balance(m.item.to, m.toAfter)}`].filter(Boolean).join(" → ").replaceAll("-", "-\u2060"); // keeps a minus sign on the line of its amount
  const about = r => [r.from && r.to ? `${r.from} → ${r.to}` : r.from || r.to, r.note];
  const row = (r, small, onclick) => h(onclick ? "button" : "div", { class: "row", ...(onclick && { onclick }) }, h("span", {}, name(r), h("small", {}, small.filter(Boolean).join(" · "))), amount(r));
  const state = r => { const [next] = recur.next(r, now, meta.currency); return r.paused ? t("Paused") : next ? tf("Next: {0}", day(next)) : t("No more payments"); };
  return [h("h1", {}, t("Recurring payments")),
    open.length > 0 && h("div", { class: "card warn" }, h("h2", {}, t("To confirm")), open.map(p => row(p.rule, [day(p.date), ...about(p.rule)], () => confirmDue(p)))),
    h("div", { class: "card" }, rules.length ? rules.sort(([, a], [, b]) => name(a).localeCompare(name(b))).map(([key, r]) => row(r.owed ? { ...r, cents: recur.owed(r.to, now, entries, now, meta) } : r, [describe(r), state(r), ...about(r)], () => editRule(key)))
      : h("p", { class: "quiet" }, t("There are none yet. Rent, salary, subscriptions and savings can be entered once and then added by the app."))),
    h("button", { class: "wide", onclick: () => { form = { ...newForm(), repeat: newRepeat() }; show("add"); } }, t("New recurring payment")),
    low.length > 0 && h("div", { class: "card spaced" }, h("h2", {}, t("Lowest balance in the next 31 days")), low.map(a => h("div", { class: "row" },
      h("span", {}, a.account, h("small", {}, a.id ? tf("{0}, after {1}", day(a.date), name(moves.find(m => m.id === a.id).item)) : t("Not below today's balance"))),
      h("span", { class: "num right" + (a.lowest < 0 ? " bad" : "") }, balance(a.account, a.lowest, a.about))))),
    moves.length > 0 && h("div", { class: "card spaced" }, h("h2", {}, t("Next 31 days")), moves.map(m => row(m.item, [m.open ? t("To confirm") : day(m.date), after(m), m.item.note])),
      h("p", { class: "quiet" }, t("With the balance after each payment. Everyday spending is not included. On the same day, money goes out before it comes in."))),
    h("button", { class: "wide", onclick: () => show("accounts") }, t("Back"))];
}

function backupReminder() {
  const days = meta.lastBackup ? (Date.now() - Date.parse(meta.lastBackup)) / 864e5 : Infinity;
  if (!meta.changes || (days < 3 && meta.changes < 10)) return null;
  return h("div", { class: "card warn" }, h("button", { class: "row", onclick: () => show("backup") },
    h("span", {}, meta.changes === 1 ? t("1 change is not backed up") : tf("{0} changes are not backed up", meta.changes)), t("Back up ›")));
}

// ---- history ----

function historyView() {
  const list = h("div");
  const label = names(), category = e => label.category(e.category), subcategory = e => label.subcategory(e.category, e.subcategory);
  const sides = e => [e.from && [core.unitsOf(e, "from", meta), codeOf(e.from)], e.to && [core.unitsOf(e, "to", meta), codeOf(e.to)]].filter(Boolean);
  const amounts = e => [[e.cents, ""], ...sides(e).filter(s => s[1])].flatMap(([units, code]) => { const s = amountText(units, code); return [s, s.replace(".", ","), code]; });
  /** The amount in the account's currency, with the value in the main one below it. */
  const value = (e, sign) => {
    const [first, second] = sides(e), foreign = first[1] || second?.[1];
    if (!foreign) return [sign + money(e.cents)];
    const changed = second && second[1] !== first[1];
    return [sign + moneyIn(...first), h("small", {}, changed ? `→ ${moneyIn(...second)}` : money(e.cents))];
  };
  const fill = () => {
    const words = search.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const found = entries.filter(e => !e.opening && words.every(w =>
      [category(e), subcategory(e), e.category, e.subcategory, e.from, e.to, e.note, e.date, ...amounts(e)].some(x => x.toLocaleLowerCase().includes(w))))
      .sort(core.newestFirst);
    const cards = new Map();
    for (const e of found.slice(0, limit)) {
      if (!cards.has(e.date)) cards.set(e.date, h("div", { class: "card" }, h("h2", {}, day(e.date))));
      const out = e.from && !e.to, transfer = e.from && e.to;
      cards.get(e.date).append(h("button", { class: "row", onclick: () => edit(e) },
        h("span", {}, subcategory(e) || category(e), h("small", {}, [category(e), transfer ? `${e.from} → ${e.to}` : e.from || e.to, e.note].filter(Boolean).join(" · "))),
        h("span", { class: "num right" + (out || transfer ? "" : " good") }, ...value(e, out ? "−" : transfer ? "" : "+"))));
    }
    list.replaceChildren(h("p", { class: "quiet" }, tf("{0} entries", found.length.toLocaleString())), ...cards.values(),
      found.length > limit ? h("button", { class: "wide", onclick: () => { limit += 200; fill(); } }, t("Show more")) : "");
  };
  fill();
  return [h("h1", {}, t("History")), ...startReminders("history"), h("input", {
    class: "search", type: "search", placeholder: t("Search category, account, note, amount"), value: search, "aria-label": t("Search"),
    oninput: e => { search = e.target.value; limit = 100; fill(); },
  }), list];
}

// ---- reports ----

let period = null, openCategory = null; // "2026-12" or "2026"; the category shown in detail
let topic = "expense"; // what the chart and the categories show: "expense", "income" or "saved"
const TOPICS = { expense: "Expenses", income: "Income", saved: "Saved" };
const periodName = p => p.length === 4 ? p : new Date(p + "-15T12:00").toLocaleDateString(undefined, { month: "long", year: "numeric" });
const whole = cents => (cents / 100).toLocaleString(undefined, { style: "currency", currency: meta.currency, maximumFractionDigits: 0 });

function reportsView() {
  const now = today(), yearly = period?.length === 4;
  period ??= now.slice(0, 7);
  const dates = entries.filter(e => !e.opening).map(e => e.date), current = now.slice(0, period.length);
  const first = dates.reduce((a, b) => (b < a ? b : a), now).slice(0, period.length), last = dates.reduce((a, b) => (b > a ? b : a), now).slice(0, period.length);
  const go = p => { period = p; openCategory = null; render(); };
  const counted = [...entries, ...brokerIncome()], t_ = core.totals(counted, period, meta.categories), saved = t_.income - t_.expense, put = investedIn(period);
  const row = (name, cents, cls = "", note) => h("div", { class: "row" }, h("span", {}, name, note && h("small", {}, note)), h("span", { class: "num " + cls }, money(cents)));

  // twelve columns ending with the chosen month, or the months of the chosen year; a tap opens that month
  const end = yearly ? period + "-12" : period;
  const months = Array.from({ length: 12 }, (_, i) => core.shift(end, i - 11)).map(m => {
    const x = core.totals(counted, m, meta.categories);
    return { m, cents: topic === "saved" ? x.income - x.expense : x[topic] };
  });
  // money lost in a month hangs below the line
  const top = Math.max(0, ...months.map(x => x.cents)), bottom = topic === "saved" ? Math.min(0, ...months.map(x => x.cents)) : 0, range = Math.max(1, top - bottom);
  const part = (share, inner, below) => h("span", { class: "column" + (below ? " below" : ""), style: `height: ${share * 120}px` }, inner);
  const chart = h("div", { class: "columns" }, months.map(({ m, cents }) => h("button", {
    "aria-label": `${periodName(m)}: ${money(cents)}`, title: `${periodName(m)}: ${money(cents)}`, "aria-current": m === period ? "true" : "false", disabled: m > last.slice(0, 4) + "-12" || m > now.slice(0, 7) && !cents,
    onclick: () => go(m),
  }, part(bottom ? top / range : 1, h("i", { class: topic === "saved" ? "gain" : "", style: `height: ${top ? Math.max(0, cents) / top * 100 : 0}%` })),
    bottom < 0 && part(-bottom / range, h("i", { class: "loss", style: `height: ${Math.max(0, -cents) / -bottom * 100}%` }), true),
    h("small", {}, new Date(m + "-15T12:00").toLocaleDateString(undefined, { month: "narrow" })))));
  const known = months.filter(x => x.m >= first.slice(0, 4) && x.m < now.slice(0, 7) && x.cents), average = known.reduce((s, x) => s + x.cents, 0) / (known.length || 1);

  const income = topic === "income", groups = topic === "saved" ? [] : core.spending(counted, period, undefined, meta.categories, income), most = Math.max(1, groups[0]?.cents ?? 0);
  const label = (g, inner) => (inner ? names().subcategory(openCategory, g.name) : names().category(g.name));
  const bar = (g, inner) => h("button", {
    class: "bar" + (inner ? " inner" : ""), "aria-expanded": !inner && g.name === openCategory ? "true" : "false",
    onclick: () => {
      const here = e => e.date.startsWith(period) && e.category === openCategory && e.subcategory === g.name;
      if (inner && counted.some(here) && !entries.some(e => !e.opening && here(e))) return show("investments"); // only the broker data has it
      if (inner) { search = [period, names().category(openCategory), label(g, true)].join(" ").trim(); limit = 100; return show("history"); }
      openCategory = openCategory === g.name ? null : g.name;
      render();
    },
  }, h("span", {}, label(g, inner) || "–"), h("span", { class: "num" }, whole(g.cents)), h("span", { class: "track" }, h("i", { style: `width: ${Math.max(0, g.cents) / most * 100}%` })));

  return [h("h1", {}, t("Reports")), ...startReminders("reports"),
    h("div", { class: "segments" }, [[t("Month"), false], [t("Year"), true]].map(([lbl, y]) => h("button", {
      "aria-pressed": yearly === y, onclick: () => yearly !== y && go(y ? period.slice(0, 4) : period === now.slice(0, 4) ? now.slice(0, 7) : period + "-12"),
    }, lbl))),
    h("div", { class: "stepper" }, h("button", { "aria-label": t("Earlier"), disabled: period <= first, onclick: () => go(core.shift(period, -1)) }, "‹"),
      h("b", {}, periodName(period)), h("button", { "aria-label": t("Later"), disabled: period >= (last > current ? last : current), onclick: () => go(core.shift(period, 1)) }, "›")),
    h("div", { class: "card" }, row(t("Income"), t_.income), row(t("Expenses, refunds deducted"), t_.expense),
      row(t("Saved"), saved, saved < 0 ? "bad" : "good", t_.income > 0 && saved > 0 ? tf("{0} % of income", Math.round(saved / t_.income * 100)) : saved < 0 && period === now.slice(0, 7) && t("The month is not over yet")), put !== 0 && row(t("Invested"), put, "", portfolio() && t("Purchases less sales"))),
    h("div", { class: "segments", id: "topics" }, Object.entries(TOPICS).map(([k, lbl]) => h("button", { "aria-pressed": topic === k, onclick: () => { topic = k; openCategory = null; render(); } }, t(lbl)))),
    h("div", { class: "card" }, h("h2", {}, yearly ? tf("{0} by month in {1}", t(TOPICS[topic]), period) : tf("{0}, last 12 months", t(TOPICS[topic]))), chart,
      known.length > 1 && h("p", { class: "quiet" }, tf("Average of complete months: {0}. Tap a month to open it.", whole(average)))),
    topic !== "saved" && h("div", { class: "card" }, h("h2", {}, tf("{0} by category", t(TOPICS[topic]))),
      groups.length ? groups.map(g => [bar(g), g.name === openCategory && core.spending(counted, period, g.name, meta.categories, income).map(s => bar(s, true))]).flat(2) : h("p", { class: "quiet" }, income ? t("No income in this period.") : t("No expenses in this period.")))];
}

// ---- accounts ----

function accountsView() {
  const values = core.worth(entries, meta), all = [...core.balances(entries, meta)].sort((a, b) => values.get(b[0]) - values.get(a[0]));
  const used = [...new Set(all.map(([n]) => codeOf(n)).filter(Boolean))].sort();
  const { moves, end, expected } = outlook(), ahead = moves.length > 0 || Object.values(meta.recurring).some(r => !r.deleted); // otherwise nothing is known to come
  const month = today().slice(0, 7), tot = core.totals([...entries, ...brokerIncome()], month, meta.categories);
  const row = (name, cents, strong) => h("div", { class: "row" }, h(strong ? "b" : "span", {}, name), h(strong ? "b" : "span", { class: "num" + (cents < 0 ? " bad" : "") }, money(cents)));
  if (!all.length) return welcome();
  if (correcting && all.some(([n]) => n === correcting)) return correctView(correcting, all.find(([n]) => n === correcting)[1]);
  const name = h("input", { placeholder: t("Name"), "aria-label": t("Account name"), id: "account-name" });
  if (rating && used.includes(rating)) return rateView(rating);
  const start = h("input", { placeholder: "0,00", inputMode: "decimal", id: "account-start" });
  const known = [...new Set([...core.CURRENCIES, ...Object.keys(core.COINS), ...Object.keys(meta.currencies)])].filter(c => c !== meta.currency);
  const own = h("input", { id: "account-code", placeholder: t("Such as XMR"), autocapitalize: "characters", autocomplete: "off", maxLength: 10, oninput: () => ask() });
  const ownName = h("input", { id: "account-code-name", autocomplete: "off" });
  const ownRows = [h("label", {}, h("span", {}, t("Short code")), own), h("label", {}, h("span", {}, t("Full name")), ownName)];
  const currency = h("select", { id: "account-currency", onchange: () => ask() },
    [["", meta.currency], ...known.map(c => [c, c])].map(([c, shown]) => h("option", { value: c }, currencyName(shown))), h("option", { value: "\n" }, t("Other currency…")));
  const newCode = () => { const c = currency.value === "\n" ? own.value.trim().toUpperCase() : currency.value; return c === meta.currency ? "" : c; };
  const rateRow = h("div");
  let state = {}, asked = "";
  function ask() {
    const code = newCode();
    for (const row of ownRows) row.hidden = currency.value !== "\n";
    if (code === asked) return;
    [asked, state] = [code, {}];
    const latest = () => valueOf(code) ?? null, field = code && rateField(state, code, "", latest, () => field.suggest(latest()));
    if (field) field.suggest(latest());
    rateRow.replaceChildren(field || "");
  }
  ask();
  return [
    h("h1", {}, t("Accounts")),
    ...(startPage() === "accounts" ? reminders() : [belowReminder()]),
    heroCard([...values.values()].reduce((s, x) => s + x, 0), ahead && { end, cents: [...core.worthOf(expected, meta).values()].reduce((s, x) => s + x, 0) }),
    h("div", { class: "card list" }, all.map(([n, c]) => h("button", { class: "row", onclick: () => { correcting = n; render(); $("view").scrollTop = 0; } }, round(kindOfAccount(n)),
      h("span", {}, n, ahead && (expected.get(n) ?? 0) !== c && h("small", {}, `${shortDay(end)}: ≈ ${moneyIn(expected.get(n) ?? 0, codeOf(n))}`)), h("span", { class: "num right" + (c < 0 ? " bad" : "") }, moneyIn(c, codeOf(n)), codeOf(n) && h("small", {}, money(values.get(n)))), h("span", { class: "quiet", "aria-hidden": "true" }, "›")))),
    comingCard(moves),
    used.length > 0 && h("div", { class: "card" }, h("h2", {}, t("Exchange rates")), used.map(code => {
      const r = core.rateOf(code, meta), flip = r && r.rate < 1;
      return h("button", { class: "row", onclick: () => { rating = code; render(); $("view").scrollTop = 0; } }, h("span", {}, currencyName(code), r && h("small", {}, shortDay(r.date))),
        h("span", { class: "num" }, r ? `1 ${flip ? meta.currency : code} = ${(flip ? 1 / r.rate : r.rate).toLocaleString(undefined, { maximumSignificantDigits: 8 })} ${flip ? code : meta.currency}` : "–"), h("span", { class: "quiet", "aria-hidden": "true" }, "›"));
    }), h("p", { class: "quiet" }, t("Only you enter rates. The newest one values your balances; past entries keep the rate they were made with."))),
    h("div", { class: "card" }, h("h2", {}, t("This month")), row(t("Income"), tot.income), row(t("Expenses, refunds deducted"), tot.expense), row(t("Invested"), investedIn(month))),
    h("div", { class: "card" }, h("h2", {}, t("Add an account")),
      h("label", {}, h("span", {}, t("Name")), name), h("label", {}, h("span", {}, t("Currency")), currency), ownRows, h("label", {}, h("span", {}, t("Balance now")), start), rateRow,
      h("button", {
        class: "wide", onclick: guard(async () => {
          const account = name.value.trim(), code = newCode();
          const units = start.value.trim() ? core.parseUnits(start.value, core.decimalsOf(code, meta)) : 0;
          if (!account || accounts().includes(account)) return toast(account ? t("That account already exists") : t("Enter a name"));
          if (currency.value === "\n" && !/^[A-Z0-9]{2,10}$/.test(own.value.trim().toUpperCase())) return toast(t("Enter a short code with 2 to 10 letters or digits"));
          if (units === null) return toast(t("Enter the balance as a number, such as 12,50"));
          const rate = !code ? 1 : state.last === "rate" ? typedRate(state, code, "", valueOf(code) ?? null) : valueOf(code);
          if (!rate) return toast(t("Enter the exchange rate"));
          const cents = code ? core.toCents(units, code, rate, meta) : units;
          if (!Number.isSafeInteger(cents)) return toast(t("Enter the balance as a number, such as 12,50"));
          const entry = { id: crypto.randomUUID(), n: nextNumber(), opening: true, date: "", time: "", cents, category: "", subcategory: "", from: "", to: account, note: "", ...(code && { toUnits: units }) };
          await put(entry, m => ({ ...withRates(code ? [[code, rate, ownName.value.trim() || undefined]] : [], today())(m),
            ...((code || m.accounts[account]) && { accounts: { ...m.accounts, [account]: { currency: code, modified: core.stamp(m.accounts[account]?.modified) } } }) }));
          form = null;
          render();
        }),
      }, t("Add account"))),
  ];
}

/** What all accounts together should have at the end of the month. */
/** A picture for an account, guessed from its name in the languages of the app, its currency and its use. */
const NAMED = [
  ["shares", /depot|broker|invest|aktien|portfolio|securit|wertpapier|titres|valores/i],
  ["savings", /sav(e|ing)|spar|tagesgeld|festgeld|ahorro|épargne|livret|risparmi|poupan|oszcz|spoř|opspar|sääst|econom|megtakar|αποταμ|birikim|заощад/i],
  ["card", /card|karte|carte|tarjeta|carta|cartão|kaart|karta|kort|kortti|kártya|κάρτα|kart|картка|visa|master|amex/i],
  ["cash", /cash|bargeld|geldb|wallet|efectivo|espèces|contant|dinheiro|gotówk|hotovost|kontant|käteinen|numerar|készpénz|μετρητ|nakit|готівк|portemon/i],
];
const kindOfAccount = name => codeOf(name) && core.decimalsOf(codeOf(name), meta) > 2 ? "coin"
  : Object.values(meta.recurring).some(r => !r.deleted && r.owed && r.to === name) ? "card" : NAMED.find(([, words]) => words.test(name))?.[0] ?? "bank";

/** The total at the end of each of the last twelve months, with today's exchange rates; from the first entry on. */
function pastTotals(now) {
  const month = today().slice(0, 7), first = entries.reduce((a, e) => (!e.opening && e.date < a ? e.date : a), today()).slice(0, 7), past = [];
  for (let m = core.shift(month, -12); m < month; m = core.shift(m, 1)) if (m >= first) past.push(m);
  return [...past.map(m => [...core.worth(entries.filter(e => e.opening || e.date.slice(0, 7) <= m), meta).values()].reduce((s, x) => s + x, 0)), now];
}

function trendLine(now, ahead) {
  const past = pastTotals(now), all = ahead ? [...past, ahead.cents] : past;
  if (past.length < 3) return null; // too little for a line
  const low = Math.min(...all), span = Math.max(...all) - low || 1, x = i => 5 + i * 304 / (all.length - 1), y = v => 52 - (v - low) / span * 44;
  const at = i => `${x(i).toFixed(1)} ${y(all[i]).toFixed(1)}`, line = "M" + past.map((_, i) => at(i)).join(" L"), last = past.length - 1;
  return drawn("svg", { viewBox: "0 0 314 60", "aria-hidden": "true" }, drawn("path", { class: "under", d: `${line} L${x(last)} 60 L${x(0)} 60 Z` }), drawn("path", { class: "trend", d: line }),
    ...(ahead ? [drawn("path", { class: "trend ahead", d: `M${at(last)} L${at(last + 1)}` })] : []), drawn("circle", { class: "dot", cx: x(all.length - 1), cy: y(all.at(-1)), r: 4 }));
}

/** The figures that matter most: the total, what is expected at the end of the month, and the wealth with investments. */
function heroCard(total, ahead) {
  const p = portfolio(), text = money(total);
  return h("div", { class: "hero" },
    h("div", { class: "total" + (text.length > 14 ? " long" : "") }, h("small", {}, t("Total")), h("b", { class: "num" }, text)),
    trendLine(total, ahead),
    (p || ahead) && h("div", { class: "pair" },
      p && h("button", { id: "wealth", onclick: () => show("investments") }, h("small", {}, t("Total wealth"), " ›"), h("b", { class: "num" }, amountOf(invest.wealth(p, entries, core.worth(entries, meta)).total))),
      ahead && h("div", { id: "expected" }, h("small", {}, t("Expected at month end")), h("b", { class: "num" }, "≈ " + money(ahead.cents)))),
    ahead && h("small", { class: "note" }, `${shortDay(ahead.end)} · ${t("Known payments only, without everyday spending")}`));
}

/** The next payments, and the way to all recurring ones. */
function comingCard(moves) {
  const { category, subcategory } = names();
  return h("div", { class: "card" }, moves.length > 0 && h("h2", {}, t("Next 31 days")), moves.slice(0, 3).map(({ item, open, date, about }) => h("div", { class: "row" }, round(!item.from ? "in" : item.to ? "move" : "out"),
    h("span", {}, subcategory(item.category, item.subcategory) || category(item.category), h("small", {}, open ? t("To confirm") : day(date))),
    h("span", { class: "num right" + (item.from ? "" : " good") }, (about ? "≈ " : "") + (item.from && item.to ? "" : item.from ? "−" : "+") + money(item.cents)))),
    h("button", { class: "row", onclick: () => show("recurring") }, round("repeat"), h("span", {}, t("Recurring payments")),
      toConfirm().length > 0 && h("span", { class: "badge" }, String(toConfirm().length)), h("span", { class: "quiet", "aria-hidden": "true" }, "›")));
}

/** The rate of a currency as it is today. */
function rateView(code) {
  const close = () => { rating = null; render(); }, state = {}, latest = () => valueOf(code) ?? null;
  const field = rateField(state, code, "", latest, () => field.suggest(latest())), last = core.rateOf(code, meta);
  field.suggest(latest());
  return [h("h1", {}, currencyName(code)),
    h("div", { class: "card" }, field, last && h("p", { class: "quiet" }, tf("Your rate of {0}. Change it if it was different.", shortDay(last.date)))),
    h("button", {
      class: "primary", id: "save-rate", onclick: guard(async () => {
        const rate = state.last === "rate" ? typedRate(state, code, "", latest()) : null;
        if (!rate) return state.last ? toast(t("Enter the exchange rate")) : close();
        // a rate of a later day would hide the new one
        const date = last && last.date > today() ? last.date : today();
        await serial(async () => { await setMeta({ ...withRates([[code, rate]], date)(meta), changes: meta.changes + 1 }); changed(); });
        close();
      }),
    }, t("Save")),
    h("button", { class: "wide", onclick: close }, t("Cancel"))];
}

function correctView(account, balance) {
  const code = codeOf(account), decimals = core.decimalsOf(code, meta);
  const close = () => { correcting = null; render(); };
  const amount = h("input", { class: "amount", id: "real-balance", inputMode: "decimal", placeholder: "0,00", autocomplete: "off", "aria-label": t("Real balance"), oninput: () => preview() });
  // the number keypad of the iPhone has no minus sign
  const below = h("input", { type: "checkbox", id: "below-zero", checked: balance < 0, onchange: () => preview() });
  const result = h("p", { class: "quiet", id: "correction" });
  const target = () => {
    const text = amount.value.trim(), minus = /^[-−]/.test(text), cents = core.parseUnits(text.replace(/^[-−]/, ""), decimals);
    return cents === null ? null : cents && (minus || below.checked) ? -cents : cents;
  };
  function preview() {
    const val = target();
    result.textContent = val === null ? "" : val === balance ? t("The balance is already right.") : tf("Will be corrected by {0}{1}", val > balance ? "+" : "−", moneyIn(Math.abs(val - balance), code));
  }
  return [h("h1", {}, t("Correct balance")),
    h("div", { class: "card" }, h("div", { class: "row" }, h("span", {}, account), h("span", { class: "num" + (balance < 0 ? " bad" : "") }, moneyIn(balance, code))),
      h("p", { class: "quiet" }, t("First enter any missing transactions. Then type the real balance, for example from your bank. The difference goes into the account's opening balance, so it does not count as income or an expense. Earlier balances change by the same amount."))),
    amount,
    h("div", { class: "card" }, h("label", {}, h("span", {}, t("Below zero")), below)),
    result,
    h("button", {
      class: "primary", onclick: guard(async ev => {
        const val = target();
        if (val === null) return toast(t("Enter the balance as a number, such as 12,50"));
        const now = core.balances(entries, meta).get(account) ?? 0; // a sync may have changed it since this page was drawn
        if (now !== balance) { render(); return toast(t("The balance has just changed. Please check it again.")); }
        if (val === now) return close();
        ev.target.disabled = true;
        const old = entries.find(e => e.opening && (e.from === account || e.to === account));
        const entry = { id: crypto.randomUUID(), n: nextNumber(), ...core.openingFor(entries, account, val, meta) };
        try { await put(entry); } catch (e) { ev.target.disabled = false; throw e; }
        close();
        toast(tf("{0} is now {1}", account, moneyIn(val, code)), t("Undo"), guard(async () => {
          const current = entries.find(e => e.id === entry.id);
          if (old) await put({ ...old, modified: current?.modified ?? "" }); else if (current) await remove(current);
          render();
        }));
      }),
    }, t("Correct balance")),
    h("button", { class: "wide", onclick: close }, t("Cancel"))];
}

// ---- investments ----
// The desktop app puts the brokers' exports and the last prices into the file. Here they are shown, and trades can be added.

let trade = null; // the trade form
let held = {}; // worked out again only when the records changed
const portfolio = () => (held.from === meta.investments ? held : (held = { from: meta.investments, value: invest.portfolio(meta.investments) })).value;
/** Dividends and interest that only the broker data has. They count as income. */
const brokerIncome = () => invest.income(portfolio(), entries, e => core.kindOf(e, meta.categories), { dividends: t("Dividends"), interest: t("Interest"), investments: t("Investments") });
/** Cents invested in a period such as "2026-12", also at the brokers. */
const investedIn = prefix => invest.investedIn(invest.invested(portfolio(), entries, e => core.kindOf(e, meta.categories)), prefix);
const amountOf = value => money(Math.round(value * 100));
const sharesText = n => n.toLocaleString(undefined, { maximumFractionDigits: 6 });
const shortDay = date => new Date(date.slice(0, 10) + "T12:00").toLocaleDateString(undefined, { day: "2-digit", month: "2-digit", year: "numeric" });
const TRADES = { Buy: "Purchase", Sell: "Sale", Dividend: "Dividend" };

/** Saves a broker record, or deletes it if there is none. Returns what was there before. */
const putRecord = (id, record) => serial(async () => {
  const old = meta.investments[id], next = { ...meta, changes: meta.changes + 1, investments: { ...meta.investments, [id]: { ...(record ?? { deleted: true }), modified: core.stamp(old?.modified) } } };
  await store.save({ meta: next });
  meta = next;
  changed();
  return old?.deleted ? undefined : old;
});

const pair = (name, value, strong, cls = "") => h("div", { class: "row" }, h(strong ? "b" : "span", {}, name), h(strong ? "b" : "span", { class: `num ${cls}` }, value));

/** On the accounts page, once there is broker data. */
function investmentsView() {
  const p = portfolio(), back = h("button", { class: "wide", onclick: () => show("accounts") }, t("Back"));
  if (!p) return [h("h1", {}, t("Investments")), h("p", {}, t("There is no broker data in your file.")), back];
  const w = invest.wealth(p, entries, core.worth(entries, meta)), open = p.holdings.filter(x => x.open), priced = open.filter(x => x.price);
  const worth = open.reduce((s, x) => s + x.worth, 0), gain = priced.reduce((s, x) => s + x.worth - x.cost, 0), cost = priced.reduce((s, x) => s + x.cost, 0);
  const change = (g, c) => `${g < 0 ? "▼ −" : "▲ +"}${amountOf(Math.abs(g))}${c > 0 ? ` (${(Math.abs(g) / c * 100).toLocaleString(undefined, { maximumFractionDigits: 1 })} %)` : ""}`;
  const times = priced.map(x => x.price.time).sort();
  const lines = [...p.lines].reverse();
  return [
    h("h1", {}, t("Investments")),
    h("button", { class: "primary", onclick: () => { trade = newTrade(); show("trade"); } }, t("New trade")),
    h("div", { class: "card spaced" }, pair(t("Total wealth"), amountOf(w.total), true), pair(t("Securities"), amountOf(worth)),
      w.brokers.flatMap(b => [Math.abs(b.cash) >= 0.005 && pair(tf("{0}: cash", b.broker), amountOf(b.cash)), Math.abs(b.savings) >= 0.005 && pair(tf("{0}: savings", b.broker), amountOf(b.savings))]),
      pair(t("All other accounts"), amountOf(w.other))),
    h("div", { class: "card" }, h("h2", {}, t("Securities")),
      priced.length > 0 && pair(t("Gain"), change(gain, cost), false, gain < 0 ? "bad" : "good"),
      open.map(x => h("div", { class: "row" },
        h("span", {}, x.name, h("small", {}, `${sharesText(x.shares)} × ${x.price ? amountOf(x.price.value) : t("no price")} · ${x.broker}`)),
        h("span", { class: "num right" }, amountOf(x.worth), x.price ? h("small", { class: x.worth < x.cost ? "bad" : "good" }, change(x.worth - x.cost, x.cost)) : h("small", {}, t("what you paid")))))),
    h("p", { class: "quiet" }, `${times.length ? tf("Prices of {0}. ", shortDay(times.at(-1))) : t("No prices yet. ")}${t("Update prices on your PC brings new ones.")} ${tf("Exports reach to {0}.", Object.entries(p.last).sort().map(([b, d]) => `${shortDay(d)} (${b})`).join(", "))}`),
    p.skipped > 0 && h("p", { class: "quiet" }, tf("Lines not understood and missing here: {0}", p.skipped)),
    lines.length > 0 && h("div", { class: "card" }, h("h2", {}, t("My trades")), lines.map(({ trade: tr, state }) => h("button", {
      class: "row", onclick: () => { if (state === "counted") { trade = oldTrade(tr); show("trade"); } else removeTrade(tr); },
    }, h("span", {}, tr.name, h("small", {}, [shortDay(tr.date), tr.plan ? t("Savings plan") : t(TRADES[tr.type]), tr.broker,
      { "in-export": t("in the export now"), "not-in-export": t("not found in the export, not counted"), "no-export": t("not counted, no export") }[state]].filter(Boolean).join(" · "))),
      h("span", { class: "num" }, amountOf(tr.amount)), h("span", { class: "quiet", "aria-hidden": "true" }, state === "counted" ? "›" : t("Delete"))))),
    back,
  ];
}

const newTrade = () => {
  const brokers = Object.keys(portfolio().last).sort();
  return { type: "Buy", broker: brokers[0], isin: "", other: false, otherIsin: "", otherName: "", date: today(), shares: "", amount: "", tax: "", plan: false };
};
const oldTrade = t => {
  const known = portfolio().holdings.some(x => x.isin === t.isin), local = s => String(s).replace(".", (1.5).toLocaleString()[1]);
  return { ...newTrade(), old: t, type: t.type, broker: t.broker, isin: known ? t.isin : "", other: !known, otherIsin: t.isin, otherName: t.name, date: t.date,
    shares: local(t.record.shares), amount: t.amount.toFixed(2), tax: t.tax ? t.tax.toFixed(2) : "", plan: t.plan };
};

async function removeTrade(tr) {
  const saved = portfolio().lines.map(l => l.trade).filter(x => x.id !== tr.id);
  if (invest.portfolio(meta.investments, saved).oversold) return toast(t("First delete the sale of these shares."));
  const before = await putRecord(`own|${tr.id}`, null);
  trade = null;
  show("investments");
  toast(t("Deleted"), t("Undo"), guard(async () => { await putRecord(`own|${tr.id}`, before); render(); }));
}

/** Shares held there, not counting the sale that is being changed. */
const heldShares = f => (portfolio().holdings.find(x => x.broker === f.broker && x.isin === f.isin)?.shares ?? 0)
  + (f.old?.type === "Sell" && f.old.isin === f.isin && f.old.broker === f.broker ? f.old.shares : 0);

function tradeView() {
  const p = portfolio();
  if (!p || !trade) return investmentsView();
  const f = trade, plans = f.old ? [] : invest.plansDue(p);
  const known = new Map();
  for (const x of [...p.holdings].sort((a, b) => (b.open && b.broker === f.broker) - (a.open && a.broker === f.broker)))
    if ((f.type !== "Sell" || (x.broker === f.broker && (x.open || x.isin === f.old?.isin))) && !known.has(x.isin)) known.set(x.isin, x.name);
  if (f.isin && !known.has(f.isin)) f.isin = "";
  const hint = h("p", { class: "quiet", id: "t-hint" });
  const preview = () => {
    const shares = Number(invest.parseShares(f.shares) ?? 0), cents = core.parseAmount(f.amount), price = f.other ? null : p.prices[f.isin];
    hint.textContent = f.type === "Dividend" ? "" : [f.estimated && t("The shares are only an estimate. Please correct them."),
      shares && cents && tf("That is {0} per share.", amountOf((cents + taxOf(f)) / 100 / shares)), price && tf("Last known price: {0} on {1}.", amountOf(price.value), shortDay(price.time)),
      f.type === "Sell" && f.isin && tf("You hold {0} shares.", sharesText(heldShares(f)))].filter(Boolean).join(" ");
  };
  const text = (label, name, props = {}) => h("label", {}, h("span", {}, label), h("input", { id: "t-" + name, value: f[name], autocomplete: "off", ...props,
    oninput: e => { f[name] = e.target.value; if (name === "shares") f.estimated = false; preview(); } }));
  const view = [
    h("h1", {}, f.old ? t("Change trade") : t("New trade")),
    plans.length > 0 && h("div", { class: "chips" }, plans.map(d => h("button", { onclick: () => {
      trade = { ...newTrade(), broker: d.broker, isin: d.isin, date: d.due > today() ? today() : d.due, amount: d.amount.toFixed(2), plan: true, estimated: true,
        shares: d.price ? (d.amount / d.price).toFixed(6).replace(".", (1.5).toLocaleString()[1]) : "" };
      render();
    } }, tf("{0}, {1}, due about {2}", d.name, amountOf(d.amount), shortDay(d.due))))),
    h("div", { class: "segments" }, Object.entries(TRADES).map(([tp, label]) => h("button", { "aria-pressed": f.type === tp, onclick: () => { f.type = tp; if (tp === "Sell") f.other = false; render(); } }, t(label)))),
    h("div", { class: "card" },
      h("label", {}, h("span", {}, t("Broker")), h("select", { id: "t-broker", onchange: e => { f.broker = e.target.value; render(); } }, Object.keys(p.last).sort().map(b => h("option", { value: b, selected: b === f.broker }, b)))),
      h("label", {}, h("span", {}, t("Security")), h("select", { id: "t-isin", onchange: e => { f.other = e.target.value === "\n"; f.isin = f.other ? "" : e.target.value; render(); } },
        h("option", { value: "", selected: !f.isin && !f.other }, "–"), [...known].sort((a, b) => a[1].localeCompare(b[1])).map(([isin, name]) => h("option", { value: isin, selected: isin === f.isin }, name)),
        f.type !== "Sell" && h("option", { value: "\n", selected: f.other }, t("＋ Another security…")))),
      f.other && [text("ISIN", "otherIsin", { autocapitalize: "characters", placeholder: "DE0007164600" }), text(t("Name"), "otherName")],
      text(t("Date"), "date", { type: "date" }),
      f.type !== "Dividend" && text(t("Shares"), "shares", { inputMode: "decimal" }),
      text(f.type === "Buy" ? t("Total paid") : t("Received"), "amount", { inputMode: "decimal", placeholder: "0,00" }),
      f.type === "Sell" && text(t("Tax withheld"), "tax", { inputMode: "decimal", placeholder: t("optional") }),
      f.type === "Buy" && h("label", { class: "check" }, h("span", {}, t("Savings plan, collected from my bank account")), h("input", { type: "checkbox", id: "t-plan", checked: f.plan, onchange: e => { f.plan = e.target.checked; } }))),
    hint,
    h("button", { class: "primary", id: "t-save", onclick: guard(saveTrade) }, t("Save")),
    h("button", { class: "wide", onclick: () => { trade = null; show("investments"); } }, t("Cancel")),
    f.old && h("button", { class: "wide link bad", onclick: guard(() => removeTrade(f.old)) }, t("Delete trade")),
  ];
  preview();
  return view;
}

const taxOf = f => (f.type === "Sell" ? core.parseAmount(f.tax) ?? 0 : 0);

async function saveTrade() {
  const f = trade, p = portfolio(), until = p.last[f.broker].slice(0, 10), isin = f.other ? f.otherIsin.replace(/\s/g, "").toUpperCase() : f.isin;
  const name = f.other ? f.otherName.trim() : p.holdings.find(x => x.isin === isin)?.name, shares = f.type === "Dividend" ? "0" : invest.parseShares(f.shares), cents = core.parseAmount(f.amount);
  const problem = !isin && !f.other ? t("Choose a security") : !invest.isIsin(isin) ? t("Please check the ISIN for typing mistakes") : !name ? t("Enter a name")
    : !/^\d{4}-\d\d-\d\d$/.test(f.date) ? t("Choose a date") : f.date > today() ? t("The date is in the future") : f.date < until ? tf("Your {0} export already covers this day, up to {1}", f.broker, shortDay(until))
    : !shares ? t("Enter the number of shares, such as 10 or 1,554533") : !cents ? t("Enter the amount, such as 125,00") : f.type === "Sell" && f.tax.trim() && core.parseAmount(f.tax) === null ? t("Enter the tax as an amount, or leave it empty")
    : f.type === "Sell" && Number(shares) > heldShares(f) + 0.0000005 ? tf("You hold only {0} shares there", sharesText(heldShares(f))) : null;
  if (problem) return toast(problem);
  const tr = { broker: f.broker, date: f.date, type: f.type, isin, name, shares, cents, taxCents: taxOf(f), plan: f.type === "Buy" && f.plan,
    known: f.old?.broker === f.broker ? f.old.known : p.last[f.broker], entered: f.old?.entered ?? `${today()}T${new Date().toTimeString().slice(0, 8)}` };
  const id = f.old?.id ?? crypto.randomUUID(), record = invest.record(tr), each = (cents + tr.taxCents) / 100 / Number(shares), last = p.prices[isin]?.value;
  const typed = { ...tr, id, shares: Number(shares), amount: cents / 100, tax: tr.taxCents / 100 };
  if (invest.portfolio(meta.investments, [...p.lines.map(l => l.trade).filter(x => x.id !== id), typed]).oversold) return toast(t("That does not fit: more shares would be sold than you held at that time"));
  const same = p.moves.find(m => m.own !== id && invest.matches(typed, m));
  const doubts = [f.estimated && t("The number of shares is still the estimate."), same && tf("The same trade is already there on {0}.", shortDay(same.date)),
    f.type !== "Dividend" && last && (each / last < 0.6 || each / last > 1.7) && tf("{0} per share is far from the last known price.", amountOf(each))].filter(Boolean);
  const key = JSON.stringify([record, doubts]);
  if (doubts.length && f.confirmed !== key) { f.confirmed = key; return toast(`${doubts.join(" ")} ${t("If it is right, tap Save again.")}`); }
  $("t-save").disabled = true; // a double tap must not save twice
  let before;
  try { before = await putRecord(`own|${id}`, record); } catch (e) { $("t-save").disabled = false; throw e; }
  trade = null;
  show("investments");
  toast(t("Trade saved"), t("Undo"), guard(async () => { await putRecord(`own|${id}`, before ?? null); trade = null; show("investments"); }));
}

// ---- backup ----

const filePicker = (label, run, cls = "wide") => {
  const input = h("input", { type: "file", hidden: true, onchange: guard(async () => { const file = input.files[0]; input.value = ""; if (file) await run(file); }) });
  return h("div", {}, input, h("button", { class: cls, onclick: () => input.click() }, label));
};
const importer = cls => filePicker(t("Import AndroMoney CSV"), importCsv, cls);
const GUIDE = "https://github.com/holkwen/moneyapp/blob/main/GUIDE.md";
const guideLink = () => h("p", { class: "quiet" }, h("a", { href: GUIDE, target: "_blank", rel: "noopener noreferrer" }, t("Getting started: a short guide")));
const currencyName = code => { const own = meta.currencies[code]?.name || core.COINS[code]; if (own) return own === code ? code : `${code} – ${own}`; try { return `${code} – ${new Intl.DisplayNames(i18n.code(), { type: "currency" }).of(code)}`; } catch { return code; } };

function uiLanguageSelect() {
  return h("label", {}, h("span", {}, t("Language")), h("select", {
    id: "ui-language",
    onchange: guard(async e => {
      const uiLanguage = e.target.value;
      await serial(() => setMeta({ uiLanguage }));
      await i18n.load(uiLanguage);
      render();
    }),
  }, [["", t("Automatic")], ...i18n.LANGUAGES].map(([code, name]) => h("option", { value: code, selected: code === (meta.uiLanguage || "") }, name))));
}

const START = ["add", "history", "reports", "accounts"];
const startPage = () => (START.includes(meta.start) ? meta.start : "add");
const startSelect = () => h("label", {}, h("span", {}, t("Start page")), h("select", {
  id: "start-page", onchange: guard(async e => { const start = e.target.value; await serial(() => setMeta({ start })); }),
}, START.map(name => h("option", { value: name, selected: name === startPage() }, t(VIEWS[name][0])))));

function welcome() {
  const used = entries.length > 0 || Object.keys(meta.deleted).length > 0, proposal = used ? meta.currency : core.currencyFor(navigator.language);
  const currency = h("select", { id: "currency", disabled: used }, [...new Set([...core.CURRENCIES, proposal])].map(c => h("option", { value: c, selected: c === proposal }, currencyName(c))));
  const name = h("input", { placeholder: t("Such as Checking or Cash"), id: "account-name", autocomplete: "off" }), start = h("input", { placeholder: "0,00", inputMode: "decimal", id: "account-start", autocomplete: "off" });
  const starter = h("input", { type: "checkbox", id: "starter", checked: true }), hasCategories = Object.keys(meta.categories).length > 0;
  const begin = guard(async () => {
    const account = name.value.trim(), text = start.value.trim(), cents = text ? core.parseAmount(text) : 0;
    if (!account) return toast(t("Enter a name for the account"));
    if (cents === null) return toast(t("Enter the balance as a number, such as 12,50"));
    if (!accounts().length) {
      await serial(() => setMeta({ currency: currency.value, categories: !hasCategories && starter.checked ? { ...core.STARTER } : meta.categories }));
      await put({ id: crypto.randomUUID(), n: nextNumber(), opening: true, date: "", time: "", cents, category: "", subcategory: "", from: "", to: account, note: "" },
        m => (m.accounts[account] ? { accounts: { ...m.accounts, [account]: { currency: "", modified: core.stamp(m.accounts[account].modified) } } } : {})); // the name was used before
    }
    form = null;
    show("add");
    toast(t("Ready. Enter your first expense."));
  });
  return [h("h1", {}, t("Welcome")),
    h("div", { class: "card" }, h("p", {}, t("A personal expense tracker. You enter expenses and income by hand; they stay on this device unless you save a file or turn on sync to your own Google Drive.")),
      h("p", { class: "quiet" }, t("This is a private, open-source project, not a bank or payment service. It never asks for bank details.")), guideLink()),
    // only Safari on iPhone and iPad has this property; it is true in the home screen app
    navigator.standalone === false && h("div", { class: "card warn" }, h("p", {}, t("First add this page to your home screen: tap Share, then “Add to Home Screen”, and open the app from there.")),
      h("p", { class: "quiet" }, t("The home screen app keeps its own data, so what you enter here in Safari would not appear there."))),
    h("div", { class: "card" }, h("h2", {}, t("Start with your first account")),
      h("label", {}, h("span", {}, t("Currency")), currency), h("label", {}, h("span", {}, t("Account")), name), h("label", {}, h("span", {}, t("Balance now")), start),
      !hasCategories && h("label", { class: "check" }, h("span", {}, t("Add common categories")), starter),
      !used && h("p", { class: "quiet" }, t("The currency cannot be changed later. You can add more accounts and categories at any time.")),
      h("button", { class: "primary", onclick: begin }, t("Start"))),
    h("div", { class: "card" }, h("h2", {}, t("Already have data?")), filePicker(t("Restore a backup"), openBackup), importer()),
    h("div", { class: "card" }, uiLanguageSelect()),
    aboutLink()];
}

async function importCsv(file) {
  const { entries: imported, currency, skipped } = core.fromAndroMoney(await file.text());
  if (entries.length && !confirm(tf("Replace the {0} entries in this app with {1} from the file? Anything entered only here will be lost.", entries.length, imported.length))) return;
  await serial(() => setAll(core.replacement(data(), { schema: 1, currency, entries: imported, deleted: {} }), { changes: imported.length }));
  changed();
  show("accounts");
  toast(skipped
    ? tf("Imported {0} entries, skipped {1} unreadable rows. Check what counts as a refund or investment.", imported.length, skipped)
    : tf("Imported {0} entries. Check what counts as a refund or investment.", imported.length), t("Categories"), () => show("categories"));
}

function backupView() {
  if (opened) return openedView();
  const last = meta.lastBackup ? new Date(meta.lastBackup).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : t("never");
  return [
    h("h1", {}, t("Backup")),
    meta.key ? h("div", { class: "card" },
      h("p", {}, tf("Last saved: {0}", last)),
      h("p", { class: meta.changes ? "bad" : "good" }, meta.changes ? tf("Changes not saved to the file: {0}", meta.changes.toLocaleString()) : t("Everything is saved")),
      meta.remote && h("p", { class: syncError ? "bad" : "quiet" }, syncError || t("Automatic sync with Google Drive is on.")),
      meta.remote && copies > 1 && h("p", { class: "bad" }, tf("Your Drive has {0} files named {1}. The newest one is used; please delete the others.", copies, FILE)),
      meta.remote && h("button", { class: "primary", onclick: guard(async ev => {
        ev.target.disabled = true;
        try { const n = await remoteSync(); toast(n ? tf("Changes from other devices: {0}", n) : t("In sync")); } finally { render(); }
      }) }, t("Sync now")),
      !meta.tested && h("p", { class: "quiet" }, t("Not tested yet. After saving, use “Check or merge a file” once to be sure the file and your password work.")),
      meta.remote ? h("button", { class: "wide", onclick: guard(saveCopy) }, t("Save a copy"))
      : phone() ? [h("button", { class: "primary", onclick: guard(saveCopy) }, t("Save file")),
        h("p", { class: "quiet" }, tf("Choose “Save to Files”, your Google Drive folder, and Replace. If you used another device since, merge {0} below first.", FILE))]
      : canLink() ? [meta.file ? h("button", { class: "primary", onclick: guard(async () => { const n = await sync(); render(); toast(n ? tf("Changes from other devices: {0}", n) : t("In sync")); }) }, tf("Sync with {0}", meta.file.name))
        : h("p", { class: "quiet" }, tf("Keep this app connected to one {0} in your Google Drive folder.", FILE)),
        h("button", { class: "wide", onclick: guard(() => link(false)) }, meta.file ? t("Connect a different file") : t("Connect an existing file")),
        !meta.file && h("button", { class: "wide", onclick: guard(() => link(true)) }, t("Create a new file")),
        h("button", { class: "wide link", onclick: guard(saveCopy) }, t("Download a copy"))]
      : h("button", { class: "primary", onclick: guard(saveCopy) }, t("Download file")),
      filePicker(t("Check or merge a file"), openBackup)) : passwordCard(),
    meta.key && remoteCard(),
    h("div", { class: "card" },
      accounts().length > 0 && h("button", { class: "row", onclick: () => show("categories") },
        h("span", {}, t("Categories"), h("small", {}, t("What counts as an expense, refund or investment"))), h("span", { class: "quiet", "aria-hidden": "true" }, "›")),
      accounts().length > 0 && Object.keys(meta.categories).length > 0 && h("label", {}, h("span", {}, t("Category names")), h("select", {
        id: "language", onchange: guard(async e => { const language = e.target.value; await serial(() => setMeta({ language })); render(); }),
      }, core.LANGUAGES.map(([code, name]) => h("option", { value: code, selected: code === meta.language }, t(name))))),
      uiLanguageSelect(),
      startSelect()),
    h("div", { class: "card" }, h("h2", {}, t("Bring in data")), !meta.key && filePicker(t("Restore a backup"), openBackup), importer()),
    meta.key && h("details", { class: "card" }, h("summary", {}, t("Change backup password")), h("p", { class: "quiet" }, t("Older backups still need the old password.")), passwordForm()),
    aboutLink(),
  ];
}

function remoteCard() {
  if (meta.remote) return h("details", { class: "card" }, h("summary", {}, t("Automatic sync")),
    h("p", { class: "quiet" }, t("On opening and after every change, this app syncs with the script in your Google account.")),
    h("button", { class: "wide", onclick: guard(async () => { clearTimeout(timer); await running?.catch(() => {}); await serial(() => setMeta({ remote: null })); syncError = ""; render(); toast(t("Automatic sync is off on this device")); }) }, t("Turn off on this device")));
  const address = h("input", { type: "url", id: "sync-address", placeholder: "https://script.google.com/…/exec", autocomplete: "off", "aria-label": t("Sync address") });
  const secret = h("input", { type: "password", id: "sync-key", placeholder: t("Access key"), autocomplete: "off", "aria-label": t("Access key") });
  return h("details", { class: "card" }, h("summary", {}, t("Automatic sync")),
    h("p", { class: "quiet" }, t("Paste the address of the script in your Google account and its access key. How to set it up is described in the project's sync folder.")),
    h("form", { onsubmit: guard(async ev => {
      ev.preventDefault();
      const url = address.value.trim();
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return toast(t("That is not a script address. It starts with https://script.google.com/macros/s/ and ends in /exec."));
      if (secret.value.trim().length < 20) return toast(t("Enter the access key from the script properties"));
      const button = ev.target.querySelector("button");
      button.disabled = true;
      button.textContent = t("Connecting…");
      try { const n = await remoteSync(url, secret.value.trim()); toast(n ? tf("Connected. Changes from other devices: {0}", n) : t("Connected")); } finally { if (meta.remote) syncError &&= ""; render(); }
    }) }, address, secret, h("button", { class: "wide" }, t("Connect"))));
}

const passwordCard = () => h("div", { class: "card" }, h("h2", {}, t("Choose a backup password")),
  h("p", { class: "quiet" }, t("Backups are encrypted with it. Generate a long one in your password manager and keep it there: without it, nobody can open the backups.")),
  h("p", { class: "quiet" }, t("Invent a new one. Never enter the password of your bank, Google or any other account here.")), passwordForm());

function passwordForm() {
  const one = h("input", { type: "password", autocomplete: "new-password", id: "password" }), two = h("input", { type: "password", autocomplete: "new-password", id: "password2" });
  return h("form", {
    onsubmit: guard(async ev => {
      ev.preventDefault();
      if (one.value.length < 12) return toast(t("Use at least 12 characters"));
      if (one.value !== two.value) return toast(t("The two passwords are different"));
      const key = await core.deriveKey(one.value);
      await serial(() => setMeta({ key, tested: false, changes: Math.max(1, meta.changes) }));
      render();
      toast(t("Password set. Now save the file."));
    }),
  }, h("label", {}, h("span", {}, t("Password")), one), h("label", {}, h("span", {}, t("Repeat")), two), h("button", { class: "wide" }, t("Set password")));
}

const phone = () => matchMedia("(pointer: coarse)").matches && !!navigator.canShare?.({ files: [new File(["{}"], FILE, { type: "application/octet-stream" })] });
const canLink = () => "showOpenFilePicker" in window;
const PICKER = { types: [{ description: "MoneyApp data", accept: { "application/octet-stream": [".moneyapp", ".json"] } }] };

/** Hands the file to the phone's share sheet, or to the browser's downloads. */
async function saveCopy() {
  const now = new Date(), included = meta.changes, share = phone();
  const file = new File([await core.encryptBackup(data(), meta.key, now)], FILE, { type: "application/octet-stream" });
  if (share) {
    try { await navigator.share({ files: [file] }); }
    catch (e) { if (e.name === "AbortError") return toast(t("Saving cancelled")); throw e; }
  } else {
    const url = URL.createObjectURL(file);
    h("a", { href: url, download: FILE }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  await serial(() => setMeta({ lastBackup: now.toISOString(), changes: Math.max(0, meta.changes - included) }));
  render();
  toast(share ? t("File shared") : t("Saved to your downloads"));
}

/** Desktop browsers: stay connected to one file, for example in the Google Drive folder. */
async function link(create) {
  let file;
  // The "create" dialog empties a file that already exists, so existing files have their own button.
  try { file = create ? await showSaveFilePicker({ ...PICKER, suggestedName: FILE }) : (await showOpenFilePicker(PICKER))[0]; }
  catch (e) { if (e.name === "AbortError") return; throw e; }
  await sync(file);
  render();
  toast(tf("Connected to {0}", file.name));
}

/** Merges the connected file into the app, then writes the result back if the file lacks anything. */
async function sync(file = meta.file) {
  // asked before the lock is taken, so that other tabs do not wait for the answer
  if (await file.requestPermission({ mode: "readwrite" }) !== "granted") throw new Error(t("The browser was not allowed to use the file."));
  return serial(() => syncFile(file));
}
async function syncFile(file) {
  const text = await (await file.getFile()).text(), mine = data();
  let all = mine, theirs = null;
  if (text) {
    const header = core.readHeader(text); // refuses to touch a file that is not ours
    if (header.salt !== meta.key.salt || header.iterations !== meta.key.iterations)
      throw new Error(t("That file was saved with another password. Use “Check or merge a file” first."));
    theirs = await core.decryptBackup(header, meta.key);
    all = core.merge(mine, theirs);
  }
  const now = new Date();
  if (!theirs || core.differences(all, theirs)) {
    const next = await core.encryptBackup(all, meta.key, now), out = await file.createWritable();
    await out.write(next);
    await out.close();
    if (await (await file.getFile()).text() !== next) throw new Error(t("The file was not saved correctly. Please try again."));
  }
  const arrived = core.differences(all, mine);
  const change = { file, changes: 0, lastBackup: now.toISOString(), tested: meta.tested || !!theirs };
  if (arrived) await setAll(all, change, true); else await setMeta(change);
  return arrived;
}

// ---- automatic sync through a script in the user's Google account (sync/Code.gs) ----

let running = null, syncError = "", copies = 1, timer;

async function callScript(url, body) {
  let reply;
  try {
    const response = await fetch(url, { // text/plain avoids a preflight request, which Google does not answer
      method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(body),
      credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(45_000),
    });
    reply = await response.text();
  } catch { throw new Error(t("Google Drive could not be reached. Your entries are safe on this device and will be sent later.")); }
  try { reply = JSON.parse(reply); } catch { reply = null; }
  if (reply?.error) throw new Error(`Google Drive: ${reply.error}`);
  if (typeof reply?.hash !== "string") throw new Error(t("The sync address gave an unexpected answer. Check that the script is deployed with access for “Anyone”."));
  return reply;
}

/** Merges Drive's version into the app and saves ours if it lacks anything. Entries can be added while it runs. */
async function exchange(url, key) {
  await serial(() => {}); // another tab may just have synced
  let base = url === meta.remote?.url ? meta.remote.hash : "unknown", need = base !== "unknown" && meta.changes > 0, arrived = 0;
  for (let i = 0; i < 5; i++) {
    const included = meta.changes, text = need ? await core.encryptBackup(data(), meta.key) : undefined;
    const reply = await callScript(url, { key, base, text });
    const remote = { url, key, hash: reply.hash }, now = new Date().toISOString();
    base = reply.hash;
    copies = reply.copies ?? 1;
    if (reply.text === undefined) { // the file was as expected, and now holds our text if we sent one
      if (need && reply.hash !== await core.sha256(text)) throw new Error(t("Google Drive did not store the file correctly. It will be sent again."));
      await serial(() => setMeta({ remote, file: null, lastBackup: now, changes: need ? Math.max(0, meta.changes - included) : meta.changes }));
      need = meta.changes > 0;
    } else if (reply.text) { // another device saved in the meantime
      const header = core.readHeader(reply.text);
      if (header.salt !== meta.key.salt || header.iterations !== meta.key.iterations)
        throw new Error(tf("{0} on Drive was saved with another password. Open it once with “Check or merge a file”.", FILE));
      const theirs = await core.decryptBackup(header, meta.key);
      await serial(async () => {
        const mine = data(), all = core.merge(mine, theirs), news = core.differences(all, mine);
        need = core.differences(all, theirs) > 0;
        const change = { remote, file: null, tested: true, lastBackup: now, changes: need ? Math.max(1, meta.changes) : 0 };
        if (news) await setAll(all, change, true); else await setMeta(change);
        arrived += news;
      });
    } else { // there is no file yet
      await serial(() => setMeta({ remote, file: null }));
      need = entries.length > 0;
    }
    if (!need) return arrived;
  }
  throw new Error(t("Another device keeps saving at the same moment. It will be tried again."));
}

function remoteSync(url = meta.remote.url, key = meta.remote?.key) {
  return running ??= locked("money-sync", () => exchange(url, key)).then(n => { syncError = ""; return n; }, e => { syncError = e.message; throw e; }).finally(() => {
    running = null;
    if (meta.changes && !syncError) changed(); // something was entered at the last moment
  });
}

/** After every change. A short pause groups quick changes and leaves time for Undo. */
function changed() {
  clearTimeout(timer);
  if (meta.remote) timer = setTimeout(autoSync, 1500);
  else guard(autoSync)();
}

/** Whether the view can be drawn again without losing something half done. */
const undisturbed = () => (view === "add" ? !form?.amount && !form?.original : !opened && !correcting && !rating && !trade && view !== "backup");

/** Syncs without being asked, if it is set up and allowed. Never disturbs a half-typed entry. */
async function autoSync() {
  if (!meta.key) return;
  let arrived;
  if (meta.remote) {
    try { arrived = await remoteSync(); } catch { /* shown under Backup; tried again later */ navigation(); return; }
  } else {
    if (!meta.file || await meta.file.queryPermission({ mode: "readwrite" }) !== "granted") return;
    arrived = await sync();
  }
  if (undisturbed() && (view !== "add" || arrived)) render();
  else navigation();
  if (arrived) toast(tf("Changes from other devices: {0}", arrived));
  if (arrived) await showDue();
}

async function showDue() {
  const added = await addDue();
  if (!added) return;
  if (undisturbed()) render(); else navigation();
  toast(tf("Recurring entries added: {0}", added));
}

/** On opening the app and on coming back to it. What other devices added or changed is fetched first. */
async function wake() {
  try { await autoSync(); } finally { await showDue(); }
}

async function openBackup(file) {
  const backup = core.readHeader(await file.text());
  opened = { backup, name: file.name };
  if (meta.key && meta.key.salt === backup.salt && meta.key.iterations === backup.iterations) await unlock(meta.key);
  show("backup", true);
}
async function unlock(key) {
  opened.data = await core.decryptBackup(opened.backup, key);
  opened.key = key;
}

function openedView() {
  const back = h("button", { class: "wide", onclick: () => { opened = null; render(); } }, t("Close"));
  if (!opened.data) {
    const password = h("input", { type: "password", autocomplete: "current-password", id: "open-password" });
    return [h("h1", {}, t("Open backup")), h("div", { class: "card" }, h("p", { class: "quiet" }, opened.name), h("form", {
      onsubmit: guard(async ev => {
        ev.preventDefault();
        await unlock(await core.deriveKey(password.value, opened.backup.salt, opened.backup.iterations));
        render();
      }),
    }, h("label", {}, h("span", {}, t("Password")), password), h("button", { class: "primary" }, t("Open"))), back)];
  }
  const { data: theirs, backup } = opened, mine = data();
  const missing = core.differences(mine, theirs), extra = core.differences(theirs, mine), same = !missing && !extra;
  const finish = async (result, text) => { // the result is worked out from what is in the app at that moment
    // all devices sharing a file need the same password; a new device simply takes the file's
    const adopt = !meta.key || (meta.key.salt !== backup.salt && confirm(t("This file was saved with another password. Use that password in this app from now on?")));
    await serial(() => {
      const d = result(data());
      return setAll(d, { changes: core.differences(d, theirs), lastBackup: backup.created, key: adopt ? opened.key : meta.key, tested: adopt || meta.tested });
    });
    await addDue();
    opened = null;
    show("accounts");
    toast(text);
    changed();
  };
  if (meta.key?.salt === backup.salt && !meta.tested) guard(() => serial(() => setMeta({ tested: true })))();
  const total = [...core.worth(theirs.entries, theirs).values()].reduce((a, b) => a + b, 0);
  return [h("h1", {}, t("Backup is readable")), h("div", { class: "card" },
    h("p", {}, tf("Made {0}", new Date(backup.created).toLocaleString())),
    h("p", {}, tf("{0} entries, total balance {1}", theirs.entries.length.toLocaleString(), money(total, theirs.currency))),
    h("p", { class: same ? "good" : "" }, same ? t("Identical to the data in this app.") : entries.length ? tf("Changes only in this file: {0}. Only in this app: {1}.", extra, missing) : t("This app is still empty.")),
    // the same entries, but a new password: without taking it over, this device could not sync any more
    same && meta.key?.salt !== backup.salt && h("button", { class: "primary", onclick: guard(() => finish(now => now, t("This device now uses the file's password"))) }, t("Use this file's password")),
    !same && h("button", {
      class: "primary", onclick: guard(() => finish(now => (now.entries.length ? core.merge(now, theirs) : theirs), entries.length ? t("Merged") : t("Backup restored"))),
    }, entries.length ? t("Merge into this app") : t("Restore this backup")),
    !same && entries.length > 0 && h("button", {
      class: "wide link bad", onclick: guard(async () => {
        if (confirm(tf("Go back to this file? Its {0} entries replace the {1} in this app, and later changes are lost on your other devices too.", theirs.entries.length, entries.length)))
          await finish(now => core.replacement(now, theirs), t("Replaced"));
      }),
    }, t("Replace everything with this file")), back)];
}

// ---- categories ----

const GROUP_NAMES = { "": "Not set", expense: "Expense", income: "Income", refund: "Refund", investment: "Investment", transfer: "Transfer", correction: "Correction" };

const setCategory = (key, change) => serial(async () => {
  const old = meta.categories[key];
  const next = { names: {}, hidden: false, ...old, group: core.groupOf(key, meta.categories), ...change, modified: core.stamp(old?.modified) };
  await setMeta({ categories: { ...meta.categories, [key]: next }, changes: meta.changes + 1 });
  changed();
});

function categoriesView() {
  const keys = [...new Set([...entries.map(e => e.category), ...Object.keys(meta.categories).map(k => k.split("\n")[0])])].filter(Boolean)
    .sort((a, b) => names().category(a).localeCompare(names().category(b)));
  return [h("h1", {}, t("Categories")),
    h("div", { class: "card" }, h("p", { class: "quiet" }, t("The group decides what entries count as, including past ones. Refunds reduce expenses. Investments are shown separately. Corrections change only the balance.")),
      h("p", { class: "quiet" }, t("If it is not set, money spent is an expense and money received is income. To add a category, choose “New…” while entering something."))),
    h("div", { class: "card" }, keys.map(k => {
      const hidden = !!meta.categories[k]?.hidden, name = names().category(k), group = core.groupOf(k, meta.categories);
      return h("div", { class: "category" + (hidden ? " hidden-one" : "") }, h("span", {}, name),
        h("select", { "aria-label": tf("Group of {0}", name), onchange: guard(async e => { await setCategory(k, { group: e.target.value }); render(); }) },
          Object.entries(GROUP_NAMES).map(([g, text]) => h("option", { value: g, selected: g === group }, t(text)))),
        h("button", { "aria-label": hidden ? tf("Show {0}", name) : tf("Hide {0}", name), onclick: guard(async () => { await setCategory(k, { hidden: !hidden }); render(); }) }, hidden ? t("Show") : t("Hide")));
    })),
    h("p", { class: "quiet" }, t("Hidden categories are no longer offered for new entries. Their past entries stay.")),
    h("button", { class: "wide", onclick: () => show("backup") }, t("Back"))];
}

// ---- about ----

const aboutLink = () => h("button", { class: "wide link", onclick: () => show("about") }, t("About and privacy"));

function aboutView() {
  const version = h("p", { class: "quiet" });
  // the name of the offline copy in use, such as money-5
  globalThis.caches?.keys().then(keys => { const own = keys.filter(k => k.startsWith("money-")); if (own.length) version.textContent = tf("Version: {0}", own.join(t(", update waiting: "))); }).catch(() => {});
  const section = (title, ...texts) => h("div", { class: "card" }, h("h2", {}, title), texts.map(x => (typeof x === "string" ? h("p", {}, x) : x)));
  return [h("h1", {}, t("About")),
    section(t("What this is"), t("A personal expense tracker. You enter your own expenses, income and transfers by hand, and it shows balances and monthly totals."),
      t("It is a private, open-source hobby project. It is not a bank, a payment service or a shop, and not affiliated with one. It cannot move money.")),
    section(t("Where your data goes"), t("Entries are stored in this browser, on this device. There is no account, no advertising and no tracking."),
      t("If you save a file, it is encrypted on this device first and goes to the place you choose."),
      t("If you turn on automatic sync, the same encrypted file goes to your own Google Drive, through a small script that you install in your own Google account. The app works fully without it.")),
    section(t("Passwords"), t("The backup password is one you invent. It only encrypts your file, is never sent anywhere, and cannot be recovered."),
      t("The access key belongs to your own sync script. The app never needs your bank details or the password of any other account, so do not enter them.")),
    section(t("Keep in mind"), t("Entries in the app are protected by your device's lock, not by the backup password. Removing the app or clearing browser data can delete them, so save the file or use sync.")),
    section(t("Source code"), h("p", {}, h("a", { href: "https://github.com/holkwen/moneyapp", target: "_blank", rel: "noopener noreferrer" }, "github.com/holkwen/moneyapp")), t("MIT license, without any warranty or guaranteed support."), guideLink(), version),
    h("button", { class: "wide", onclick: () => show(accounts().length ? "backup" : "add") }, t("Back"))];
}

// ---- updates ----

let updateReady = false;
/** Has its own place above the tabs, so that it shows on every page without drawing the page again. */
const updateNotice = () => $("update").replaceChildren(updateReady ? h("button", { class: "row", onclick: () => location.reload() },
  h("span", {}, t("A new version of the app is ready")), t("Update ›")) : "");

async function watchForUpdates() {
  const workers = navigator.serviceWorker;
  if (!workers) return;
  const updating = !!workers.controller; // false on the very first visit, which is not an update
  workers.addEventListener("controllerchange", () => {
    if (!updating) return;
    updateReady = true;
    updateNotice();
  });
  const registration = await workers.register("sw.js");
  document.addEventListener("visibilitychange", () => { if (!document.hidden) registration.update().catch(() => {}); });
}

// ---- frame ----

const VIEWS = { add: ["Add", addView], recurring: [null, recurringView], history: ["History", historyView], reports: ["Reports", reportsView], accounts: ["Accounts", accountsView], backup: ["Backup", backupView], about: [null, aboutView], categories: [null, categoriesView], investments: [null, investmentsView], trade: [null, tradeView] };

function show(name, keepOpened = false) {
  if (!keepOpened) opened = null;
  correcting = rating = null;
  if (name !== "trade") trade = null;
  if (name !== "add" && (form?.original || form?.rule || form?.due)) form = null;
  if (name === "reports" && view !== "history") period = openCategory = null; // coming back from the entries keeps the place
  view = name;
  render();
  $("view").scrollTop = 0;
}

function render() {
  $("view").replaceChildren(...[VIEWS[view][1]()].flat().filter(Boolean));
  navigation();
}
function navigation() {
  updateNotice(); // in the language chosen now
  $("nav").replaceChildren(...Object.entries(VIEWS).filter(([, [label]]) => label).map(([name, [label]]) => h("button", {
    "aria-current": view === name ? "page" : "false", onclick: () => show(name),
  }, icon(name, 22), t(label), name === "backup" && meta.changes > 0 && h("span", { class: "badge" }, meta.changes > 99 ? "99+" : String(meta.changes)))));
}

window.addEventListener("online", () => { if (meta.remote) autoSync(); });

// the app may stay open for days: start each new day with the right date
let shownDay = today();
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) guard(wake)();
  if (document.hidden || shownDay === today()) return;
  if (form && !form.original && !form.rule && !form.due && form.date === shownDay) form.date = today();
  shownDay = today();
  render();
});

try {
  const saved = await store.open();
  entries = saved.entries;
  meta = { ...meta, ...saved.meta };
  await i18n.load(meta.uiLanguage);
  if (accounts().length) view = startPage();
  render();
  store.onOtherTab(guard(async () => {
    await serial(() => {}); // reads what the other tab saved
    if (undisturbed() && !document.activeElement?.matches("input")) render(); else navigation();
  }));
  guard(wake)();
  navigator.storage?.persist?.(); // asks the browser not to clear the data on its own
  watchForUpdates().catch(console.error);
} catch (e) {
  await i18n.load();
  $("view").replaceChildren(h("h1", {}, t("Could not open the app's data")), h("p", {}, e.message));
}
