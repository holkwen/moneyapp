// Data rules and the encrypted backup format. No browser UI here, so Node can test it.
// An entry: { id, n, date: "YYYY-MM-DD", time: "HH:MM" | "", cents, category, subcategory, from, to, note, modified }
// Money leaves `from` and arrives in `to`. Both set = transfer. Opening balances also have opening: true.

export const REFUND = "Возврат", INVESTMENT = "Инвестиции";
export const ITERATIONS = 600_000;
const FORMAT = "moneyapp-backup";

// ---- rules (the Windows viewer uses the same ones) ----

export function kindOf(e) {
  if (e.opening) return "opening";
  if (e.from && e.to) return "transfer";
  if (e.from) return e.category === INVESTMENT ? "investment" : "expense";
  return e.category === REFUND ? "refund" : "income";
}

export function balances(entries) {
  const result = new Map();
  for (const e of entries) {
    if (e.from) result.set(e.from, (result.get(e.from) ?? 0) - e.cents);
    if (e.to) result.set(e.to, (result.get(e.to) ?? 0) + e.cents);
  }
  return result;
}

/**
 * The account's opening balance, changed so that its balance now is `target` cents. Income and expenses stay as they are.
 * Returns the fields to save; `id` and `n` are missing if the account has no opening balance yet.
 */
export function openingFor(entries, account, target) {
  const old = entries.find(e => e.opening && (e.from === account || e.to === account));
  const start = (old ? (old.to === account ? old.cents : -old.cents) : 0) + target - (balances(entries).get(account) ?? 0);
  return { date: "", time: "", category: "", subcategory: "", note: "", ...old, opening: true, cents: Math.abs(start), from: start < 0 ? account : "", to: start < 0 ? "" : account };
}

/** Totals for dates starting with the prefix, such as "2026-12". Refunds reduce expenses. */
export function totals(entries, prefix = "") {
  const t = { income: 0, expense: 0, investment: 0 };
  for (const e of entries) {
    if (e.opening || !e.date.startsWith(prefix)) continue;
    const kind = kindOf(e);
    if (kind === "refund") t.expense -= e.cents;
    else if (kind in t) t[kind] += e.cents;
  }
  return t;
}

/** Expenses by category for dates starting with the prefix, refunds deducted, largest first. */
export function spending(entries, prefix, category) {
  const groups = new Map();
  for (const e of entries) {
    if (e.opening || !e.date.startsWith(prefix)) continue;
    const kind = kindOf(e), key = category === undefined ? e.category : e.subcategory;
    if ((kind !== "expense" && kind !== "refund") || (category !== undefined && e.category !== category)) continue;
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

/** Accepts 12,50  12.50  1.234,56  1,234.56. Returns whole cents, or null if it is not a clear amount. */
export function parseAmount(text) {
  const s = text.replace(/[\s'€]/g, "");
  let m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(s);
  if (!m) {
    m = /^(\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(s) ?? /^(\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(s);
    if (!m) return null;
  }
  const cents = Number(m[1].replace(/[.,]/g, "")) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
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
// Data is { schema, currency, entries, deleted }, where deleted maps an entry id to the time it was deleted.

/** The current time, but always later than the change it replaces, even if this device's clock is behind. */
export function stamp(previous = "") {
  const now = new Date().toISOString();
  return now > previous ? now : new Date(Date.parse(previous) + 1).toISOString();
}

const canonical = e => JSON.stringify([e.id, e.n, !!e.opening, e.date, e.time, e.cents, e.category, e.subcategory, e.from, e.to, e.note, e.modified]);

/** Keeps the latest version of every entry. The result does not depend on the order of a and b. */
export function merge(a, b) {
  if (a.currency !== b.currency) throw new Error("The two files use different currencies.");
  const deleted = { ...a.deleted }, byId = new Map(a.entries.map(e => [e.id, e]));
  for (const [id, time] of Object.entries(b.deleted)) if (!(deleted[id] >= time)) deleted[id] = time;
  for (const e of b.entries) {
    const old = byId.get(e.id);
    if (!old || e.modified > old.modified || (e.modified === old.modified && canonical(e) > canonical(old))) byId.set(e.id, e);
  }
  const entries = [...byId.values()].filter(e => !(deleted[e.id] >= e.modified));
  for (const e of entries) delete deleted[e.id];
  return { schema: 1, currency: a.currency, entries, deleted };
}

/** How many entries or deletions in `data` are missing from `file` or different there. */
export function differences(data, file) {
  const known = new Map(file.entries.map(e => [e.id, canonical(e)]));
  return data.entries.filter(e => known.get(e.id) !== canonical(e)).length
    + Object.keys(data.deleted).filter(id => data.deleted[id] !== file.deleted[id]).length;
}

/** Makes `next` win over `current` in every later merge, including what it no longer contains. */
export function replacement(current, next) {
  if (!current.entries.length) return next;
  const latest = [...current.entries, ...next.entries].reduce((m, e) => (e.modified > m ? e.modified : m), ""), now = stamp(latest);
  const keep = new Set(next.entries.map(e => e.id));
  const gone = [...current.entries.map(e => e.id), ...Object.keys(current.deleted)].filter(id => !keep.has(id));
  return { ...next, entries: next.entries.map(e => ({ ...e, modified: now })), deleted: { ...next.deleted, ...Object.fromEntries(gone.map(id => [id, now])) } };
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

/** Slow on purpose. The resulting key can be stored by the browser but never read out again. */
export async function deriveKey(password, salt = toBase64(crypto.getRandomValues(new Uint8Array(16))), iterations = ITERATIONS) {
  const base = await crypto.subtle.importKey("raw", utf8.encode(password.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: fromBase64(salt), iterations },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  return { key, salt, iterations };
}

export async function encryptBackup(data, { key, salt, iterations }, created = new Date()) {
  const iv = crypto.getRandomValues(new Uint8Array(12)); // must be new for every backup
  const backup = { format: FORMAT, version: 1, created: created.toISOString(), iterations, salt, iv: toBase64(iv) };
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: headerOf(backup) }, key, utf8.encode(JSON.stringify(data)));
  return JSON.stringify({ ...backup, data: toBase64(new Uint8Array(sealed)) });
}

export function readHeader(text) {
  let b;
  try { b = JSON.parse(text); } catch { /* reported below */ }
  if (b?.format !== FORMAT) throw new Error("This is not a backup from this app.");
  if (b.version !== 1) throw new Error("This backup was made by a newer version of the app.");
  if (!Number.isInteger(b.iterations) || b.iterations < 100_000 || b.iterations > 10_000_000) throw new Error("The backup header is damaged.");
  return b;
}

/** Throws if the password is wrong or anything in the file was changed. */
export async function decryptBackup(backup, { key }) {
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(backup.iv), additionalData: headerOf(backup) }, key, fromBase64(backup.data));
  } catch { throw new Error("Wrong password, or the file is damaged."); }
  const data = JSON.parse(new TextDecoder().decode(plain));
  checkData(data);
  return data;
}

export function checkData(data) {
  const text = x => typeof x === "string";
  const ok = data?.schema === 1 && text(data.currency) && Array.isArray(data.entries)
    && new Set(data.entries.map(e => e.id)).size === data.entries.length
    && data.entries.every(e => text(e.id) && e.id && Number.isSafeInteger(e.n) && Number.isSafeInteger(e.cents) && e.cents >= 0
      && (e.opening ? e.date === "" : /^\d{4}-\d\d-\d\d$/.test(e.date)) && /^(\d\d:\d\d)?$/.test(e.time)
      && [e.category, e.subcategory, e.from, e.to, e.note, e.modified].every(text) && (e.from || e.to))
    && data.deleted !== null && typeof data.deleted === "object" && Object.values(data.deleted).every(text);
  if (!ok) throw new Error("The backup opened, but its contents are not valid.");
}
