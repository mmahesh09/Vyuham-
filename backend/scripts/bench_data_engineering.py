"""Time pipeline writes and record peak memory, on generated data that is the same every run.

    python scripts/bench_data_engineering.py [--rows 100000] [--runs 3] [--out bench.json]

Runs the real API in-process (FastAPI TestClient, SQLite, a temp data folder): a pipeline reads one dataset and
writes another in each write mode. Each mode gets a fresh process, one at a time, and the target is put back before
every repeat. (All modes in one process is quicker, but a merge then showed 36 MB instead of 88.) Time is the median
of the repeats; memory is from the first, before earlier work can add to it. `checksum` covers every value of the
result whatever the row order: a change that makes writes faster must leave it, `rows_after` and `columns` as they
were. Compare runs on the same machine only.
"""

from __future__ import annotations

import argparse
import json
import os
import statistics
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ["SCHEDULER_ENABLED"] = "false"
os.environ["POSTHOG_PROJECT_TOKEN"] = ""  # backend/.env may hold the live one

CASES = ("replace", "append", "incremental", "merge")


def frame(first: int, rows: int, day: str):
    import numpy as np
    import pandas as pd

    rnd = np.random.default_rng(first + 42)
    return pd.DataFrame({
        "order_id": np.arange(first, first + rows),
        "ordered_at": pd.Timestamp(day) + pd.to_timedelta(rnd.integers(0, 86_400 * 200, rows), unit="s"),
        "customer": np.char.add("Customer ", rnd.integers(0, 50_000, rows).astype(str)),
        "region": rnd.choice(["North", "South", "East", "West", "Central"], rows),
        "note": np.char.add("Order note number ", rnd.integers(0, 10**9, rows).astype(str)),
        "amount": rnd.uniform(5, 900, rows).round(2),
        "discount": np.where(rnd.random(rows) < 0.1, np.nan, rnd.uniform(0, 50, rows).round(2)),
        "units": rnd.integers(1, 20, rows),
    })


def held(process) -> int:
    """Memory the process asked for. Windows pages resident memory out when the computer is short of it, so `rss` drops there."""
    m = process.memory_info()
    return getattr(m, "private", m.rss)


class PeakMemory:
    """The most memory this process held while the block ran, sampled every 5 ms."""

    def __enter__(self):
        import psutil

        self._me, self._stop = psutil.Process(), threading.Event()
        self.before = self.peak = held(self._me)
        self._thread = threading.Thread(target=self._watch, daemon=True)
        self._thread.start()
        return self

    def _watch(self):
        while not self._stop.wait(0.005):
            self.peak = max(self.peak, held(self._me))

    def __exit__(self, *_):
        self._stop.set()
        self._thread.join()


def one(case: str, rows: int, runs: int) -> dict:
    import duckdb
    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool

    from app.config import get_settings

    with tempfile.TemporaryDirectory(prefix="vyuham-bench-", ignore_cleanup_errors=True) as tmp:
        s = get_settings()
        s.data_dir, s.max_upload_bytes = tmp, 500 * 1024 * 1024

        from app.db import Base, get_db
        from app.main import app
        from app.routers.datasets import parquet_path
        from tests.test_pipelines_pro import edge, make, node, run
        from tests.test_query import sign_in

        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(engine)
        session = sessionmaker(bind=engine, expire_on_commit=False)

        def _db():
            with session() as db:
                yield db

        def add(client, name, data) -> str:
            path = Path(tmp) / name
            data.to_parquet(path, index=False)
            with path.open("rb") as f:
                r = client.post("/datasets", files={"file": (name, f, "application/octet-stream")})
            r.raise_for_status()
            return r.json()["id"]

        def pipeline(client, name, source, **write) -> str:
            graph = {"nodes": [node("s", "Read", {"type": "source", "name": "src", "dataset_id": source}, "integration"),
                               node("w", "Write", {"type": "destination", **write}, "delivery")],
                     "edges": [edge("s", "w")]}
            return make(client, graph, name)["id"]

        def go(client, pid) -> dict:
            r = run(client, pid)
            if r["status"] != "success":
                raise SystemExit(f"{case}: the run ended as {r['status']}: {r['error']}")
            return r

        app.dependency_overrides[get_db] = _db
        with TestClient(app) as client:
            ws = sign_in(client, engine)
            base = add(client, "base.parquet", frame(0, rows, "2025-01-01"))
            first = pipeline(client, "Base", base, target_name="Target", mode="replace")
            go(client, first)
            target = next(d["id"] for d in client.get("/datasets").json() if d["name"] == "Target")
            if case == "replace":
                pid = first
            else:
                # A tenth as many rows, half of them with ids the target already has.
                extra = rows // 10
                delta = add(client, "delta.parquet", frame(rows - extra // 2, extra, "2026-01-01"))
                more = {"merge": {"keys": ["order_id"]}, "incremental": {"watermark": "ordered_at"}}.get(case, {})
                pid = pipeline(client, "Delta", delta, target_name="Target", dataset_id=target, mode=case, **more)
            file = Path(parquet_path(ws, target)).as_posix()
            seconds, memories, results = [], [], []
            for i in range(runs):
                if i and pid != first:
                    go(client, first)
                with PeakMemory() as memory:
                    t = time.perf_counter()
                    go(client, pid)
                    seconds.append(time.perf_counter() - t)
                memories.append(memory)
                with duckdb.connect() as con:
                    columns = [[n, t] for n, t, *_ in con.execute("DESCRIBE SELECT * FROM read_parquet(?)", [file]).fetchall()]
                    count, checksum = con.execute("SELECT count(*), sum(hash(t)::HUGEINT) FROM read_parquet(?) t", [file]).fetchone()
                results.append({"rows_after": count, "checksum": str(checksum), "columns": columns})
        app.dependency_overrides.clear()
        engine.dispose()
    if any(r != results[0] for r in results):
        raise SystemExit(f"{case}: the result differed between runs, so the numbers can't be compared.")
    return {"seconds": round(statistics.median(seconds), 2), "seconds_range": [round(min(seconds), 2), round(max(seconds), 2)],
            "peak_mb": round(memories[0].peak / 2**20), "added_mb": round((memories[0].peak - memories[0].before) / 2**20), **results[0]}


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--rows", type=int, default=100_000)
    p.add_argument("--runs", type=int, default=3)
    p.add_argument("--out", help="also write the result as JSON here")
    p.add_argument("--one", choices=CASES, help=argparse.SUPPRESS)
    args = p.parse_args()
    if args.one:
        print(json.dumps(one(args.one, args.rows, args.runs)))
        return

    result: dict = {"rows": args.rows, "runs": args.runs, "cpus": os.cpu_count(), "cases": {}}
    for case in CASES:
        r = subprocess.run([sys.executable, __file__, "--one", case, "--rows", str(args.rows), "--runs", str(args.runs)],
                           capture_output=True, text=True)
        if r.returncode:
            raise SystemExit(f"{case} failed:\n{r.stderr[-3000:]}")
        result["cases"][case] = json.loads(r.stdout.strip().splitlines()[-1])
    print(json.dumps(result, indent=2))
    if args.out:
        Path(args.out).write_text(json.dumps(result, indent=2), encoding="utf8")


if __name__ == "__main__":
    main()
