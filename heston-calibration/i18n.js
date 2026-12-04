"use strict";

/* DE/EN switch, German by default. The choice is stored under the same key as on
   janmweber.com ("jw-lang"), so the portfolio and its project pages share one language.
   German is the HTML text; English sits in data-en (innerHTML), data-en-aria (aria-label),
   data-en-title (title) and data-en-alt (alt). heston.js listens via VI18N.onChange. */
const VI18N = (() => {
  const KEY = "jw-lang";
  const META = {
    de: "Wie gut erklärt das Heston-Modell die Volatilitätsfläche von SPY-Optionen? Kalibrierung an 1.974 Quotes mit einem validierten COS-Pricer.",
    en: "How well does the Heston model explain the volatility surface of SPY options? Calibration to 1,974 quotes with a validated COS pricer.",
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
    document.querySelectorAll("[data-en-alt]").forEach((el) => swap(el, "alt", "enAlt", "deAlt"));
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute("content", META[lang]);
    document.querySelectorAll("[data-lang]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === lang)));
    listeners.forEach((fn) => fn(lang));
  }

  document.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => apply(b.dataset.lang)));
  apply(lang);

  return { lang: () => lang, onChange: (fn) => listeners.push(fn) };
})();
