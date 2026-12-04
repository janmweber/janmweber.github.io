"""Export the Heston calibration results as compact JSON for the portfolio page.

The model, pricer and calibration live in the heston-calibration repo. This script only reads
the outputs of its last `heston report` run:

  reports/fit_quotes.csv         every quote used in the fit with market and model implied vol
  reports/parameter_history.csv  fitted parameters, RMSE, runtime of each calibrated snapshot
  reports/calibration.txt        standard errors and parameter correlations of the last fit
  reports/recovery_all.csv       30 calibrations to synthetic surfaces with known parameters
  reports/timing_cos_mc.csv      COS against Monte Carlo, time and error

Run from the portfolio repo root with the heston project's environment:

  uv run --project ../heston-calibration python scripts/export_heston.py \
      --repo ../heston-calibration --out heston-calibration/data/heston.json
"""

from __future__ import annotations

import argparse
import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import pandas as pd

PARAMS = ["v0", "kappa", "theta", "xi", "rho"]
RECOVERY_TRUE = {"v0": 0.03, "kappa": 1.5, "theta": 0.05, "xi": 0.6, "rho": -0.65}  # scripts/recovery_study.py


def _calibration_txt(path: Path) -> tuple[dict, dict]:
    """Standard errors and the correlation matrix from the text report of the last fit."""
    lines = path.read_text(encoding="utf-8").splitlines()
    se, corr = {}, {}
    top = next(i for i, line in enumerate(lines) if line.split()[:2] == ["parameter", "value"])
    for line in lines[top + 1 : top + 1 + len(PARAMS)]:
        name, _value, _lower, _upper, stderr = line.split()
        se[name] = float(stderr)
    start = next(i for i, line in enumerate(lines) if line.startswith("parameter correlation"))
    header = lines[start + 1].split()
    for line in lines[start + 2 : start + 2 + len(header)]:
        parts = line.split()
        corr[parts[0]] = {h: float(v) for h, v in zip(header, parts[1:], strict=True)}
    if set(se) != set(PARAMS):
        raise SystemExit(f"could not read standard errors from {path}: {se}")
    return se, corr


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--repo", type=Path, default=Path("../heston-calibration"))
    parser.add_argument("--out", type=Path, default=Path("heston-calibration/data/heston.json"))
    args = parser.parse_args()
    rep = args.repo.resolve() / "reports"

    quotes = pd.read_csv(rep / "fit_quotes.csv")
    hist = pd.read_csv(rep / "parameter_history.csv")
    last = hist.iloc[-1]
    se, corr = _calibration_txt(rep / "calibration.txt")
    err = quotes["error"] * 100  # vol points

    # the fit's own numbers, recomputed from the quotes as a cross-check
    rmse_unweighted = float(np.sqrt((err**2).mean()))
    rmse_weighted = float(np.sqrt((err**2).groupby(quotes["expiry"]).mean().mean()))  # equal weight per expiry
    if abs(rmse_weighted - 100 * float(last["iv_rmse"])) > 1e-3 and abs(rmse_weighted - float(last["iv_rmse"])) > 1e-3:
        raise SystemExit(f"fit_quotes.csv ({rmse_weighted:.4f}) does not match parameter_history.csv ({last['iv_rmse']})")

    expiries = []
    for expiry, g in quotes.sort_values(["maturity", "strike"]).groupby("expiry", sort=False):
        e = g["error"] * 100
        expiries.append({
            "expiry": expiry,
            "T": round(float(g["maturity"].iloc[0]), 4),
            "forward": round(float(g["forward"].iloc[0]), 2),
            "rmse": round(float(np.sqrt((e**2).mean())), 3),
            # [K/F, market IV %, model IV %, strike, put=0/call=1]
            "q": [[round(float(m), 4), round(float(iv) * 100, 2), round(float(mi) * 100, 2), float(k), int(t == "call")]
                  for m, iv, mi, k, t in zip(g["moneyness"], g["iv"], g["model_iv"], g["strike"], g["option_type"], strict=True)],
        })

    rec = pd.read_csv(rep / "recovery_all.csv")
    recovery = {
        p: {
            "true": RECOVERY_TRUE[p],
            "mean": float(rec[p].mean()),
            "sd": float(rec[p].std(ddof=1)),
            "se_pred": float(rec[f"se_{p}"].mean()),
        }
        for p in PARAMS
    }
    timing = pd.read_csv(rep / "timing_cos_mc.csv").to_dict(orient="records")

    payload = {
        "meta": {
            "source": "heston-calibration · reports/ of the last `heston report` run",
            "source_sha256": hashlib.sha256((rep / "fit_quotes.csv").read_bytes()).hexdigest(),
            "exported": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "snapshot": str(last["snapshot"]),
            "snapshot_time": str(last["snapshot_time"]),
            "n_quotes": int(last["n_quotes"]),
            "n_expiries": len(expiries),
            "rmse_weighted": round(rmse_weighted, 4),
            "rmse_unweighted": round(rmse_unweighted, 4),
            "max_abs_error": round(float(err.abs().max()), 4),
            "n_miss_3": int((err.abs() > 3).sum()),
            "runtime_seconds": round(float(last["runtime_seconds"]), 1),
            "evaluations": int(last["n_evaluations"]),
            "feller_ratio": round(float(last["feller_ratio"]), 3),
        },
        "params": {p: {"value": float(last[p]), "se": se[p]} for p in PARAMS},
        "corr": corr,
        "expiries": expiries,
        "recovery": recovery,
        "recovery_mean_rmse": round(float(rec["iv_rmse"].mean()) * (100 if rec["iv_rmse"].mean() < 0.1 else 1), 3),
        "timing": timing,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(payload, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    print(f"wrote {args.out} ({args.out.stat().st_size / 1024:.0f} KiB, {len(quotes)} quotes, {len(expiries)} expiries, "
          f"RMSE {rmse_weighted:.4f} weighted / {rmse_unweighted:.4f} unweighted)")


if __name__ == "__main__":
    main()
