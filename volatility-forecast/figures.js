"use strict";

/* Static figures for the volatility-forecast page, drawn as SVG in the site's style.
   Same numbers as the research report: relative QLIKE from results/metrics_h*.csv and the
   2020 forecasts from results/backtest.parquet, both via data/forecasts.json.
   chart.js loads the JSON and fires "vf:data" (or "vf:error"; then the report PNGs are shown). */
(() => {
  const lang = () => (typeof VI18N !== "undefined" ? VI18N.lang() : "de");
  const locale = () => (lang() === "en" ? "en-GB" : "de-DE");
  const num = (v, d) => v.toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d });
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

  const INK = "#e9e7d2", MUTED = "#9d97ad", GRID = "rgba(233,231,210,.1)", AXIS = "rgba(233,231,210,.32)";
  const HCOL = { 1: "#c8c793", 5: "#b8a6df", 22: "#6f95c4" };
  const SCOL = { realized: "#e9e7d2", naive: "#7d7787", garch: "#6f95c4", har: "#b8a6df", lgbm: "#e07a8f" };   // same colours as chart.js
  const STRESS_SERIES = ["naive", "garch", "har", "lgbm"];

  const TEXT = {
    de: {
      horizon: (h) => (h === 1 ? "1 Tag" : `${h} Tage`),
      panel: (h) => (h === 1 ? "1 Handelstag" : `${h} Handelstage`),
      better: "← weniger Verlust als GARCH",
      worse: "mehr Verlust →",
      ref: "GARCH = 1",
      bench: "Benchmark",
      realized: "Realisiert",
      crash: "Crash",
    },
    en: {
      horizon: (h) => (h === 1 ? "1 day" : `${h} days`),
      panel: (h) => (h === 1 ? "1 trading day" : `${h} trading days`),
      better: "← less loss than GARCH",
      worse: "more loss →",
      ref: "GARCH = 1",
      bench: "benchmark",
      realized: "Realized",
      crash: "Crash",
    },
  };
  const t = (k, ...a) => { const v = TEXT[lang()][k]; return typeof v === "function" ? v(...a) : v; };

  let data = null;
  const boxQ = document.getElementById("fig-qlike");
  const boxS = document.getElementById("fig-stress");

  const svg = (w, h, body) =>
    `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg" font-family="Inter, system-ui, sans-serif">${body}</svg>`;
  const text = (x, y, s, o = {}) =>
    `<text x="${x}" y="${y}" fill="${o.fill || MUTED}" font-size="${o.size || 11}" text-anchor="${o.anchor || "start"}"${o.mono ? ' font-family="JetBrains Mono, Consolas, monospace"' : ""}${o.weight ? ` font-weight="${o.weight}"` : ""} dominant-baseline="${o.base || "middle"}">${s}</text>`;

  /* ---------- relative QLIKE: deviation from GARCH ---------- */
  function drawQlike() {
    const W = Math.round(boxQ.clientWidth);
    if (!W) return;
    const narrow = W < 560;
    const hs = data.meta.horizons;
    const models = [...data.meta.models].sort((a, b) =>
      data.metrics["1"].models[a.key].qlike_relative - data.metrics["1"].models[b.key].qlike_relative);
    const L = narrow ? 88 : 128, R = narrow ? 14 : 24, T = 76, barH = narrow ? 9 : 13, gap = 3, block = hs.length * (barH + gap) - gap, rowGap = narrow ? 16 : 22;
    const H = T + models.length * (block + rowGap) + 30;
    const xmin = 0.8, xmax = 1.6, step = narrow ? 0.2 : 0.1;
    const X = (v) => L + ((v - xmin) / (xmax - xmin)) * (W - L - R);
    let out = "";

    // legend
    let lx = L;
    hs.forEach((h) => {
      out += `<rect x="${lx}" y="9" width="14" height="10" rx="1" fill="${HCOL[h]}"/>`;
      out += text(lx + 20, 14, esc(t("horizon", h)), { fill: INK, size: 13 });
      lx += narrow ? 74 : 96;
    });

    // grid + axis labels
    for (let v = xmin; v <= xmax + 1e-9; v += step) {
      const x = X(v).toFixed(1), isRef = Math.abs(v - 1) < 1e-9;
      out += `<line x1="${x}" x2="${x}" y1="${T - 10}" y2="${H - 26}" stroke="${isRef ? AXIS : GRID}" stroke-width="${isRef ? 1.2 : 1}"${isRef ? ' stroke-dasharray="4 4"' : ""}/>`;
      out += text(x, T - 20, num(v, 1), { anchor: "middle", mono: true, size: 11 });
    }
    out += text(X(1).toFixed(1), T - 38, esc(t("ref")), { anchor: "middle", fill: INK, size: 12 });
    out += text(X(1) - 8, H - 12, esc(t("better")), { anchor: "end", size: narrow ? 10 : 11 });
    out += text(X(1) + 8, H - 12, esc(t("worse")), { anchor: "start", size: narrow ? 10 : 11 });

    // bars
    models.forEach((m, r) => {
      const y0 = T + r * (block + rowGap);
      const isBench = m.key === data.meta.benchmark;
      out += text(L - 12, y0 + block / 2 - (isBench ? 6 : 0), esc(m.label), { anchor: "end", fill: isBench ? MUTED : INK, size: narrow ? 13 : 15, weight: 500 });
      if (isBench) out += text(L - 12, y0 + block / 2 + 8, esc(t("bench")), { anchor: "end", size: 9 });
      hs.forEach((h, k) => {
        const v = data.metrics[String(h)].models[m.key].qlike_relative;
        const y = y0 + k * (barH + gap);
        if (isBench) {
          out += `<rect x="${(X(1) - 1).toFixed(1)}" y="${y}" width="2" height="${barH}" fill="${HCOL[h]}"/>`;
          return;
        }
        const clipped = v > xmax;
        const x1 = X(1), x2 = X(Math.min(v, xmax));
        const left = Math.min(x1, x2), width = Math.max(1, Math.abs(x2 - x1));
        out += `<rect x="${left.toFixed(1)}" y="${y}" width="${width.toFixed(1)}" height="${barH}" rx="1" fill="${HCOL[h]}"${clipped ? ' fill-opacity=".9"' : ""}/>`;
        if (clipped) {
          // off the scale: torn end and the true value written inside the bar
          const e = Math.floor(Math.log10(v)), mant = num(v / 10 ** e, 2);
          out += `<path d="M${(x2 - 7).toFixed(1)} ${y - 1} l4 ${barH / 2 + 1} l-4 ${barH / 2 + 1}" fill="none" stroke="#151413" stroke-width="2"/>`;
          out += `<text x="${(x2 - 14).toFixed(1)}" y="${y + barH / 2}" fill="#151413" font-size="${narrow ? 9 : 11}" text-anchor="end" dominant-baseline="middle" font-family="JetBrains Mono, Consolas, monospace" font-weight="600">${mant}×10<tspan dy="-4" font-size="8">${e}</tspan></text>`;
        } else if (!narrow || h === 1) {
          const lab = num(v, 3);
          out += v < 1
            ? text((left - 6).toFixed(1), y + barH / 2, lab, { anchor: "end", mono: true, size: narrow ? 10 : 11, fill: INK })
            : text((left + width + 6).toFixed(1), y + barH / 2, lab, { anchor: "start", mono: true, size: narrow ? 10 : 11, fill: INK });
        }
      });
    });
    boxQ.innerHTML = svg(W, H, out);
  }

  /* ---------- 2020 stress period: three horizons ---------- */
  function niceStep(span) {
    const raw = span / 4, mag = 10 ** Math.floor(Math.log10(raw)), n = raw / mag;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
  }
  function drawStress() {
    const W = Math.round(boxS.clientWidth);
    if (!W) return;
    const narrow = W < 560;
    const idx = [];
    data.dates.forEach((d, i) => { if (d.startsWith("2020")) idx.push(i); });
    const time = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
    const t0 = time("2020-01-01"), t1 = time("2020-12-31");
    const L = 44, R = 10, PH = narrow ? 120 : 165, PG = 40, TOP = 62;
    const hs = data.meta.horizons;
    const H = TOP + hs.length * (PH + PG) + 6;
    const X = (iso) => L + ((time(iso) - t0) / (t1 - t0)) * (W - L - R);
    const labels = { realized: t("realized") };
    data.meta.models.forEach((m) => { labels[m.key] = m.label; });
    let out = "";

    // legend
    let lx = L, ly = 12;
    ["realized", ...STRESS_SERIES].forEach((k) => {
      const w = 22 + labels[k].length * 7.6 + 20;
      if (lx + w > W) { lx = L; ly += 18; }
      out += `<line x1="${lx}" x2="${lx + 16}" y1="${ly}" y2="${ly}" stroke="${SCOL[k]}" stroke-width="${k === "realized" ? 2.4 : 1.8}"/>`;
      out += text(lx + 22, ly, esc(labels[k]), { fill: INK, size: 13 });
      lx += w;
    });
    const top0 = Math.max(TOP, ly + 40);

    hs.forEach((h, p) => {
      const vol = data.vol[String(h)];
      const y0 = top0 + p * (PH + PG), y1 = y0 + PH;
      let hi = 0;
      ["realized", ...STRESS_SERIES].forEach((k) => idx.forEach((i) => { const v = vol[k][i]; if (v != null && v > hi) hi = v; }));
      const step = niceStep(hi), topV = Math.ceil((hi * 1.05) / step) * step;
      const Y = (v) => y1 - (v / topV) * PH;

      out += text(L, y0 - 14, esc(t("panel", h)), { fill: INK, size: 14, weight: 500 });
      // crash: S&P 500 peak 19 Feb to trough 23 Mar 2020
      const cx1 = X("2020-02-19"), cx2 = X("2020-03-23");
      out += `<rect x="${cx1.toFixed(1)}" y="${y0}" width="${(cx2 - cx1).toFixed(1)}" height="${PH}" fill="rgba(184,166,223,.09)"/>`;
      if (p === 0) out += text(((cx1 + cx2) / 2).toFixed(1), y0 + 9, esc(t("crash")), { anchor: "middle", size: 10 });
      for (let v = 0; v <= topV + 1e-9; v += step) {
        const y = Y(v).toFixed(1);
        out += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="${v === 0 ? AXIS : GRID}"/>`;
        out += text(L - 6, y, num(v, 0), { anchor: "end", mono: true, size: 11 });
      }
      // month ticks
      for (let m = 0; m < 12; m++) {
        const iso = `2020-${String(m + 1).padStart(2, "0")}-01`, x = X(iso).toFixed(1);
        out += `<line x1="${x}" x2="${x}" y1="${y1}" y2="${y1 + 4}" stroke="${AXIS}"/>`;
        if (p === hs.length - 1 && (!narrow || m % 2 === 0)) {
          const lab = new Date(Date.UTC(2020, m, 1)).toLocaleDateString(locale(), { month: "short", timeZone: "UTC" });
          out += text(x, y1 + 16, esc(lab), { anchor: "middle", size: 11 });
        }
      }
      // lines: realization underneath (muted at 1 day), forecasts on top
      ["realized", ...STRESS_SERIES].forEach((k) => {
        let d = "", pen = false;
        idx.forEach((i) => {
          const v = vol[k][i];
          if (v == null) { pen = false; return; }
          d += `${pen ? "L" : "M"}${X(data.dates[i]).toFixed(1)} ${Y(v).toFixed(1)}`;
          pen = true;
        });
        const real = k === "realized";
        const op = real ? (h === 1 ? 0.5 : 0.85) : 0.95;
        out += `<path d="${d}" fill="none" stroke="${SCOL[k]}" stroke-width="${real ? (h === 1 ? 1.1 : 2) : 1.4}" stroke-opacity="${op}" stroke-linejoin="round"/>`;
      });
      out += text(W - R, y0 - 12, "%", { anchor: "end", size: 10 });
    });
    boxS.innerHTML = svg(W, H, out);
  }

  function drawAll() { if (data) { drawQlike(); drawStress(); } }
  let pending = false;
  const schedule = () => { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; drawAll(); }); } };

  window.addEventListener("vf:data", (e) => {
    data = e.detail;
    drawAll();
    new ResizeObserver(schedule).observe(boxQ);
    new ResizeObserver(schedule).observe(boxS);
    if (typeof VI18N !== "undefined") VI18N.onChange(drawAll);
  });
  window.addEventListener("vf:error", () => {
    // fall back to the report's PNGs
    document.querySelectorAll(".fig-fallback").forEach((img) => { img.hidden = false; });
    [boxQ, boxS].forEach((b) => { b.hidden = true; });
  });
})();
