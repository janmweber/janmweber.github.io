"use strict";

/* Interactive forecast chart and loss table for the volatility-forecast page.
   Data: data/forecasts.json, exported from the backtest by scripts/export_volatility_forecast.py.
   Values are annualized volatility in percent, 100 * sqrt(252 * mean daily variance),
   forecast and later realization both placed at the forecast date (as in the project's report).
   A realization is null while the following trading days are not yet all observed. */
(() => {
  const DATA_URL = "data/forecasts.json";
  const lang = () => (typeof VI18N !== "undefined" ? VI18N.lang() : "de");
  const $ = (id) => document.getElementById(id);

  const COLORS = {
    realized: "#e9e7d2",
    naive: "#7d7787",
    ewma: "#5fa3a0",
    garch: "#6f95c4",
    gjr_garch: "#7fb08f",
    har: "#b8a6df",
    harx: "#d39b6a",
    lgbm: "#e07a8f",
  };
  const DEFAULT_ON = new Set(["realized", "garch", "har", "lgbm"]);

  const TEXT = {
    de: {
      realized: "Realisiert",
      realizedLong: (h) => (h === 1 ? "Realisiert (nächster Handelstag)" : `Realisiert (nächste ${h} Handelstage)`),
      pending: "noch offen",
      originDate: "Prognosedatum",
      tipNote: (h) => `Prognose vom Prognosedatum. Die Realisierung ist die danach über ${h === 1 ? "den nächsten Handelstag" : `die nächsten ${h} Handelstage`} gemessene Volatilität und steht beim selben Datum.`,
      stand: (m, h) => `Datenstand: Prognosen vom ${fmtDate(m.first_origin)} bis ${fmtDate(m.last_origin)}. Letzte vollständige Realisierung bei ${h === 1 ? "1 Tag" : h + " Tagen"}: ${fmtDate(m.last_complete_realization[String(h)])}; spätere Realisierungen sind noch offen und bleiben leer.`,
      error: (cause) => `Chart und Tabelle konnten nicht geladen werden (${cause}). Die Grafiken unten stammen direkt aus dem Report.`,
      bench: "Benchmark",
    },
    en: {
      realized: "Realized",
      realizedLong: (h) => (h === 1 ? "Realized (next trading day)" : `Realized (next ${h} trading days)`),
      pending: "pending",
      originDate: "Forecast date",
      tipNote: (h) => `Forecast made on the forecast date. The realization is the volatility measured over the following ${h === 1 ? "trading day" : `${h} trading days`} and is shown at the same date.`,
      stand: (m, h) => `Data as of: forecasts from ${fmtDate(m.first_origin)} to ${fmtDate(m.last_origin)}. Last complete realization at ${h === 1 ? "1 day" : h + " days"}: ${fmtDate(m.last_complete_realization[String(h)])}; later realizations are still pending and left empty.`,
      error: (cause) => `The chart and table could not be loaded (${cause}). The figures below come straight from the report.`,
      bench: "Benchmark",
    },
  };
  const t = (key, ...args) => {
    const v = TEXT[lang()][key];
    return typeof v === "function" ? v(...args) : v;
  };
  const locale = () => (lang() === "en" ? "en-GB" : "de-DE");
  function fmtDate(iso, opts = { day: "2-digit", month: "2-digit", year: "numeric" }) {
    const [y, m, d] = iso.split("-").map(Number);
    const o = lang() === "en" ? { day: "numeric", month: "short", year: "numeric" } : opts;
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale(), { ...o, timeZone: "UTC" });
  }
  const fmtNum = (v, digits) => v.toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });

  let data = null;
  let state = { h: 1, period: "all", on: new Set(DEFAULT_ON), hover: null };
  const canvas = $("vol-chart");
  const tip = $("tip");
  let geo = null;

  /* ---------------- table ---------------- */
  function cell(v) {
    if (v >= 1000) {
      const e = Math.floor(Math.log10(v));
      return `${fmtNum(v / 10 ** e, 2)} × 10<sup>${e}</sup>*`;
    }
    return fmtNum(v, 3);
  }
  function renderTable() {
    const body = document.querySelector("#rel-table tbody");
    const hs = data.meta.horizons.map(String);
    const cols = [];
    hs.forEach((h) => cols.push([h, "qlike_relative"], [h, "mse_relative"]));
    const best = cols.map(([h, k]) => Math.min(...data.meta.models.map((m) => data.metrics[h].models[m.key][k])));
    body.innerHTML = data.meta.models.map((m) => {
      const cls = m.key === data.meta.benchmark ? "is-bench" : m.key === "lgbm" ? "is-focus" : "";
      const tds = cols.map(([h, k], i) => {
        const v = data.metrics[h].models[m.key][k];
        return `<td${v === best[i] ? ' class="best"' : ""}>${cell(v)}</td>`;
      }).join("");
      const tag = m.key === data.meta.benchmark ? ` <span class="bench-tag">${t("bench")}</span>` : "";
      return `<tr class="${cls}"><th scope="row"><i class="sw" style="--c:${COLORS[m.key]}"></i>${m.label}${tag}</th>${tds}</tr>`;
    }).join("");
  }

  /* ---------------- controls ---------------- */
  function renderToggles() {
    const box = $("series");
    const items = [{ key: "realized", label: t("realized") }, ...data.meta.models];
    box.innerHTML = items.map((m) =>
      `<button type="button" class="tog${m.key === "realized" ? " tog-real" : ""}" data-s="${m.key}" aria-pressed="${state.on.has(m.key)}"><i class="sw" style="--c:${COLORS[m.key]}"></i>${m.label}</button>`).join("");
  }
  function pressGroup(groupId, attr, value) {
    $(groupId).querySelectorAll(`[${attr}]`).forEach((b) => b.setAttribute("aria-pressed", String(b.getAttribute(attr) === String(value))));
  }
  function renderStand() {
    $("stand").textContent = t("stand", data.meta, state.h);
  }

  /* ---------------- chart ---------------- */
  function range() {
    if (state.period === "all") return [0, data.dates.length - 1];
    let a = -1, b = -1;
    data.dates.forEach((d, i) => { if (d.startsWith(state.period)) { if (a < 0) a = i; b = i; } });
    return [a, b];
  }
  const time = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));

  function niceStep(span) {
    const raw = span / 5, mag = 10 ** Math.floor(Math.log10(raw)), n = raw / mag;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
  }

  function draw() {
    if (!data) return;
    const r = canvas.getBoundingClientRect();
    const W = r.width, H = r.height;
    if (!W || !H) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const [a, b] = range();
    const vol = data.vol[String(state.h)];
    const keys = ["realized", ...data.meta.models.map((m) => m.key)].filter((k) => state.on.has(k));
    let hi = 0;
    for (const k of keys) for (let i = a; i <= b; i++) { const v = vol[k][i]; if (v != null && v > hi) hi = v; }
    if (!hi) hi = 10;
    const step = niceStep(hi);
    const top = Math.ceil((hi * 1.04) / step) * step;
    const L = 40, R = 12, T = 12, B = 28;
    const t0 = time(data.dates[a]), t1 = time(data.dates[b]);
    const X = (i) => L + ((time(data.dates[i]) - t0) / Math.max(1, t1 - t0)) * (W - L - R);
    const Y = (v) => T + (1 - v / top) * (H - T - B);
    geo = { a, b, L, R, T, B, W, H, X };

    ctx.font = "11px 'JetBrains Mono', Consolas, monospace";
    ctx.fillStyle = "#9d97ad";
    ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (let v = 0; v <= top + 1e-9; v += step) {
      ctx.strokeStyle = v === 0 ? "rgba(233,231,210,.3)" : "rgba(233,231,210,.1)";
      ctx.beginPath(); ctx.moveTo(L, Math.round(Y(v)) + 0.5); ctx.lineTo(W - R, Math.round(Y(v)) + 0.5); ctx.stroke();
      ctx.fillText(fmtNum(v, 0) + " %", L - 6, Y(v));
    }
    // x ticks: years for long ranges, months within one year
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    const oneYear = state.period !== "all";
    // one tick per new year (or month); skip the partial first year and keep labels >= minGap apart
    let lastLabel = "", lastX = -Infinity;
    const minGap = oneYear ? 34 : 44;
    for (let i = a; i <= b; i++) {
      const d = data.dates[i];
      const label = oneYear ? d.slice(5, 7) : d.slice(0, 4);
      if (label === lastLabel) continue;
      lastLabel = label;
      if (!oneYear && i === a && d.slice(5, 7) !== "01") continue;
      const x = X(i);
      if (x - lastX < minGap) continue;
      lastX = x;
      ctx.strokeStyle = "rgba(233,231,210,.18)";
      ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, H - B); ctx.lineTo(Math.round(x) + 0.5, H - B + 4); ctx.stroke();
      const txt = oneYear ? new Date(Date.UTC(+state.period, +label - 1, 1)).toLocaleDateString(locale(), { month: "short", timeZone: "UTC" }) : label;
      ctx.fillText(txt, x, H - B + 8);
    }

    // realization underneath and muted (it is noisy at short horizons), forecasts on top
    const order = [...keys.filter((k) => k === "realized"), ...keys.filter((k) => k !== "realized")];
    for (const k of order) {
      const s = vol[k];
      ctx.strokeStyle = COLORS[k];
      ctx.lineWidth = k === "realized" ? (state.h === 1 ? 1 : 1.6) : 1.3;
      ctx.globalAlpha = k === "realized" ? (state.h === 1 ? 0.42 : 0.7) : 0.95;
      ctx.lineJoin = "round";
      ctx.beginPath();
      let pen = false;
      for (let i = a; i <= b; i++) {
        const v = s[i];
        if (v == null) { pen = false; continue; }
        const x = X(i), y = Y(v);
        if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; }
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    if (state.hover != null && state.hover >= a && state.hover <= b) {
      const x = Math.round(X(state.hover)) + 0.5;
      ctx.strokeStyle = "rgba(233,231,210,.45)";
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, H - B); ctx.stroke();
      ctx.setLineDash([]);
      for (const k of keys) {
        const v = vol[k][state.hover];
        if (v == null) continue;
        ctx.fillStyle = COLORS[k];
        ctx.beginPath(); ctx.arc(x, Y(v), k === "realized" ? 3.5 : 2.6, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  function showTip(clientX, clientY) {
    if (!geo) return;
    const r = canvas.getBoundingClientRect();
    const px = clientX - r.left;
    if (px < geo.L - 4 || px > geo.W - geo.R + 4) { hideTip(); return; }
    // nearest forecast date in the visible range
    let lo = geo.a, hi = geo.b;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (geo.X(mid) < px) lo = mid; else hi = mid; }
    const i = Math.abs(geo.X(lo) - px) <= Math.abs(geo.X(hi) - px) ? lo : hi;
    state.hover = i;
    draw();

    const h = state.h, vol = data.vol[String(h)];
    const rows = [];
    if (state.on.has("realized")) {
      const v = vol.realized[i];
      rows.push(`<div class="tip-row tip-real"><i class="sw" style="--c:${COLORS.realized}"></i><span>${t("realizedLong", h)}</span><b>${v == null ? t("pending") : fmtNum(v, 1) + " %"}</b></div>`);
    }
    for (const m of data.meta.models) {
      if (!state.on.has(m.key)) continue;
      rows.push(`<div class="tip-row"><i class="sw" style="--c:${COLORS[m.key]}"></i><span>${m.label}</span><b>${fmtNum(vol[m.key][i], 1)} %</b></div>`);
    }
    tip.innerHTML = `<div class="tip-head"><span>${t("originDate")}</span><b>${fmtDate(data.dates[i])}</b></div>${rows.join("")}<p class="tip-note">${t("tipNote", h)}</p>`;
    tip.hidden = false;
    const plot = canvas.parentElement.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = clientX - plot.left + 14;
    if (left + tw > plot.width - 4) left = clientX - plot.left - tw - 14;
    left = Math.max(4, left);
    let topPx = Math.min(Math.max(4, clientY - plot.top - th / 2), plot.height - th - 4);
    tip.style.left = left + "px";
    tip.style.top = Math.max(4, topPx) + "px";
  }
  function hideTip() {
    tip.hidden = true;
    if (state.hover != null) { state.hover = null; draw(); }
  }

  function bind() {
    $("horizon").addEventListener("click", (e) => {
      const b = e.target.closest("[data-h]"); if (!b) return;
      state.h = +b.dataset.h; pressGroup("horizon", "data-h", state.h); renderStand(); hideTip(); draw();
    });
    $("period").addEventListener("click", (e) => {
      const b = e.target.closest("[data-p]"); if (!b) return;
      state.period = b.dataset.p; pressGroup("period", "data-p", state.period); hideTip(); draw();
    });
    $("series").addEventListener("click", (e) => {
      const b = e.target.closest("[data-s]"); if (!b) return;
      const k = b.dataset.s;
      if (state.on.has(k)) { if (state.on.size > 1) state.on.delete(k); } else state.on.add(k);
      b.setAttribute("aria-pressed", String(state.on.has(k)));
      hideTip(); draw();
    });
    canvas.addEventListener("pointermove", (e) => showTip(e.clientX, e.clientY));
    canvas.addEventListener("pointerdown", (e) => showTip(e.clientX, e.clientY));
    canvas.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hideTip(); });
    document.addEventListener("pointerdown", (e) => { if (!canvas.parentElement.contains(e.target)) hideTip(); });
    new ResizeObserver(() => draw()).observe(canvas);
    if (typeof VI18N !== "undefined") VI18N.onChange(() => { renderToggles(); renderTable(); renderStand(); hideTip(); draw(); });
  }

  fetch(DATA_URL)
    .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then((json) => {
      data = json;
      renderToggles(); renderTable(); renderStand(); bind(); draw();
      window.dispatchEvent(new CustomEvent("vf:data", { detail: json }));   // figures.js draws the static figures
      document.fonts && document.fonts.ready.then(draw);
    })
    .catch((err) => {
      const box = $("chart-error");
      box.textContent = t("error", err.message || String(err));
      box.hidden = false;
      document.querySelector(".plot").hidden = true;
      window.dispatchEvent(new CustomEvent("vf:error"));
    });
})();
