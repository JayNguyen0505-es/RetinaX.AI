import { useSyncExternalStore } from "react";
import vi, { patterns } from "./vi.js";

// The English text in the code is the key, so a string without a translation
// still reads correctly. i18n.test.js fails when one is missing from vi.js.
const KEY = "retinax:lang";
const listeners = new Set();
let lang = "en";
try { if (localStorage.getItem(KEY) === "vi") lang = "vi"; } catch {} // Storage may be disabled.

function apply() {
  if (typeof document !== "undefined") document.documentElement.lang = lang;
}
apply();

export const getLang = () => lang;
export const locale = () => (lang === "vi" ? "vi-VN" : "en-GB");

// Vietnamese writes a decimal comma: 0,872.
export const decimal = (value, digits) => {
  const text = value.toFixed(digits);
  return lang === "vi" ? text.replace(".", ",") : text;
};

export function setLang(next) {
  lang = next === "vi" ? "vi" : "en";
  try { localStorage.setItem(KEY, lang); } catch {}
  apply();
  listeners.forEach((f) => f());
}

function subscribe(f) {
  listeners.add(f);
  return () => listeners.delete(f);
}
// App calls this once; everything below it renders again on a change.
export const useLang = () => useSyncExternalStore(subscribe, getLang);

const fill = (text, vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (whole, name) => vars[name] ?? whole) : text;

export const t = (text, vars) => fill((lang === "vi" && vi[text]) || text, vars);

// Vietnamese has no plural form, so both keys may share one translation.
export const tn = (n, one, many, vars) => t(n === 1 ? one : many, { n, ...vars });

// Messages that arrive as finished sentences: errors from the server and
// notices stored in state. Known ones are translated, the rest shown as sent.
export function tm(message) {
  if (lang !== "vi" || typeof message !== "string") return message;
  if (vi[message]) return vi[message];
  for (const [pattern, build] of patterns) {
    const found = message.match(pattern);
    if (found) return build(...found.slice(1).map((part) => vi[part] || part));
  }
  return message;
}
