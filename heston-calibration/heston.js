"use strict";

/* Heston Calibration page: interactive smiles, error heatmap and result tables.
   Data: data/heston.json, exported from the heston-calibration project's last `heston report`
   run by scripts/export_heston.py. Implied volatilities are in percent, errors in vol points
   (model minus market). */
(() => {
  const DATA_URL = "data/heston.json";
  const lang = () => (typeof VI18N !== "undefined" ? VI18N.lang() : "de");
  const locale = () => (lang() === "en" ? "en-GB" : "de-DE");
  const $ = (id) => document.getElementById(id);
  const num = (v, d) => v.toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d });
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const sci = (v) => {                                  // 1.9 × 10⁻¹⁰ for tiny errors
    if (v === 0) return "0";
    const e = Math.floor(Math.log10(Math.abs(v)));
    if (e >= -2) return num(v, 3);
    return `${num(v / 10 ** e, 1)} × 10<sup>${e}</sup>`;
  };

  const INK = "#e9e7d2", MUTED = "#9d97ad", GRID = "rgba(233,231,210,.1)", AXIS = "rgba(233,231,210,.32)";
  const MODEL = "#e07a8f", ABOVE = [184, 166, 223], BELOW = [111, 149, 196];

  const TEXT = {
    de: {
      years: (t) => `${num(t, 2)} J.`,
      days: (d) => `${d} Tage`,
      metaT: "Laufzeit", metaF: "Forward", metaR: "RMSE dieser Laufzeit", metaN: "Quotes",
      vp: "Vol-Punkte",
      tipStrike: "Strike", tipKF: "K/F", tipMkt: "Markt", tipMdl: "Heston", tipErr: "Fehler",
      put: "Put", call: "Call",
      forward: "Forward",
      below: "Modell unter Markt", above: "Modell über Markt",
      meaning: {
        v0: (p) => `Anfangsvarianz (√v₀ = ${num(Math.sqrt(p) * 100, 1)} %)`,
        kappa: (p) => `Tempo der Rückkehr zum Mittel (Halbwertszeit ${Math.round((Math.LN2 / p) * 365)} Tage)`,
        theta: (p) => `langfristige Varianz (√θ = ${num(Math.sqrt(p) * 100, 1)} %)`,
        xi: () => "Volatilität der Varianz",
        rho: () => "Korrelation von Kurs und Varianz",
      },
      paramsNote: (m, c) => `Feller-Bedingung 2κθ/ξ² = ${num(m.feller_ratio, 2)}, also deutlich verletzt. Korrelation der Schätzer: κ und ξ ${num(c.kappa.xi, 2)}, κ und θ ${num(c.kappa.theta, 2)}. Die Standardfehler unterstellen unabhängige Fehler je Quote; hier sind die Residuen Modellfehler, die über die Strikes korrelieren, die Werte sind daher Untergrenzen. Kalibrierung in ${num(m.runtime_seconds, 0)} s mit ${m.evaluations.toLocaleString(locale())} Auswertungen der ganzen Fläche.`,
      recoveryNote: (r) => `30 Kalibrierungen an synthetischen Flächen (Laufzeiten 0,05 bis 2 Jahre, K/F 0,8 bis 1,2) mit 0,2 Vol-Punkten Rauschen: kein sichtbarer Bias, mittlere RMSE ${num(r, 2)} Vol-Punkte. κ ist am ungenauesten, weil schnelle Rückkehr zu niedrigem und langsame zu hohem Niveau fast dieselbe Laufzeitstruktur ergeben.`,
      used: "verwendet",
      paths: (n) => `${n.toLocaleString("de-DE")} Pfade`,
      error: (cause) => `Die Daten konnten nicht geladen werden (${cause}).`,
    },
    en: {
      years: (t) => `${num(t, 2)} y`,
      days: (d) => `${d} days`,
      metaT: "Expiry", metaF: "Forward", metaR: "RMSE of this expiry", metaN: "Quotes",
      vp: "vol points",
      tipStrike: "Strike", tipKF: "K/F", tipMkt: "Market", tipMdl: "Heston", tipErr: "Error",
      put: "Put", call: "Call",
      forward: "Forward",
      below: "model below market", above: "model above market",
      meaning: {
        v0: (p) => `initial variance (√v₀ = ${num(Math.sqrt(p) * 100, 1)}%)`,
        kappa: (p) => `speed of mean reversion (half-life ${Math.round((Math.LN2 / p) * 365)} days)`,
        theta: (p) => `long-run variance (√θ = ${num(Math.sqrt(p) * 100, 1)}%)`,
        xi: () => "volatility of variance",
        rho: () => "correlation of price and variance",
      },
      paramsNote: (m, c) => `Feller condition 2κθ/ξ² = ${num(m.feller_ratio, 2)}, violated by far. Correlation of the estimates: κ and ξ ${num(c.kappa.xi, 2)}, κ and θ ${num(c.kappa.theta, 2)}. The standard errors assume independent quote errors; here the residuals are model error, correlated across strikes, so they are lower bounds. Calibrated in ${num(m.runtime_seconds, 0)} s with ${m.evaluations.toLocaleString(locale())} evaluations of the whole surface.`,
      recoveryNote: (r) => `30 calibrations to synthetic surfaces (expiries 0.05 to 2 years, K/F 0.8 to 1.2) with 0.2 vol points of noise: no visible bias, mean RMSE ${num(r, 2)} vol points. κ is the least precise, because fast reversion to a low level and slow reversion to a high one trace almost the same term structure.`,
      used: "used",
      paths: (n) => `${n.toLocaleString("en-GB")} paths`,
      error: (cause) => `The data could not be loaded (${cause}).`,
    },
  };
  const t = (k, ...a) => { const v = TEXT[lang()][k]; return typeof v === "function" ? v(...a) : v; };
  const fmtDate = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    const o = lang() === "en" ? { day: "numeric", month: "short", year: "numeric" } : { day: "2-digit", month: "2-digit", year: "numeric" };
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale(), { ...o, timeZone: "UTC" });
  };

  let data = null, cur = 0, geo = null;
  const box = $("smile"), tip = $("tip"), sel = $("expiry");

  const svg = (w, h, body) => `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg" font-family="Inter, system-ui, sans-serif">${body}</svg>`;
  const text = (x, y, s, o = {}) =>
    `<text x="${x}" y="${y}" fill="${o.fill || MUTED}" font-size="${o.size || 11}" text-anchor="${o.anchor || "start"}"${o.mono ? ' font-family="JetBrains Mono, Consolas, monospace"' : ""} dominant-baseline="middle">${s}</text>`;
  function niceStep(span, n = 5) {
    const raw = span / n, mag = 10 ** Math.floor(Math.log10(raw)), f = raw / mag;
    return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag;
  }

  /* ---------- smile chart ---------- */
  function fillSelect() {
    sel.innerHTML = data.expiries.map((e, i) =>
      `<option value="${i}">${fmtDate(e.expiry)} · ${t("years", e.T)}</option>`).join("");
    sel.value = String(cur);
  }
  function drawSmile() {
    const e = data.expiries[cur];
    const W = Math.round(box.clientWidth);
    if (!W) return;
    const H = Math.round(Math.max(280, Math.min(440, W * 0.48)));
    const L = 50, R = 12, T = 14, B = 30;
    const ks = e.q.map((q) => q[0]), ivs = e.q.flatMap((q) => [q[1], q[2]]);
    const x0 = Math.min(...ks) - 0.01, x1 = Math.max(...ks) + 0.01;
    const lo = Math.min(...ivs), hi = Math.max(...ivs), step = niceStep(hi - lo, 5);
    const y0 = Math.floor((lo - step * 0.3) / step) * step, y1 = Math.ceil((hi + step * 0.3) / step) * step;
    const X = (k) => L + ((k - x0) / (x1 - x0)) * (W - L - R);
    const Y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
    let out = "";
    for (let v = y0; v <= y1 + 1e-9; v += step) {
      out += `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${GRID}"/>`;
      out += text(L - 6, Y(v).toFixed(1), `${num(v, step < 1 ? 1 : 0)} %`, { anchor: "end", mono: true, size: 10 });
    }
    const xs = niceStep(x1 - x0, W < 520 ? 4 : 8);
    for (let k = Math.ceil(x0 / xs) * xs; k <= x1 + 1e-9; k += xs) {
      out += `<line x1="${X(k).toFixed(1)}" x2="${X(k).toFixed(1)}" y1="${H - B}" y2="${H - B + 4}" stroke="${AXIS}"/>`;
      out += text(X(k).toFixed(1), H - B + 15, num(k, 2), { anchor: "middle", mono: true, size: 10 });
    }
    if (x0 < 1 && x1 > 1) {
      out += `<line x1="${X(1).toFixed(1)}" x2="${X(1).toFixed(1)}" y1="${T}" y2="${H - B}" stroke="${AXIS}" stroke-dasharray="4 4"/>`;
      out += text((X(1) + 6).toFixed(1), T + 8, esc(t("forward")), { size: 10 });
    }
    out += `<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="${AXIS}"/>`;
    const sorted = [...e.q].sort((a, b) => a[0] - b[0]);
    out += `<path d="${sorted.map((q, i) => `${i ? "L" : "M"}${X(q[0]).toFixed(1)} ${Y(q[2]).toFixed(1)}`).join("")}" fill="none" stroke="${MODEL}" stroke-width="2" stroke-linejoin="round"/>`;
    sorted.forEach((q) => {
      out += q[4]
        ? `<circle cx="${X(q[0]).toFixed(1)}" cy="${Y(q[1]).toFixed(1)}" r="3" fill="none" stroke="${INK}" stroke-width="1.3"/>`
        : `<circle cx="${X(q[0]).toFixed(1)}" cy="${Y(q[1]).toFixed(1)}" r="3" fill="${INK}" fill-opacity=".9"/>`;
    });
    out += `<g id="hover"></g>`;
    box.innerHTML = svg(W, H, out);
    geo = { X, Y, sorted, W, H, L, R };

    $("smile-meta").innerHTML = [
      `${t("metaT")} <b>${fmtDate(e.expiry)} · ${t("years", e.T)} · ${t("days", Math.round(e.T * 365))}</b>`,
      `${t("metaF")} <b>${num(e.forward, 2)}</b>`,
      `${t("metaR")} <b>${num(e.rmse, 2)} ${t("vp")}</b>`,
      `${t("metaN")} <b>${e.q.length}</b>`,
    ].map((s) => `<span>${s}</span>`).join("");
    $("prev").disabled = cur === 0;
    $("next").disabled = cur === data.expiries.length - 1;
  }
  function hover(clientX, clientY) {
    if (!geo) return;
    const r = box.getBoundingClientRect(), px = clientX - r.left;
    if (px < geo.L - 6 || px > geo.W - geo.R + 6) return hideTip();
    let best = null, bd = Infinity;
    for (const q of geo.sorted) { const d = Math.abs(geo.X(q[0]) - px); if (d < bd) { bd = d; best = q; } }
    if (!best) return;
    const hx = geo.X(best[0]), err = best[2] - best[1];
    box.querySelector("#hover").innerHTML =
      `<line x1="${hx}" x2="${hx}" y1="14" y2="${geo.H - 30}" stroke="rgba(233,231,210,.4)" stroke-dasharray="3 3"/>` +
      `<circle cx="${hx}" cy="${geo.Y(best[1])}" r="5" fill="none" stroke="${INK}" stroke-width="1.5"/>` +
      `<circle cx="${hx}" cy="${geo.Y(best[2])}" r="4" fill="${MODEL}"/>`;
    tip.innerHTML =
      `<div class="tip-head"><span>${t("tipStrike")} ${best[3].toLocaleString(locale())} · ${best[4] ? t("call") : t("put")}</span><b>${t("tipKF")} ${num(best[0], 3)}</b></div>` +
      `<div class="tip-row"><i class="sw" style="--c:${INK}"></i><span>${t("tipMkt")}</span><b>${num(best[1], 2)} %</b></div>` +
      `<div class="tip-row"><i class="sw" style="--c:${MODEL}"></i><span>${t("tipMdl")}</span><b>${num(best[2], 2)} %</b></div>` +
      `<div class="tip-row"><i></i><span>${t("tipErr")}</span><b>${err > 0 ? "+" : ""}${num(err, 2)} ${t("vp")}</b></div>`;
    tip.hidden = false;
    const card = box.closest(".chart-card").getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = clientX - card.left + 14;
    if (left + tw > card.width - 6) left = clientX - card.left - tw - 14;
    tip.style.left = Math.max(6, left) + "px";
    tip.style.top = Math.max(6, clientY - card.top - th / 2) + "px";
  }
  function hideTip() { tip.hidden = true; const h = box.querySelector("#hover"); if (h) h.innerHTML = ""; }

  /* ---------- error heatmap ---------- */
  function drawHeatmap() {
    const hb = $("heatmap");
    const W = Math.round(hb.clientWidth);
    if (!W) return;
    const narrow = W < 560;
    const lo = 0.8, hi = 1.2, bw = 0.025, nb = Math.round((hi - lo) / bw), SAT = 2;   // colours saturate at ±2 vol points
    const L = narrow ? 70 : 104, R = 8, T = 40, ch = narrow ? 13 : 17, B = 34;
    const n = data.expiries.length, H = T + n * ch + B;
    const cw = (W - L - R) / nb;
    const mix = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;
    let out = "";
    // legend
    const lgW = Math.min(240, W - L - R), lgX = W - R - lgW;
    for (let i = 0; i < 24; i++) {
      const v = -SAT + (2 * SAT * (i + 0.5)) / 24;
      out += `<rect x="${(lgX + (i * lgW) / 24).toFixed(1)}" y="8" width="${(lgW / 24 + 0.5).toFixed(1)}" height="9" fill="${mix(v < 0 ? BELOW : ABOVE, Math.min(1, Math.abs(v) / SAT))}"/>`;
    }
    out += text(lgX, 26, `−${SAT} · ${esc(t("below"))}`, { size: 10 });
    out += text(lgX + lgW, 26, `${esc(t("above"))} · +${SAT}`, { size: 10, anchor: "end" });
    data.expiries.forEach((e, r) => {
      const y = T + r * ch;
      const sums = new Array(nb).fill(0), cnt = new Array(nb).fill(0);
      e.q.forEach((q) => { const b = Math.floor((q[0] - lo) / bw); if (b >= 0 && b < nb) { sums[b] += q[2] - q[1]; cnt[b]++; } });
      out += text(L - 8, y + ch / 2, narrow ? t("years", e.T) : `${fmtDate(e.expiry)}`, { anchor: "end", mono: true, size: narrow ? 9.5 : 10.5, fill: r < 2 ? INK : MUTED });
      for (let b = 0; b < nb; b++) {
        if (!cnt[b]) continue;
        const v = sums[b] / cnt[b], a = Math.min(1, Math.abs(v) / SAT);
        const x = L + b * cw;
        out += `<rect x="${x.toFixed(1)}" y="${y + 1}" width="${(cw - 1).toFixed(1)}" height="${ch - 2}" fill="${mix(v < 0 ? BELOW : ABOVE, Math.max(0.1, a))}"><title>${fmtDate(e.expiry)} · K/F ${num(lo + b * bw, 3)}–${num(lo + (b + 1) * bw, 3)}: ${v > 0 ? "+" : ""}${num(v, 2)} ${t("vp")} (${cnt[b]})</title></rect>`;
      }
    });
    for (let k = 0; k <= nb; k += narrow ? 4 : 2) {
      const x = L + k * cw, v = lo + k * bw;
      out += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${T + n * ch}" y2="${T + n * ch + 4}" stroke="${AXIS}"/>`;
      out += text(x.toFixed(1), T + n * ch + 15, num(v, 2), { anchor: "middle", mono: true, size: 10 });
    }
    const xf = L + ((1 - lo) / bw) * cw;
    out += `<line x1="${xf.toFixed(1)}" x2="${xf.toFixed(1)}" y1="${T - 4}" y2="${T + n * ch}" stroke="${INK}" stroke-opacity=".5" stroke-dasharray="3 3"/>`;
    out += text(((L + W - R) / 2).toFixed(1), H - 8, "K/F", { anchor: "middle", size: 10 });
    hb.innerHTML = svg(W, H, out);
  }

  /* ---------- tables ---------- */
  function renderTables() {
    const P = data.params, mean = TEXT[lang()].meaning;
    const NAMES = { v0: "v₀", kappa: "κ", theta: "θ", xi: "ξ", rho: "ρ" };
    const DIG = { v0: 4, kappa: 1, theta: 4, xi: 2, rho: 3 }, SED = { v0: 4, kappa: 1, theta: 4, xi: 2, rho: 3 };
    document.querySelector("#params tbody").innerHTML = Object.keys(NAMES).map((k) =>
      `<tr><th scope="row">${NAMES[k]}</th><td>${num(P[k].value, DIG[k])}</td><td>${num(P[k].se, SED[k])}</td><td>${esc(mean[k](P[k].value))}</td></tr>`).join("");
    $("params-note").textContent = t("paramsNote", data.meta, data.corr);

    const pick = (m, s) => data.timing.find((r) => r.method === m && r.setting === s);
    const rows = [["COS, N = 256", pick("COS", 256), false], [`COS, N = 512 (${t("used")})`, pick("COS", 512), true],
                  [`Monte Carlo, ${t("paths", 40000)}`, pick("MC", 40000), false], [`Monte Carlo, ${t("paths", 400000)}`, pick("MC", 400000), false]];
    const time = (s) => (s < 1 ? `${num(s * 1000, 2)} ms` : `${num(s, 2)} s`);
    document.querySelector("#timing tbody").innerHTML = rows.filter((r) => r[1]).map(([name, r, hl]) =>
      `<tr${hl ? ' class="hl"' : ""}><td>${esc(name)}</td><td>${time(r.seconds)}</td><td>${sci(r.error)}</td></tr>`).join("");

    const RD = { v0: 4, kappa: 2, theta: 4, xi: 3, rho: 3 };
    document.querySelector("#recovery tbody").innerHTML = Object.keys(NAMES).map((k) => {
      const r = data.recovery[k];
      return `<tr><td>${NAMES[k]}</td><td>${num(r.true, RD[k])}</td><td>${num(r.mean, RD[k])}</td><td>${num(r.sd, RD[k])}</td></tr>`;
    }).join("");
    $("recovery-note").textContent = t("recoveryNote", data.recovery_mean_rmse);
  }

  function renderAll() { fillSelect(); drawSmile(); drawHeatmap(); renderTables(); }

  function bind() {
    sel.addEventListener("change", () => { cur = +sel.value; hideTip(); drawSmile(); });
    $("prev").addEventListener("click", () => { if (cur > 0) { cur--; sel.value = String(cur); hideTip(); drawSmile(); } });
    $("next").addEventListener("click", () => { if (cur < data.expiries.length - 1) { cur++; sel.value = String(cur); hideTip(); drawSmile(); } });
    box.addEventListener("pointermove", (e) => hover(e.clientX, e.clientY));
    box.addEventListener("pointerdown", (e) => hover(e.clientX, e.clientY));
    box.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hideTip(); });
    document.addEventListener("pointerdown", (e) => { if (!box.contains(e.target)) hideTip(); });
    let pending = false;
    const ro = new ResizeObserver(() => { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; drawSmile(); drawHeatmap(); }); } });
    ro.observe(box); ro.observe($("heatmap"));
    if (typeof VI18N !== "undefined") VI18N.onChange(() => { hideTip(); renderAll(); });
  }

  fetch(DATA_URL)
    .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then((json) => { data = json; renderAll(); bind(); })
    .catch((err) => {
      const b = $("data-error");
      b.textContent = t("error", err.message || String(err));
      b.hidden = false;
    });
})();
