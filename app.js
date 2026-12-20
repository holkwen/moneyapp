import * as core from "./core.js";
import * as store from "./store.js";
import * as invest from "./invest.js";

let entries = [];
// changes: entries changed since the last backup. tested: a backup made with this password was opened again.
let meta = { currency: "EUR", changes: 0, lastBackup: null, key: null, tested: false, deleted: {}, file: null, remote: null, categories: {}, investments: {}, language: "" };
const FILE = "money.moneyapp"; // the same name everywhere; devices merge into it
let view = "add", form, search = "", limit = 100, opened = null, correcting = null; // the account whose balance is being corrected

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

const data = () => core.bundle(meta.currency, entries, meta.deleted, meta.categories, meta.investments);

/** The names shown for categories, worked out again only when something changed. */
let shown = {};
function names() {
  if (shown.entries !== entries || shown.categories !== meta.categories || shown.language !== meta.language)
    shown = { entries, categories: meta.categories, language: meta.language, ...core.labels(entries, meta.categories, meta.language) };
  return shown;
}

// Changes run one after another, so a sync can never overwrite an entry saved at the same moment.
let queue = Promise.resolve();
const serial = f => { const run = queue.then(f); queue = run.catch(() => {}); return run; };

const put = entry => serial(async () => {
  const { [entry.id]: deletedAt = "", ...deleted } = meta.deleted, before = entry.modified ?? "";
  entry = { ...entry, modified: core.stamp(deletedAt > before ? deletedAt : before) };
  const next = { ...meta, changes: meta.changes + 1, deleted };
  await store.save({ put: entry, meta: next });
  meta = next;
  entries = [...entries.filter(e => e.id !== entry.id), entry];
  changed();
});
const remove = entry => serial(async () => {
  const current = entries.find(e => e.id === entry.id);
  const next = { ...meta, changes: meta.changes + 1, deleted: { ...meta.deleted, [entry.id]: core.stamp(current.modified) } };
  await store.save({ remove: entry.id, meta: next });
  meta = next;
  entries = entries.filter(e => e.id !== entry.id);
  changed();
});
async function setAll(d, change, keepForm = false) {
  const next = { ...meta, currency: d.currency, deleted: d.deleted, categories: d.categories ?? {}, investments: d.investments ?? {}, ...change };
  await store.replaceAll(d.entries, next);
  [entries, meta, form] = [d.entries, next, keepForm ? form : null];
}
async function setMeta(change) {
  const next = { ...meta, ...change };
  await store.save({ meta: next });
  meta = next;
}
const nextNumber = () => entries.reduce((max, e) => Math.max(max, e.n), 0) + 1;

// ---- entry form ----

const TYPES = ["expense", "income", "transfer"];
const typeOf = e => (e.from && e.to ? "transfer" : e.from ? "expense" : "income");
const ofType = type => entries.filter(e => !e.opening && typeOf(e) === type);
const accounts = () => [...core.balances(entries).keys()].sort((a, b) => a.localeCompare(b));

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
  form = { ...entry, type: typeOf(entry), amount: (entry.cents / 100).toFixed(2), original: entry };
  show("add");
}

/** A list of known values that can also take a new one. */
function choice(label, name, options, allowNew = true, text = x => x) {
  if (form.adding === name)
    return h("label", {}, h("span", {}, label), h("input", {
      value: form[name], placeholder: "New name", autocapitalize: "sentences", id: "f-" + name, oninput: e => { form[name] = e.target.value; },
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
    all.map(x => [x, text(x)]).sort((a, b) => a[1].localeCompare(b[1])).map(([x, t]) => h("option", { value: x, selected: x === form[name] }, t)),
    allowNew && h("option", { value: "\n" }, "＋ New…")));
}

function addView() {
  if (!accounts().length) return welcome();
  form ??= newForm();
  const f = form, known = ofType(f.type);
  const saveText = () => { const c = core.parseAmount(f.amount); return `Save${c ? " " + money(c) : ""}`; };
  const saveButton = h("button", { class: "primary", type: "button", id: "save", onclick: guard(saveForm) }, saveText());
  const quick = f.original || f.type === "transfer" ? [] : mostCommon(recent(f.type).map(e => e.category + "\n" + e.subcategory))
    .filter(q => !meta.categories[q]?.hidden && !meta.categories[q.split("\n")[0]]?.hidden).slice(0, 8);

  return [
    h("h1", {}, f.original ? "Edit entry" : "New entry"),
    !f.original && updateCard(),
    !f.original && backupReminder(),
    h("div", { class: "segments" }, TYPES.map(t => h("button", {
      "aria-pressed": f.type === t, onclick: () => {
        const { amount, date, note, original } = f;
        form = { ...newForm(t), amount, date, note, original };
        render();
      },
    }, t[0].toUpperCase() + t.slice(1)))),
    h("input", {
      class: "amount", id: "amount", inputMode: "decimal", placeholder: "0,00", autocomplete: "off", "aria-label": "Amount", value: f.amount,
      oninput: e => { f.amount = e.target.value; saveButton.textContent = saveText(); },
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
      choice("Category", "category", core.choices(known, meta.categories, f.type), true, names().category),
      choice("Subcategory", "subcategory", core.choices(known, meta.categories, f.type, f.category), true, x => names().subcategory(f.category, x)),
      f.type !== "income" && choice(f.type === "transfer" ? "From" : "Account", "from", accounts(), false),
      f.type !== "expense" && choice(f.type === "transfer" ? "To" : "Account", "to", accounts(), false),
      h("label", {}, h("span", {}, "Date"), h("input", { type: "date", id: "f-date", value: f.date, oninput: e => { f.date = e.target.value; } })),
      h("label", {}, h("span", {}, "Note"), h("input", { value: f.note, id: "f-note", autocomplete: "off", oninput: e => { f.note = e.target.value; } }))),
    saveButton,
    f.original && h("button", { class: "wide", onclick: () => { form = null; show("history"); } }, "Cancel"),
    f.original && h("button", {
      class: "wide link bad", onclick: guard(async () => {
        const old = f.original;
        await remove(old);
        form = null;
        show("history");
        toast("Deleted", "Undo", guard(async () => { await put(old); render(); }));
      }),
    }, "Delete entry"),
  ];
}

async function saveForm() {
  const f = form, cents = core.parseAmount(f.amount), clean = x => x.trim();
  const problem = !cents ? "Enter an amount, such as 12,50" : !clean(f.category) ? "Choose a category"
    : f.type !== "income" && !f.from || f.type !== "expense" && !f.to ? "Choose an account"
    : f.type === "transfer" && f.from === f.to ? "Choose two different accounts" : !/^\d{4}-\d\d-\d\d$/.test(f.date) ? "Choose a date" : null;
  if (problem) { toast(problem); return; }
  const now = new Date(), old = f.original, category = names().categoryKey(clean(f.category)); // a typed name may already exist
  const entry = {
    id: old?.id ?? crypto.randomUUID(), n: old?.n ?? nextNumber(), date: f.date,
    time: old ? old.time : f.date === today(now) ? `${pad(now.getHours())}:${pad(now.getMinutes())}` : "",
    cents, category, subcategory: names().subcategoryKey(category, clean(f.subcategory)),
    from: f.type === "income" ? "" : f.from, to: f.type === "expense" ? "" : f.to, note: clean(f.note), modified: old?.modified ?? "",
  };
  $("save").disabled = true; // a double tap must not save twice
  try { await put(entry); } catch (e) { $("save").disabled = false; throw e; }
  form = null;
  if (old) show("history"); else render();
  toast(`Saved ${money(cents)}`, "Undo", guard(async () => { await (old ? put({ ...old, modified: entries.find(e => e.id === old.id).modified }) : remove(entry)); render(); }));
}

function backupReminder() {
  const days = meta.lastBackup ? (Date.now() - Date.parse(meta.lastBackup)) / 864e5 : Infinity;
  if (!meta.changes || (days < 3 && meta.changes < 10)) return null;
  return h("div", { class: "card warn" }, h("button", { class: "row", onclick: () => show("backup") },
    h("span", {}, `${meta.changes === 1 ? "1 change is" : meta.changes + " changes are"} not backed up`), "Back up ›"));
}

// ---- history ----

function historyView() {
  const list = h("div");
  const label = names(), category = e => label.category(e.category), subcategory = e => label.subcategory(e.category, e.subcategory);
  const fill = () => {
    const words = search.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const found = entries.filter(e => !e.opening && words.every(w =>
      [category(e), subcategory(e), e.category, e.subcategory, e.from, e.to, e.note, e.date, (e.cents / 100).toFixed(2), (e.cents / 100).toFixed(2).replace(".", ",")].some(x => x.toLocaleLowerCase().includes(w))))
      .sort(core.newestFirst);
    const cards = new Map();
    for (const e of found.slice(0, limit)) {
      if (!cards.has(e.date)) cards.set(e.date, h("div", { class: "card" }, h("h2", {}, day(e.date))));
      const out = e.from && !e.to, transfer = e.from && e.to;
      cards.get(e.date).append(h("button", { class: "row", onclick: () => edit(e) },
        h("span", {}, subcategory(e) || category(e), h("small", {}, [category(e), transfer ? `${e.from} → ${e.to}` : e.from || e.to, e.note].filter(Boolean).join(" · "))),
        h("span", { class: "num" + (out || transfer ? "" : " good") }, (out ? "−" : transfer ? "" : "+") + money(e.cents))));
    }
    list.replaceChildren(h("p", { class: "quiet" }, `${found.length.toLocaleString()} entries`), ...cards.values(),
      found.length > limit ? h("button", { class: "wide", onclick: () => { limit += 200; fill(); } }, "Show more") : "");
  };
  fill();
  return [h("h1", {}, "History"), h("input", {
    class: "search", type: "search", placeholder: "Search category, account, note, amount", value: search, "aria-label": "Search",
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
  const t = core.totals(entries, period, meta.categories), saved = t.income - t.expense;
  const row = (name, cents, cls = "", note) => h("div", { class: "row" }, h("span", {}, name, note && h("small", {}, note)), h("span", { class: "num " + cls }, money(cents)));

  // twelve columns ending with the chosen month, or the months of the chosen year; a tap opens that month
  const end = yearly ? period + "-12" : period;
  const months = Array.from({ length: 12 }, (_, i) => core.shift(end, i - 11)).map(m => {
    const x = core.totals(entries, m, meta.categories);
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

  const income = topic === "income", groups = topic === "saved" ? [] : core.spending(entries, period, undefined, meta.categories, income), most = Math.max(1, groups[0]?.cents ?? 0);
  const label = (g, inner) => (inner ? names().subcategory(openCategory, g.name) : names().category(g.name));
  const bar = (g, inner) => h("button", {
    class: "bar" + (inner ? " inner" : ""), "aria-expanded": !inner && g.name === openCategory ? "true" : "false",
    onclick: () => {
      if (inner) { search = [period, names().category(openCategory), label(g, true)].join(" ").trim(); limit = 100; return show("history"); }
      openCategory = openCategory === g.name ? null : g.name;
      render();
    },
  }, h("span", {}, label(g, inner) || "–"), h("span", { class: "num" }, whole(g.cents)), h("span", { class: "track" }, h("i", { style: `width: ${Math.max(0, g.cents) / most * 100}%` })));

  return [h("h1", {}, "Reports"),
    h("div", { class: "segments" }, [["Month", false], ["Year", true]].map(([label, y]) => h("button", {
      "aria-pressed": yearly === y, onclick: () => yearly !== y && go(y ? period.slice(0, 4) : period === now.slice(0, 4) ? now.slice(0, 7) : period + "-12"),
    }, label))),
    h("div", { class: "stepper" }, h("button", { "aria-label": "Earlier", disabled: period <= first, onclick: () => go(core.shift(period, -1)) }, "‹"),
      h("b", {}, periodName(period)), h("button", { "aria-label": "Later", disabled: period >= (last > current ? last : current), onclick: () => go(core.shift(period, 1)) }, "›")),
    h("div", { class: "card" }, row("Income", t.income), row("Expenses, refunds deducted", t.expense),
      row("Saved", saved, saved < 0 ? "bad" : "good", t.income > 0 && saved > 0 ? `${Math.round(saved / t.income * 100)} % of income` : saved < 0 && period === now.slice(0, 7) && "The month is not over yet"), t.investment > 0 && row("of which invested", t.investment)),
    h("div", { class: "segments", id: "topics" }, Object.entries(TOPICS).map(([k, label]) => h("button", { "aria-pressed": topic === k, onclick: () => { topic = k; openCategory = null; render(); } }, label))),
    h("div", { class: "card" }, h("h2", {}, yearly ? `${TOPICS[topic]} by month in ${period}` : `${TOPICS[topic]}, last 12 months`), chart,
      known.length > 1 && h("p", { class: "quiet" }, `Average of complete months: ${whole(average)}. Tap a month to open it.`)),
    topic !== "saved" && h("div", { class: "card" }, h("h2", {}, `${TOPICS[topic]} by category`),
      groups.length ? groups.map(g => [bar(g), g.name === openCategory && core.spending(entries, period, g.name, meta.categories, income).map(s => bar(s, true))]).flat(2) : h("p", { class: "quiet" }, `No ${income ? "income" : "expenses"} in this period.`))];
}

// ---- accounts ----

function accountsView() {
  const all = [...core.balances(entries)].sort((a, b) => b[1] - a[1]);
  const month = today().slice(0, 7), t = core.totals(entries, month, meta.categories);
  const row = (name, cents, strong) => h("div", { class: "row" }, h(strong ? "b" : "span", {}, name), h(strong ? "b" : "span", { class: "num" + (cents < 0 ? " bad" : "") }, money(cents)));
  if (!all.length) return welcome();
  if (correcting && all.some(([n]) => n === correcting)) return correctView(correcting, all.find(([n]) => n === correcting)[1]);
  const name = h("input", { placeholder: "Name", "aria-label": "Account name", id: "account-name" });
  const start = h("input", { placeholder: "0,00", inputMode: "decimal", id: "account-start" });
  return [
    h("h1", {}, "Accounts"),
    h("div", { class: "card" }, all.map(([n, c]) => h("button", { class: "row", onclick: () => { correcting = n; render(); $("view").scrollTop = 0; } },
      h("span", {}, n), h("span", { class: "num" + (c < 0 ? " bad" : "") }, money(c)), h("span", { class: "quiet", "aria-hidden": "true" }, "›"))), row("Total", all.reduce((s, x) => s + x[1], 0), true)),
    wealthCard(),
    h("div", { class: "card" }, h("h2", {}, "This month"), row("Income", t.income), row("Expenses, refunds deducted", t.expense), row("Invested", t.investment)),
    h("div", { class: "card" }, h("h2", {}, "Add an account"),
      h("label", {}, h("span", {}, "Name"), name), h("label", {}, h("span", {}, "Balance now"), start),
      h("button", {
        class: "wide", onclick: guard(async () => {
          const account = name.value.trim(), cents = start.value.trim() ? core.parseAmount(start.value) : 0;
          if (!account || accounts().includes(account)) return toast(account ? "That account already exists" : "Enter a name");
          if (cents === null) return toast("Enter the balance as a number, such as 12,50");
          await put({ id: crypto.randomUUID(), n: nextNumber(), opening: true, date: "", time: "", cents, category: "", subcategory: "", from: "", to: account, note: "" });
          form = null;
          render();
        }),
      }, "Add account")),
  ];
}

function correctView(account, balance) {
  const close = () => { correcting = null; render(); };
  const amount = h("input", { class: "amount", id: "real-balance", inputMode: "decimal", placeholder: "0,00", autocomplete: "off", "aria-label": "Real balance", oninput: () => preview() });
  // the number keypad of the iPhone has no minus sign
  const below = h("input", { type: "checkbox", id: "below-zero", checked: balance < 0, onchange: () => preview() });
  const result = h("p", { class: "quiet", id: "correction" });
  const target = () => {
    const text = amount.value.trim(), minus = /^[-−]/.test(text), cents = core.parseAmount(text.replace(/^[-−]/, ""));
    return cents === null ? null : cents && (minus || below.checked) ? -cents : cents;
  };
  function preview() {
    const t = target();
    result.textContent = t === null ? "" : t === balance ? "The balance is already right." : `Will be corrected by ${t > balance ? "+" : "−"}${money(Math.abs(t - balance))}`;
  }
  return [h("h1", {}, "Correct balance"),
    h("div", { class: "card" }, h("div", { class: "row" }, h("span", {}, account), h("span", { class: "num" + (balance < 0 ? " bad" : "") }, money(balance))),
      h("p", { class: "quiet" }, "First enter any missing transactions. Then type the real balance, for example from your bank. The difference goes into the account's opening balance, so it does not count as income or an expense. Earlier balances change by the same amount.")),
    amount,
    h("div", { class: "card" }, h("label", {}, h("span", {}, "Below zero"), below)),
    result,
    h("button", {
      class: "primary", onclick: guard(async ev => {
        const t = target();
        if (t === null) return toast("Enter the balance as a number, such as 12,50");
        const now = core.balances(entries).get(account) ?? 0; // a sync may have changed it since this page was drawn
        if (now !== balance) { render(); return toast("The balance has just changed. Please check it again."); }
        if (t === now) return close();
        ev.target.disabled = true;
        const old = entries.find(e => e.opening && (e.from === account || e.to === account));
        const entry = { id: crypto.randomUUID(), n: nextNumber(), ...core.openingFor(entries, account, t) };
        try { await put(entry); } catch (e) { ev.target.disabled = false; throw e; }
        close();
        toast(`${account} is now ${money(t)}`, "Undo", guard(async () => {
          const current = entries.find(e => e.id === entry.id);
          if (old) await put({ ...old, modified: current?.modified ?? "" }); else if (current) await remove(current);
          render();
        }));
      }),
    }, "Correct balance"),
    h("button", { class: "wide", onclick: close }, "Cancel")];
}

// ---- investments ----
// The desktop app puts the brokers' exports and the last prices into the file. Here they are shown, and trades can be added.

let trade = null; // the trade form
let held = {}; // worked out again only when the records changed
const portfolio = () => (held.from === meta.investments ? held : (held = { from: meta.investments, value: invest.portfolio(meta.investments) })).value;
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
function wealthCard() {
  const p = portfolio();
  if (!p) return null;
  return h("div", { class: "card" }, h("button", { class: "row", onclick: () => show("investments") },
    h("span", {}, h("b", {}, "Total wealth"), h("small", {}, "With your investments")), h("b", { class: "num" }, amountOf(invest.wealth(p, entries, core.balances(entries)).total)), h("span", { class: "quiet", "aria-hidden": "true" }, "›")));
}

function investmentsView() {
  const p = portfolio(), back = h("button", { class: "wide", onclick: () => show("accounts") }, "Back");
  if (!p) return [h("h1", {}, "Investments"), h("p", {}, "There is no broker data in your file."), back];
  const w = invest.wealth(p, entries, core.balances(entries)), open = p.holdings.filter(x => x.open), priced = open.filter(x => x.price);
  const worth = open.reduce((s, x) => s + x.worth, 0), gain = priced.reduce((s, x) => s + x.worth - x.cost, 0), cost = priced.reduce((s, x) => s + x.cost, 0);
  const change = (g, c) => `${g < 0 ? "▼ −" : "▲ +"}${amountOf(Math.abs(g))}${c > 0 ? ` (${(Math.abs(g) / c * 100).toLocaleString(undefined, { maximumFractionDigits: 1 })} %)` : ""}`;
  const times = priced.map(x => x.price.time).sort();
  const lines = [...p.lines].reverse();
  return [
    h("h1", {}, "Investments"),
    h("button", { class: "primary", onclick: () => { trade = newTrade(); show("trade"); } }, "New trade"),
    h("div", { class: "card spaced" }, pair("Total wealth", amountOf(w.total), true), pair("Securities", amountOf(worth)),
      w.brokers.flatMap(b => [Math.abs(b.cash) >= 0.005 && pair(`${b.broker}: cash`, amountOf(b.cash)), Math.abs(b.savings) >= 0.005 && pair(`${b.broker}: savings`, amountOf(b.savings))]),
      pair("All other accounts", amountOf(w.other))),
    h("div", { class: "card" }, h("h2", {}, "Securities"),
      priced.length > 0 && pair("Gain", change(gain, cost), false, gain < 0 ? "bad" : "good"),
      open.map(x => h("div", { class: "row" },
        h("span", {}, x.name, h("small", {}, `${sharesText(x.shares)} × ${x.price ? amountOf(x.price.value) : "no price"} · ${x.broker}`)),
        h("span", { class: "num right" }, amountOf(x.worth), x.price ? h("small", { class: x.worth < x.cost ? "bad" : "good" }, change(x.worth - x.cost, x.cost)) : h("small", {}, "what you paid"))))),
    h("p", { class: "quiet" }, `${times.length ? `Prices of ${shortDay(times.at(-1))}. ` : "No prices yet. "}Update prices on your PC brings new ones. Exports reach to ${Object.entries(p.last).sort().map(([b, d]) => `${shortDay(d)} (${b})`).join(", ")}.`),
    p.skipped > 0 && h("p", { class: "quiet" }, `Lines not understood and missing here: ${p.skipped}`),
    lines.length > 0 && h("div", { class: "card" }, h("h2", {}, "My trades"), lines.map(({ trade: t, state }) => h("button", {
      class: "row", onclick: () => { if (state === "counted") { trade = oldTrade(t); show("trade"); } else removeTrade(t); },
    }, h("span", {}, t.name, h("small", {}, [shortDay(t.date), t.plan ? "Savings plan" : TRADES[t.type], t.broker,
      { "in-export": "in the export now", "not-in-export": "not found in the export, not counted", "no-export": "not counted, no export" }[state]].filter(Boolean).join(" · "))),
      h("span", { class: "num" }, amountOf(t.amount)), h("span", { class: "quiet", "aria-hidden": "true" }, state === "counted" ? "›" : "Delete")))),
    back,
  ];
}

const newTrade = () => {
  const brokers = Object.keys(portfolio().last).sort();
  return { type: "Buy", broker: brokers.includes("Scalable") ? "Scalable" : brokers[0], isin: "", other: false, otherIsin: "", otherName: "", date: today(), shares: "", amount: "", tax: "", plan: false };
};
const oldTrade = t => {
  const known = portfolio().holdings.some(x => x.isin === t.isin), local = s => String(s).replace(".", (1.5).toLocaleString()[1]);
  return { ...newTrade(), old: t, type: t.type, broker: t.broker, isin: known ? t.isin : "", other: !known, otherIsin: t.isin, otherName: t.name, date: t.date,
    shares: local(t.record.shares), amount: t.amount.toFixed(2), tax: t.tax ? t.tax.toFixed(2) : "", plan: t.plan };
};

async function removeTrade(t) {
  const saved = portfolio().lines.map(l => l.trade).filter(x => x.id !== t.id);
  if (invest.portfolio(meta.investments, saved).oversold) return toast("First delete the sale of these shares.");
  const before = await putRecord(`own|${t.id}`, null);
  trade = null;
  show("investments");
  toast("Deleted", "Undo", guard(async () => { await putRecord(`own|${t.id}`, before); render(); }));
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
    hint.textContent = f.type === "Dividend" ? "" : [f.estimated && "The shares are only an estimate. Please correct them.",
      shares && cents && `That is ${amountOf((cents + taxOf(f)) / 100 / shares)} per share.`, price && `Last known price: ${amountOf(price.value)} on ${shortDay(price.time)}.`,
      f.type === "Sell" && f.isin && `You hold ${sharesText(heldShares(f))} shares.`].filter(Boolean).join(" ");
  };
  const text = (label, name, props = {}) => h("label", {}, h("span", {}, label), h("input", { id: "t-" + name, value: f[name], autocomplete: "off", ...props,
    oninput: e => { f[name] = e.target.value; if (name === "shares") f.estimated = false; preview(); } }));
  const view = [
    h("h1", {}, f.old ? "Change trade" : "New trade"),
    plans.length > 0 && h("div", { class: "chips" }, plans.map(d => h("button", { onclick: () => {
      trade = { ...newTrade(), broker: d.broker, isin: d.isin, date: d.due > today() ? today() : d.due, amount: d.amount.toFixed(2), plan: true, estimated: true,
        shares: d.price ? (d.amount / d.price).toFixed(6).replace(".", (1.5).toLocaleString()[1]) : "" };
      render();
    } }, `${d.name}, ${amountOf(d.amount)}, due about ${shortDay(d.due)}`))),
    h("div", { class: "segments" }, Object.entries(TRADES).map(([t, label]) => h("button", { "aria-pressed": f.type === t, onclick: () => { f.type = t; if (t === "Sell") f.other = false; render(); } }, label))),
    h("div", { class: "card" },
      h("label", {}, h("span", {}, "Broker"), h("select", { id: "t-broker", onchange: e => { f.broker = e.target.value; render(); } }, Object.keys(p.last).sort().map(b => h("option", { value: b, selected: b === f.broker }, b)))),
      h("label", {}, h("span", {}, "Security"), h("select", { id: "t-isin", onchange: e => { f.other = e.target.value === "\n"; f.isin = f.other ? "" : e.target.value; render(); } },
        h("option", { value: "", selected: !f.isin && !f.other }, "–"), [...known].sort((a, b) => a[1].localeCompare(b[1])).map(([isin, name]) => h("option", { value: isin, selected: isin === f.isin }, name)),
        f.type !== "Sell" && h("option", { value: "\n", selected: f.other }, "＋ Another security…"))),
      f.other && [text("ISIN", "otherIsin", { autocapitalize: "characters", placeholder: "DE0007164600" }), text("Name", "otherName")],
      text("Date", "date", { type: "date" }),
      f.type !== "Dividend" && text("Shares", "shares", { inputMode: "decimal" }),
      text(f.type === "Buy" ? "Total paid" : "Received", "amount", { inputMode: "decimal", placeholder: "0,00" }),
      f.type === "Sell" && text("Tax withheld", "tax", { inputMode: "decimal", placeholder: "optional" }),
      f.type === "Buy" && h("label", { class: "check" }, h("span", {}, "Savings plan, collected from my bank account"), h("input", { type: "checkbox", id: "t-plan", checked: f.plan, onchange: e => { f.plan = e.target.checked; } }))),
    hint,
    h("button", { class: "primary", id: "t-save", onclick: guard(saveTrade) }, "Save"),
    h("button", { class: "wide", onclick: () => { trade = null; show("investments"); } }, "Cancel"),
    f.old && h("button", { class: "wide link bad", onclick: guard(() => removeTrade(f.old)) }, "Delete trade"),
  ];
  preview();
  return view;
}

const taxOf = f => (f.type === "Sell" ? core.parseAmount(f.tax) ?? 0 : 0);

async function saveTrade() {
  const f = trade, p = portfolio(), until = p.last[f.broker].slice(0, 10), isin = f.other ? f.otherIsin.replace(/\s/g, "").toUpperCase() : f.isin;
  const name = f.other ? f.otherName.trim() : p.holdings.find(x => x.isin === isin)?.name, shares = f.type === "Dividend" ? "0" : invest.parseShares(f.shares), cents = core.parseAmount(f.amount);
  const problem = !isin && !f.other ? "Choose a security" : !invest.isIsin(isin) ? "Please check the ISIN for typing mistakes" : !name ? "Enter a name"
    : !/^\d{4}-\d\d-\d\d$/.test(f.date) ? "Choose a date" : f.date > today() ? "The date is in the future" : f.date < until ? `Your ${f.broker} export already covers this day, up to ${shortDay(until)}`
    : !shares ? "Enter the number of shares, such as 10 or 1,554533" : !cents ? "Enter the amount, such as 125,00" : f.type === "Sell" && f.tax.trim() && core.parseAmount(f.tax) === null ? "Enter the tax as an amount, or leave it empty"
    : f.type === "Sell" && Number(shares) > heldShares(f) + 0.0000005 ? `You hold only ${sharesText(heldShares(f))} shares there` : null;
  if (problem) return toast(problem);
  const t = { broker: f.broker, date: f.date, type: f.type, isin, name, shares, cents, taxCents: taxOf(f), plan: f.type === "Buy" && f.plan,
    known: f.old?.broker === f.broker ? f.old.known : p.last[f.broker], entered: f.old?.entered ?? `${today()}T${new Date().toTimeString().slice(0, 8)}` };
  const id = f.old?.id ?? crypto.randomUUID(), record = invest.record(t), each = (cents + t.taxCents) / 100 / Number(shares), last = p.prices[isin]?.value;
  const typed = { ...t, id, shares: Number(shares), amount: cents / 100, tax: t.taxCents / 100 };
  if (invest.portfolio(meta.investments, [...p.lines.map(l => l.trade).filter(x => x.id !== id), typed]).oversold) return toast("That does not fit: more shares would be sold than you held at that time");
  const same = p.moves.find(m => m.own !== id && invest.matches(typed, m));
  const doubts = [f.estimated && "The number of shares is still the estimate.", same && `The same trade is already there on ${shortDay(same.date)}.`,
    f.type !== "Dividend" && last && (each / last < 0.6 || each / last > 1.7) && `${amountOf(each)} per share is far from the last known price.`].filter(Boolean);
  const key = JSON.stringify([record, doubts]);
  if (doubts.length && f.confirmed !== key) { f.confirmed = key; return toast(`${doubts.join(" ")} If it is right, tap Save again.`); }
  $("t-save").disabled = true; // a double tap must not save twice
  let before;
  try { before = await putRecord(`own|${id}`, record); } catch (e) { $("t-save").disabled = false; throw e; }
  trade = null;
  show("investments");
  toast("Trade saved", "Undo", guard(async () => { await putRecord(`own|${id}`, before ?? null); trade = null; show("investments"); }));
}

// ---- backup ----

const filePicker = (label, run, cls = "wide") => {
  const input = h("input", { type: "file", hidden: true, onchange: guard(async () => { const file = input.files[0]; input.value = ""; if (file) await run(file); }) });
  return h("div", {}, input, h("button", { class: cls, onclick: () => input.click() }, label));
};
const importer = cls => filePicker("Import AndroMoney CSV", importCsv, cls);
const GUIDE = "https://github.com/holkwen/moneyapp/blob/main/GUIDE.md";
const guideLink = () => h("p", { class: "quiet" }, h("a", { href: GUIDE, target: "_blank", rel: "noopener noreferrer" }, "Getting started: a short guide"));
const currencyName = code => { try { return `${code} – ${new Intl.DisplayNames("en", { type: "currency" }).of(code)}`; } catch { return code; } };

function welcome() {
  const used = entries.length > 0 || Object.keys(meta.deleted).length > 0, proposal = used ? meta.currency : core.currencyFor(navigator.language);
  const currency = h("select", { id: "currency", disabled: used }, [...new Set([...core.CURRENCIES, proposal])].map(c => h("option", { value: c, selected: c === proposal }, currencyName(c))));
  const name = h("input", { placeholder: "Such as Checking or Cash", id: "account-name", autocomplete: "off" }), start = h("input", { placeholder: "0,00", inputMode: "decimal", id: "account-start", autocomplete: "off" });
  const starter = h("input", { type: "checkbox", id: "starter", checked: true }), hasCategories = Object.keys(meta.categories).length > 0;
  const begin = guard(async () => {
    const account = name.value.trim(), text = start.value.trim(), cents = text ? core.parseAmount(text) : 0;
    if (!account) return toast("Enter a name for the account");
    if (cents === null) return toast("Enter the balance as a number, such as 12,50");
    if (!accounts().length) {
      await serial(() => setMeta({ currency: currency.value, categories: !hasCategories && starter.checked ? { ...core.STARTER } : meta.categories }));
      await put({ id: crypto.randomUUID(), n: nextNumber(), opening: true, date: "", time: "", cents, category: "", subcategory: "", from: "", to: account, note: "" });
    }
    form = null;
    show("add");
    toast("Ready. Enter your first expense.");
  });
  return [h("h1", {}, "Welcome"),
    h("div", { class: "card" }, h("p", {}, "A personal expense tracker. You enter expenses and income by hand; they stay on this device unless you save a file or turn on sync to your own Google Drive."),
      h("p", { class: "quiet" }, "This is a private, open-source project, not a bank or payment service. It never asks for bank details."), guideLink()),
    // only Safari on iPhone and iPad has this property; it is true in the home screen app
    navigator.standalone === false && h("div", { class: "card warn" }, h("p", {}, "First add this page to your home screen: tap Share, then “Add to Home Screen”, and open the app from there."),
      h("p", { class: "quiet" }, "The home screen app keeps its own data, so what you enter here in Safari would not appear there.")),
    h("div", { class: "card" }, h("h2", {}, "Start with your first account"),
      h("label", {}, h("span", {}, "Currency"), currency), h("label", {}, h("span", {}, "Account"), name), h("label", {}, h("span", {}, "Balance now"), start),
      !hasCategories && h("label", { class: "check" }, h("span", {}, "Add common categories"), starter),
      !used && h("p", { class: "quiet" }, "The currency cannot be changed later. You can add more accounts and categories at any time."),
      h("button", { class: "primary", onclick: begin }, "Start")),
    h("div", { class: "card" }, h("h2", {}, "Already have data?"), filePicker("Restore a backup", openBackup), importer()), aboutLink()];
}

async function importCsv(file) {
  const { entries: imported, currency, skipped } = core.fromAndroMoney(await file.text());
  if (entries.length && !confirm(`Replace the ${entries.length} entries in this app with ${imported.length} from the file? Anything entered only here will be lost.`)) return;
  await serial(() => setAll(core.replacement(data(), { schema: 1, currency, entries: imported, deleted: {} }), { changes: imported.length }));
  changed();
  show("accounts");
  toast(`Imported ${imported.length} entries${skipped ? `, skipped ${skipped} unreadable rows` : ""}. Check what counts as a refund or investment.`, "Categories", () => show("categories"));
}

function backupView() {
  if (opened) return openedView();
  const last = meta.lastBackup ? new Date(meta.lastBackup).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "never";
  return [
    h("h1", {}, "Backup"),
    updateCard(),
    meta.key ? h("div", { class: "card" },
      h("p", {}, `Last saved: ${last}`),
      h("p", { class: meta.changes ? "bad" : "good" }, meta.changes ? `Changes not saved to the file: ${meta.changes.toLocaleString()}` : "Everything is saved"),
      meta.remote && h("p", { class: syncError ? "bad" : "quiet" }, syncError || "Automatic sync with Google Drive is on."),
      meta.remote && copies > 1 && h("p", { class: "bad" }, `Your Drive has ${copies} files named ${FILE}. The newest one is used; please delete the others.`),
      meta.remote && h("button", { class: "primary", onclick: guard(async ev => {
        ev.target.disabled = true;
        try { const n = await remoteSync(); toast(n ? `Changes from other devices: ${n}` : "In sync"); } finally { render(); }
      }) }, "Sync now"),
      !meta.tested && h("p", { class: "quiet" }, "Not tested yet. After saving, use “Check or merge a file” once to be sure the file and your password work."),
      meta.remote ? h("button", { class: "wide", onclick: guard(saveCopy) }, "Save a copy")
      : phone() ? [h("button", { class: "primary", onclick: guard(saveCopy) }, "Save file"),
        h("p", { class: "quiet" }, `Choose “Save to Files”, your Google Drive folder, and Replace. If you used another device since, merge ${FILE} below first.`)]
      : canLink() ? [meta.file ? h("button", { class: "primary", onclick: guard(async () => { const n = await sync(); render(); toast(n ? `Changes from other devices: ${n}` : "In sync"); }) }, `Sync with ${meta.file.name}`)
        : h("p", { class: "quiet" }, `Keep this app connected to one ${FILE} in your Google Drive folder.`),
        h("button", { class: "wide", onclick: guard(() => link(false)) }, meta.file ? "Connect a different file" : "Connect an existing file"),
        !meta.file && h("button", { class: "wide", onclick: guard(() => link(true)) }, "Create a new file"),
        h("button", { class: "wide link", onclick: guard(saveCopy) }, "Download a copy")]
      : h("button", { class: "primary", onclick: guard(saveCopy) }, "Download file"),
      filePicker("Check or merge a file", openBackup)) : passwordCard(),
    meta.key && remoteCard(),
    accounts().length > 0 && h("div", { class: "card" }, h("button", { class: "row", onclick: () => show("categories") },
      h("span", {}, "Categories", h("small", {}, "What counts as an expense, refund or investment")), h("span", { class: "quiet", "aria-hidden": "true" }, "›")),
    Object.keys(meta.categories).length > 0 && h("label", {}, h("span", {}, "Category names"), h("select", {
      id: "language", onchange: guard(async e => { const language = e.target.value; await serial(() => setMeta({ language })); render(); }),
    }, core.LANGUAGES.map(([code, name]) => h("option", { value: code, selected: code === meta.language }, name))))),
    h("div", { class: "card" }, h("h2", {}, "Bring in data"), !meta.key && filePicker("Restore a backup", openBackup), importer()),
    meta.key && h("details", { class: "card" }, h("summary", {}, "Change backup password"), h("p", { class: "quiet" }, "Older backups still need the old password."), passwordForm()),
    aboutLink(),
  ];
}

function remoteCard() {
  if (meta.remote) return h("details", { class: "card" }, h("summary", {}, "Automatic sync"),
    h("p", { class: "quiet" }, "On opening and after every change, this app syncs with the script in your Google account."),
    h("button", { class: "wide", onclick: guard(async () => { clearTimeout(timer); await running?.catch(() => {}); await setMeta({ remote: null }); syncError = ""; render(); toast("Automatic sync is off on this device"); }) }, "Turn off on this device"));
  const address = h("input", { type: "url", id: "sync-address", placeholder: "https://script.google.com/…/exec", autocomplete: "off", "aria-label": "Sync address" });
  const secret = h("input", { type: "password", id: "sync-key", placeholder: "Access key", autocomplete: "off", "aria-label": "Access key" });
  return h("details", { class: "card" }, h("summary", {}, "Automatic sync"),
    h("p", { class: "quiet" }, "Paste the address of the script in your Google account and its access key. How to set it up is described in the project's sync folder."),
    h("form", { onsubmit: guard(async ev => {
      ev.preventDefault();
      const url = address.value.trim();
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return toast("That is not a script address. It starts with https://script.google.com/macros/s/ and ends in /exec.");
      if (secret.value.trim().length < 20) return toast("Enter the access key from the script properties");
      const button = ev.target.querySelector("button");
      button.disabled = true;
      button.textContent = "Connecting…";
      try { const n = await remoteSync(url, secret.value.trim()); toast(n ? `Connected. Changes from other devices: ${n}` : "Connected"); } finally { if (meta.remote) syncError &&= ""; render(); }
    }) }, address, secret, h("button", { class: "wide" }, "Connect")));
}

const passwordCard = () => h("div", { class: "card" }, h("h2", {}, "Choose a backup password"),
  h("p", { class: "quiet" }, "Backups are encrypted with it. Generate a long one in your password manager and keep it there: without it, nobody can open the backups."),
  h("p", { class: "quiet" }, "Invent a new one. Never enter the password of your bank, Google or any other account here."), passwordForm());

function passwordForm() {
  const one = h("input", { type: "password", autocomplete: "new-password", id: "password" }), two = h("input", { type: "password", autocomplete: "new-password", id: "password2" });
  return h("form", {
    onsubmit: guard(async ev => {
      ev.preventDefault();
      if (one.value.length < 12) return toast("Use at least 12 characters");
      if (one.value !== two.value) return toast("The two passwords are different");
      const key = await core.deriveKey(one.value);
      await setMeta({ key, tested: false, changes: Math.max(1, meta.changes) });
      render();
      toast("Password set. Now save the file.");
    }),
  }, h("label", {}, h("span", {}, "Password"), one), h("label", {}, h("span", {}, "Repeat"), two), h("button", { class: "wide" }, "Set password"));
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
    catch (e) { if (e.name === "AbortError") return toast("Saving cancelled"); throw e; }
  } else {
    const url = URL.createObjectURL(file);
    h("a", { href: url, download: FILE }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  await setMeta({ lastBackup: now.toISOString(), changes: Math.max(0, meta.changes - included) });
  render();
  toast(share ? "File shared" : "Saved to your downloads");
}

/** Desktop browsers: stay connected to one file, for example in the Google Drive folder. */
async function link(create) {
  let file;
  // The "create" dialog empties a file that already exists, so existing files have their own button.
  try { file = create ? await showSaveFilePicker({ ...PICKER, suggestedName: FILE }) : (await showOpenFilePicker(PICKER))[0]; }
  catch (e) { if (e.name === "AbortError") return; throw e; }
  await sync(file);
  render();
  toast(`Connected to ${file.name}`);
}

/** Merges the connected file into the app, then writes the result back if the file lacks anything. */
const sync = (file = meta.file) => serial(async () => {
  if (await file.requestPermission({ mode: "readwrite" }) !== "granted") throw new Error("The browser was not allowed to use the file.");
  const text = await (await file.getFile()).text(), mine = data();
  let all = mine, theirs = null;
  if (text) {
    const header = core.readHeader(text); // refuses to touch a file that is not ours
    if (header.salt !== meta.key.salt || header.iterations !== meta.key.iterations)
      throw new Error("That file was saved with another password. Use “Check or merge a file” first.");
    theirs = await core.decryptBackup(header, meta.key);
    all = core.merge(mine, theirs);
  }
  const now = new Date();
  if (!theirs || core.differences(all, theirs)) {
    const next = await core.encryptBackup(all, meta.key, now), out = await file.createWritable();
    await out.write(next);
    await out.close();
    if (await (await file.getFile()).text() !== next) throw new Error("The file was not saved correctly. Please try again.");
  }
  const arrived = core.differences(all, mine);
  const change = { file, changes: 0, lastBackup: now.toISOString(), tested: meta.tested || !!theirs };
  if (arrived) await setAll(all, change, true); else await setMeta(change);
  return arrived;
});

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
  } catch { throw new Error("Google Drive could not be reached. Your entries are safe on this device and will be sent later."); }
  try { reply = JSON.parse(reply); } catch { reply = null; }
  if (reply?.error) throw new Error(`Google Drive: ${reply.error}`);
  if (typeof reply?.hash !== "string") throw new Error("The sync address gave an unexpected answer. Check that the script is deployed with access for “Anyone”.");
  return reply;
}

/** Merges Drive's version into the app and saves ours if it lacks anything. Entries can be added while it runs. */
async function exchange(url, key) {
  let base = url === meta.remote?.url ? meta.remote.hash : "unknown", need = base !== "unknown" && meta.changes > 0, arrived = 0;
  for (let i = 0; i < 5; i++) {
    const included = meta.changes, text = need ? await core.encryptBackup(data(), meta.key) : undefined;
    const reply = await callScript(url, { key, base, text });
    const remote = { url, key, hash: reply.hash }, now = new Date().toISOString();
    base = reply.hash;
    copies = reply.copies ?? 1;
    if (reply.text === undefined) { // the file was as expected, and now holds our text if we sent one
      if (need && reply.hash !== await core.sha256(text)) throw new Error("Google Drive did not store the file correctly. It will be sent again.");
      await serial(() => setMeta({ remote, file: null, lastBackup: now, changes: need ? Math.max(0, meta.changes - included) : meta.changes }));
      need = meta.changes > 0;
    } else if (reply.text) { // another device saved in the meantime
      const header = core.readHeader(reply.text);
      if (header.salt !== meta.key.salt || header.iterations !== meta.key.iterations)
        throw new Error(`${FILE} on Drive was saved with another password. Open it once with “Check or merge a file”.`);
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
  throw new Error("Another device keeps saving at the same moment. It will be tried again.");
}

function remoteSync(url = meta.remote.url, key = meta.remote?.key) {
  return running ??= exchange(url, key).then(n => { syncError = ""; return n; }, e => { syncError = e.message; throw e; }).finally(() => {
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
  if (view === "add" ? arrived && !form?.amount && !form?.original : !opened && !correcting && !trade && view !== "backup") render();
  else navigation();
  if (arrived) toast(`Changes from other devices: ${arrived}`);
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
  const back = h("button", { class: "wide", onclick: () => { opened = null; render(); } }, "Close");
  if (!opened.data) {
    const password = h("input", { type: "password", autocomplete: "current-password", id: "open-password" });
    return [h("h1", {}, "Open backup"), h("div", { class: "card" }, h("p", { class: "quiet" }, opened.name), h("form", {
      onsubmit: guard(async ev => {
        ev.preventDefault();
        await unlock(await core.deriveKey(password.value, opened.backup.salt, opened.backup.iterations));
        render();
      }),
    }, h("label", {}, h("span", {}, "Password"), password), h("button", { class: "primary" }, "Open")), back)];
  }
  const { data: theirs, backup } = opened, mine = data();
  const missing = core.differences(mine, theirs), extra = core.differences(theirs, mine), same = !missing && !extra;
  const finish = async (d, text) => {
    // all devices sharing a file need the same password; a new device simply takes the file's
    const adopt = !meta.key || (meta.key.salt !== backup.salt && confirm("This file was saved with another password. Use that password in this app from now on?"));
    await serial(() => setAll(d, { changes: core.differences(d, theirs), lastBackup: backup.created, key: adopt ? opened.key : meta.key, tested: adopt || meta.tested }));
    opened = null;
    show("accounts");
    toast(text);
    changed();
  };
  if (meta.key?.salt === backup.salt && !meta.tested) guard(setMeta)({ tested: true });
  const total = [...core.balances(theirs.entries).values()].reduce((a, b) => a + b, 0);
  return [h("h1", {}, "Backup is readable"), h("div", { class: "card" },
    h("p", {}, `Made ${new Date(backup.created).toLocaleString()}`),
    h("p", {}, `${theirs.entries.length.toLocaleString()} entries, total balance ${money(total, theirs.currency)}`),
    h("p", { class: same ? "good" : "" }, same ? "Identical to the data in this app." : entries.length ? `Changes only in this file: ${extra}. Only in this app: ${missing}.` : "This app is still empty."),
    // the same entries, but a new password: without taking it over, this device could not sync any more
    same && meta.key?.salt !== backup.salt && h("button", { class: "primary", onclick: guard(() => finish(mine, "This device now uses the file's password")) }, "Use this file's password"),
    !same && h("button", {
      class: "primary", onclick: guard(() => finish(entries.length ? core.merge(mine, theirs) : theirs, entries.length ? "Merged" : "Backup restored")),
    }, entries.length ? "Merge into this app" : "Restore this backup"),
    !same && entries.length > 0 && h("button", {
      class: "wide link bad", onclick: guard(async () => {
        if (confirm(`Go back to this file? Its ${theirs.entries.length} entries replace the ${entries.length} in this app, and later changes are lost on your other devices too.`))
          await finish(core.replacement(mine, theirs), "Replaced");
      }),
    }, "Replace everything with this file"), back)];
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
  return [h("h1", {}, "Categories"),
    h("div", { class: "card" }, h("p", { class: "quiet" }, "The group decides what entries count as, including past ones. Refunds reduce expenses. Investments are shown separately. Corrections change only the balance."),
      h("p", { class: "quiet" }, "If it is not set, money spent is an expense and money received is income. To add a category, choose “New…” while entering something.")),
    h("div", { class: "card" }, keys.map(k => {
      const hidden = !!meta.categories[k]?.hidden, name = names().category(k), group = core.groupOf(k, meta.categories);
      return h("div", { class: "category" + (hidden ? " hidden-one" : "") }, h("span", {}, name),
        h("select", { "aria-label": `Group of ${name}`, onchange: guard(async e => { await setCategory(k, { group: e.target.value }); render(); }) },
          Object.entries(GROUP_NAMES).map(([g, text]) => h("option", { value: g, selected: g === group }, text))),
        h("button", { "aria-label": `${hidden ? "Show" : "Hide"} ${name}`, onclick: guard(async () => { await setCategory(k, { hidden: !hidden }); render(); }) }, hidden ? "Show" : "Hide"));
    })),
    h("p", { class: "quiet" }, "Hidden categories are no longer offered for new entries. Their past entries stay."),
    h("button", { class: "wide", onclick: () => show("backup") }, "Back")];
}

// ---- about ----

const aboutLink = () => h("button", { class: "wide link", onclick: () => show("about") }, "About and privacy");

function aboutView() {
  const version = h("p", { class: "quiet" });
  // the name of the offline copy in use, such as money-5
  globalThis.caches?.keys().then(keys => { const own = keys.filter(k => k.startsWith("money-")); if (own.length) version.textContent = `Version: ${own.join(", update waiting: ")}`; }).catch(() => {});
  const section = (title, ...texts) => h("div", { class: "card" }, h("h2", {}, title), texts.map(x => (typeof x === "string" ? h("p", {}, x) : x)));
  return [h("h1", {}, "About"),
    section("What this is", "A personal expense tracker. You enter your own expenses, income and transfers by hand, and it shows balances and monthly totals.",
      "It is a private, open-source hobby project. It is not a bank, a payment service or a shop, and not affiliated with one. It cannot move money."),
    section("Where your data goes", "Entries are stored in this browser, on this device. There is no account, no advertising and no tracking.",
      "If you save a file, it is encrypted on this device first and goes to the place you choose.",
      "If you turn on automatic sync, the same encrypted file goes to your own Google Drive, through a small script that you install in your own Google account. The app works fully without it."),
    section("Passwords", "The backup password is one you invent. It only encrypts your file, is never sent anywhere, and cannot be recovered.",
      "The access key belongs to your own sync script. The app never needs your bank details or the password of any other account, so do not enter them."),
    section("Keep in mind", "Entries in the app are protected by your device's lock, not by the backup password. Removing the app or clearing browser data can delete them, so save the file or use sync."),
    section("Source code", h("p", {}, h("a", { href: "https://github.com/holkwen/moneyapp", target: "_blank", rel: "noopener noreferrer" }, "github.com/holkwen/moneyapp")), "MIT license, without any warranty or guaranteed support.", guideLink(), version),
    h("button", { class: "wide", onclick: () => show(accounts().length ? "backup" : "add") }, "Back")];
}

// ---- updates ----

let updateReady = false;
const updateCard = () => updateReady && h("div", { class: "card warn" }, h("button", { class: "row", onclick: () => location.reload() },
  h("span", {}, "A new version of the app is ready"), "Update ›"));

async function watchForUpdates() {
  const workers = navigator.serviceWorker;
  if (!workers) return;
  const updating = !!workers.controller; // false on the very first visit, which is not an update
  workers.addEventListener("controllerchange", () => {
    if (!updating) return;
    updateReady = true;
    if (!opened && !form?.amount && !form?.original && !correcting && !trade && view !== "history" && !document.activeElement?.matches("input")) render();
  });
  const registration = await workers.register("sw.js");
  document.addEventListener("visibilitychange", () => { if (!document.hidden) registration.update().catch(() => {}); });
}

// ---- frame ----

const VIEWS = { add: ["Add", addView], history: ["History", historyView], reports: ["Reports", reportsView], accounts: ["Accounts", accountsView], backup: ["Backup", backupView], about: [null, aboutView], categories: [null, categoriesView], investments: [null, investmentsView], trade: [null, tradeView] };

function show(name, keepOpened = false) {
  if (!keepOpened) opened = null;
  correcting = null;
  if (name !== "trade") trade = null;
  if (name !== "add" && form?.original) form = null;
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
  $("nav").replaceChildren(...Object.entries(VIEWS).filter(([, [label]]) => label).map(([name, [label]]) => h("button", {
    "aria-current": view === name ? "page" : "false", onclick: () => show(name),
  }, label, name === "backup" && meta.changes > 0 && h("span", { class: "badge" }, meta.changes > 99 ? "99+" : String(meta.changes)))));
}

window.addEventListener("online", () => { if (meta.remote) autoSync(); });

// the app may stay open for days: start each new day with the right date
let shownDay = today();
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) guard(autoSync)();
  if (document.hidden || shownDay === today()) return;
  if (form && !form.original && form.date === shownDay) form.date = today();
  shownDay = today();
  render();
});

try {
  const saved = await store.open();
  entries = saved.entries;
  meta = { ...meta, ...saved.meta };
  render();
  guard(autoSync)();
  navigator.storage?.persist?.(); // asks the browser not to clear the data on its own
  watchForUpdates().catch(console.error);
} catch (e) {
  $("view").replaceChildren(h("h1", {}, "Could not open the app's data"), h("p", {}, e.message));
}
