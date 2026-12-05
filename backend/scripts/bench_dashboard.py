"""Time a dashboard view, cold (empty result cache) and warm, on generated data.

    python scripts/bench_dashboard.py [--rows 200000] [--charts 12] [--runs 5] [--out bench.json]

Runs the real API in-process (FastAPI TestClient, SQLite, a temp data folder), so the numbers cover
compiling, DuckDB and the cache, not the network. Each run is one full dashboard view with a date range
(so every chart also queries the previous period, as dashboards do). Reports the median and the spread.
Compare runs on the same machine only: the absolute numbers depend on the CPU.
"""

from __future__ import annotations

import argparse
import json
import os
import random
import statistics
import sys
import tempfile
import time
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("SCHEDULER_ENABLED", "false")


def make_csv(rows: int) -> bytes:
    rnd = random.Random(42)  # same data every run
    regions = ["North", "South", "East", "West", "Central"]
    products = [f"Product {i}" for i in range(40)]
    channels = ["Online", "Store", "Partner"]
    start = date(2024, 1, 1)
    out = ["Date,Region,Product,Channel,Customer,Amount,Units"]
    for _ in range(rows):
        d = start + timedelta(days=rnd.randrange(730))
        out.append(
            f"{d.isoformat()},{rnd.choice(regions)},{rnd.choice(products)},{rnd.choice(channels)},"
            f"C{rnd.randrange(5000)},{rnd.uniform(5, 900):.2f},{rnd.randrange(1, 20)}"
        )
    return ("\n".join(out) + "\n").encode()


def chart_specs(ds: str, n: int) -> list[dict]:
    m = lambda f, a: {"field": f, "agg": a}  # noqa: E731
    base = [
        {"metrics": [m("Amount", "sum")], "chartType": "kpi", "title": "Revenue"},
        {"metrics": [m("Amount", "sum")], "groupBy": "Date", "dateBucket": "month", "chartType": "line", "title": "By month"},
        {"metrics": [m("Amount", "sum")], "groupBy": "Region", "chartType": "bar", "title": "By region"},
        {"metrics": [m("Units", "sum")], "groupBy": "Product", "chartType": "hbar", "title": "Units by product"},
        {"metrics": [m("Customer", "count_distinct")], "chartType": "kpi", "title": "Customers"},
        {"metrics": [m("Amount", "avg")], "groupBy": "Channel", "chartType": "pie", "title": "Avg by channel"},
        {"metrics": [m("Amount", "sum")], "groupBy": "Date", "seriesBy": "Region", "dateBucket": "week", "chartType": "area", "title": "Weekly by region"},
        {"metrics": [m("*", "count")], "groupBy": "Date", "dateBucket": "day", "chartType": "bar", "title": "Orders per day"},
        {"metrics": [m("Amount", "sum"), m("Units", "sum")], "groupBy": "Product", "chartType": "scatter", "title": "Amount vs units"},
        {"metrics": [m("Amount", "max")], "groupBy": "Region", "chartType": "table", "title": "Largest order"},
        {"metrics": [m("Amount", "sum")], "groupBy": "Customer", "chartType": "table", "limit": 100, "title": "Top customers"},
        {"metrics": [m("Units", "avg")], "groupBy": "Date", "dateBucket": "quarter", "chartType": "line", "title": "Units by quarter"},
    ]
    return [{"dataset": ds, **base[i % len(base)], "title": f"{base[i % len(base)]['title']} {i + 1}"} for i in range(n)]


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--rows", type=int, default=200_000)
    p.add_argument("--charts", type=int, default=12)
    p.add_argument("--runs", type=int, default=5)
    p.add_argument("--out", help="also write the result as JSON here")
    args = p.parse_args()

    data_dir = tempfile.mkdtemp(prefix="vyuham-bench-")
    from app.config import get_settings

    get_settings().data_dir = data_dir

    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool

    from app import cache
    from app.db import Base, get_db
    from app.main import app
    from tests.conftest import add_user

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)

    def _db():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _db
    with TestClient(app) as client:
        client.cookies.set("better-auth.session_token", add_user(engine, "bench"))
        client.get("/me").raise_for_status()
        r = client.post("/datasets", files={"file": ("sales.csv", make_csv(args.rows), "text/csv")})
        r.raise_for_status()
        ds = r.json()["id"]
        d = client.post("/dashboards", json={"name": "Bench"}).json()
        for s in chart_specs(ds, args.charts):
            client.post(f"/dashboards/{d['id']}/charts", json={"spec": s, "kind": "kpi" if s["chartType"] == "kpi" else "card"}).raise_for_status()
        url = f"/dashboards/{d['id']}/view?from=2025-01-01&to=2025-06-30"

        def view() -> tuple[float, dict]:
            t = time.perf_counter()
            r = client.get(url)
            r.raise_for_status()
            return (time.perf_counter() - t) * 1000, r.json()

        cold, warm = [], []
        last: dict = {}
        for _ in range(args.runs):
            cache.clear()
            ms, last = view()
            cold.append(ms)
            ms, _ = view()
            warm.append(ms)
        errors = [c["error"] for c in last["charts"] if c.get("error")]
    app.dependency_overrides.clear()

    def summary(xs: list[float]) -> dict:
        return {"median_ms": round(statistics.median(xs), 1), "min_ms": round(min(xs), 1), "max_ms": round(max(xs), 1)}

    result = {
        "rows": args.rows, "charts": args.charts, "runs": args.runs, "cpus": os.cpu_count(),
        "cold": summary(cold), "warm": summary(warm), "chart_errors": errors,
        "per_chart_ms": {c["id"][:8]: c.get("ms") for c in last["charts"]} if any("ms" in c for c in last["charts"]) else None,
    }
    print(json.dumps(result, indent=2))
    if args.out:
        with open(args.out, "w") as f:
            json.dump(result, f, indent=2)


if __name__ == "__main__":
    main()
