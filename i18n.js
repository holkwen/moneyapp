// UI localization for 18 European languages (excluding Russian).
// Translations live in locales/{code}.json, keyed by the English string.

export const LANGUAGES = [
  ["en", "English"],
  ["de", "Deutsch"],
  ["fr", "Français"],
  ["es", "Español"],
  ["it", "Italiano"],
  ["pt", "Português"],
  ["nl", "Nederlands"],
  ["pl", "Polski"],
  ["uk", "Українська"],
  ["cs", "Čeština"],
  ["sv", "Svenska"],
  ["da", "Dansk"],
  ["no", "Norsk"],
  ["fi", "Suomi"],
  ["ro", "Română"],
  ["hu", "Magyar"],
  ["el", "Ελληνικά"],
  ["tr", "Türkçe"],
];

const SUPPORTED = new Set(LANGUAGES.map(([code]) => code));
const cache = new Map([["en", {}]]);

let activeCode = "en";
let activeChoice = "";
let dict = {};

export function detect(lang = globalThis.navigator?.language ?? "en") {
  const iso = String(lang || "en").toLowerCase().split(/[-_]/)[0];
  const mapped = iso === "nb" || iso === "nn" ? "no" : iso;
  return SUPPORTED.has(mapped) ? mapped : "en";
}

export const code = () => activeCode;
export const choice = () => activeChoice;

export async function load(savedChoice = "") {
  const norm = String(savedChoice || "").trim().toLowerCase();
  activeChoice = SUPPORTED.has(norm) ? norm : "";
  const target = activeChoice || detect();
  if (!cache.has(target)) {
    try {
      const res = await fetch(`locales/${target}.json`);
      cache.set(target, res.ok ? await res.json() : {});
    } catch {
      cache.set(target, {});
    }
  }
  activeCode = target;
  dict = cache.get(target) ?? {};
  if (globalThis.document?.documentElement) document.documentElement.lang = target;
  return target;
}

export const t = en => (dict[en] ? dict[en] : en);

export const f = (en, ...args) => t(en).replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? ""));
