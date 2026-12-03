"use strict";

/* DE/EN switch, German by default. The choice is stored under the same key as on
   janmweber.com ("jw-lang"), so both pages stay in the same language.
   German is the HTML text; English sits in data-en (innerHTML), data-en-aria (aria-label)
   and data-en-title (title). replay.js reads RI18N.lang() and listens via RI18N.onChange. */
const RI18N = (() => {
  const KEY = "jw-lang";
  const META = {
    de: "Vergleiche einen abgesicherten und einen ungesicherten Short Call auf demselben simulierten Kurspfad.",
    en: "Compare a hedged and an unhedged short call on the same simulated price path.",
  };
  const listeners = [];
  let lang = "de";
  try { if (localStorage.getItem(KEY) === "en") lang = "en"; } catch (e) {}

  function swap(el, attr, enKey, deKey) {
    if (el.dataset[deKey] === undefined) el.dataset[deKey] = attr ? (el.getAttribute(attr) || "") : el.innerHTML;
    const value = lang === "en" ? el.dataset[enKey] : el.dataset[deKey];
    if (attr) el.setAttribute(attr, value); else el.innerHTML = value;
  }

  function apply(next) {
    lang = next === "en" ? "en" : "de";
    try { localStorage.setItem(KEY, lang); } catch (e) {}
    document.documentElement.lang = lang;
    document.querySelectorAll("[data-en]").forEach((el) => swap(el, null, "en", "de"));
    document.querySelectorAll("[data-en-aria]").forEach((el) => swap(el, "aria-label", "enAria", "deAria"));
    document.querySelectorAll("[data-en-title]").forEach((el) => swap(el, "title", "enTitle", "deTitle"));
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute("content", META[lang]);
    document.querySelectorAll("[data-lang]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === lang)));
    listeners.forEach((fn) => fn(lang));
  }

  document.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => apply(b.dataset.lang)));
  apply(lang);

  return { lang: () => lang, onChange: (fn) => listeners.push(fn) };
})();
