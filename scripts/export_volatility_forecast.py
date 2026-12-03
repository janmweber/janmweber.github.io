"""Export the SPY volatility-forecast backtest as compact JSON for the portfolio page.

The models, the backtest and the metrics live in the forecasting repo
(github.com/janmweber/volatility-forecast). This script only reads its saved outputs:

  results/backtest.parquet   forecasts and realizations per origin, horizon and model
  results/metrics_h{1,5,22}.csv   loss ratios relative to the GARCH benchmark
  configs/default.yaml       annualization factor used by the project's own figures

Volatility uses the project's own conversion, volfc.report.volatility_series:
100 * sqrt(annualization_days * mean daily variance), forecast and realization both
placed at the forecast origin. Realizations that are not yet complete stay null.

Run from the portfolio repo root with the forecasting project's environment:

  uv run --project ../vol-forecasting python scripts/export_volatility_forecast.py \
      --repo ../vol-forecasting --out volatility-forecast/data/forecasts.json
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from datetime import UTC, datetime
from pathlib import Path

import pandas as pd
import yaml
from volfc.report import MODEL_LABELS, volatility_series

MODEL_ORDER = ["naive", "ewma", "garch", "gjr_garch", "har", "harx", "lgbm"]


def _round(values: pd.Series, digits: int) -> list[float | None]:
    return [None if (v is None or (isinstance(v, float) and math.isnan(v))) else round(float(v), digits) for v in values]


def _metrics(repo: Path, horizons: list[int], benchmark: str) -> dict:
    """Relative QLIKE and MSE per horizon and model, straight from the metrics CSVs."""
    out = {}
    for h in horizons:
        table = pd.read_csv(repo / "results" / f"metrics_h{h}.csv").set_index("model")
        out[str(h)] = {
            "n": int(table["n"].iloc[0]),
            "models": {
                m: {
                    "qlike_relative": float(table.at[m, "qlike_relative"]),
                    "mse_relative": float(table.at[m, "mse_relative"]),
                    "qlike_dm_p_holm": None if pd.isna(table.at[m, "qlike_dm_p_holm"]) else float(table.at[m, "qlike_dm_p_holm"]),
                }
                for m in MODEL_ORDER
            },
        }
        assert abs(out[str(h)]["models"][benchmark]["qlike_relative"] - 1.0) < 1e-12
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--repo", type=Path, default=Path("../vol-forecasting"), help="forecasting repo root")
    parser.add_argument("--out", type=Path, default=Path("volatility-forecast/data/forecasts.json"))
    parser.add_argument("--digits", type=int, default=1, help="decimals for volatility in percent")
    args = parser.parse_args()

    repo = args.repo.resolve()
    config = yaml.safe_load((repo / "configs" / "default.yaml").read_text(encoding="utf-8"))
    days = int(config["report"]["annualization_days"])
    benchmark = config["metrics"]["benchmark"]
    parquet = repo / config["backtest"]["output_path"]

    rows = pd.read_parquet(parquet)
    horizons = sorted(int(h) for h in rows["horizon"].unique())
    dates = sorted(rows["date"].unique())

    series = {}
    last_realized = {}
    for h in horizons:
        panel = volatility_series(rows[rows["horizon"] == h], days).reindex(dates)
        missing = [m for m in MODEL_ORDER if m not in panel]
        if missing:
            raise SystemExit(f"horizon {h}: models missing from backtest: {missing}")
        series[str(h)] = {"realized": _round(panel["Realized"], args.digits)}
        for m in MODEL_ORDER:
            series[str(h)][m] = _round(panel[m], args.digits)
        done = panel["Realized"].dropna()
        last_realized[str(h)] = done.index.max().strftime("%Y-%m-%d")

    payload = {
        "meta": {
            "title": "SPY volatility forecasts, walk-forward backtest",
            "source": "github.com/janmweber/volatility-forecast · results/backtest.parquet",
            "source_sha256": hashlib.sha256(parquet.read_bytes()).hexdigest(),
            "exported": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "ticker": config["data"]["ticker"],
            "proxy": config["features"]["variance_proxy"],
            "annualization_days": days,
            "conversion": f"100 * sqrt({days} * mean daily variance)",
            "benchmark": benchmark,
            "first_origin": pd.Timestamp(dates[0]).strftime("%Y-%m-%d"),
            "last_origin": pd.Timestamp(dates[-1]).strftime("%Y-%m-%d"),
            "last_complete_realization": last_realized,
            "horizons": horizons,
            "models": [{"key": m, "label": MODEL_LABELS[m]} for m in MODEL_ORDER],
        },
        "dates": [pd.Timestamp(d).strftime("%Y-%m-%d") for d in dates],
        "vol": series,
        "metrics": _metrics(repo, horizons, benchmark),
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(payload, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    print(f"wrote {args.out} ({args.out.stat().st_size / 1024:.0f} KiB, {len(dates)} origins, horizons {horizons})")


if __name__ == "__main__":
    main()
