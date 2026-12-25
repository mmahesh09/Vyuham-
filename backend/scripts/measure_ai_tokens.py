"""Measure what each AI action really costs, by sending the app's own requests to Claude.

    python scripts/measure_ai_tokens.py --dry-run             # free: no key, no network, prompt sizes only
    python scripts/measure_ai_tokens.py [--model ID] [--size small|large] [--repeats 2] [--out result.json]

Runs the real API in-process (TestClient, a throwaway SQLite file, docs/demo data), so prompts, schemas, effort and
repair rounds are the ones people get. Tokens come from the AiAction rows the app writes. Two workspaces are measured:
the 3 demo tables, and those plus 22 wider ones, because every prompt lists the tables. Live runs spend API credit.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.environ["SCHEDULER_ENABLED"] = "false"
os.environ["POSTHOG_PROJECT_TOKEN"] = ""  # never report measurements as product usage

# USD per million tokens (input, output): https://platform.claude.com/docs/en/about-claude/pricing, read 2026-12-26.
PRICES = {"claude-opus-5-6": (4, 20), "claude-sonnet-5-6": (2, 10), "claude-haiku-5-5": (0.10, 0.50)}
# Cached tokens read, USD per million. Haiku's is an assumption (a tenth of its input price); check it before relying on it.
CACHE_READ = {"claude-opus-5-6": 0.20, "claude-sonnet-5-6": 0.10, "claude-haiku-5-5": 0.01}
WORKERS = 6
SIZES = {"small": ("3 tables", 0), "large": ("25 tables", 22)}

SQL = ('SELECT c.region, date_trunc(\'month\', CAST(o.order_date AS DATE)) AS month, sum(o.amount) AS revenue, '
       'count(DISTINCT o.customer_id) AS buyers FROM orders o JOIN customers c ON c.customer_id = o.customer_id '
       'GROUP BY 1, 2 ORDER BY 2, 3 DESC')
REQUESTS = {
    "ask": ("/ask", {"question": "Which region sold the most last quarter, by product?"}),
    "sql_explain": ("/ai/sql", {"action": "explain", "sql": SQL}),
    "sql_write": ("/ai/sql", {"action": "write", "question": "Monthly revenue by customer region, with the change from the month before"}),
    "sql_fix": ("/ai/sql", {"action": "fix", "sql": SQL.replace("o.amount", "o.total"), "error": 'Binder Error: Table "o" does not have a column named "total"'}),
    "sql_optimize": ("/ai/sql", {"action": "optimize", "sql": SQL}),
    "sql_python": ("/ai/sql", {"action": "python", "sql": SQL}),
    "pipeline_plan": ("/pipelines/ai/plan", {"request": "Every day, clean orders, remove duplicates, join customers and build monthly revenue by region. Stop if an order has no customer."}),
    "agent": ("/ask/agent", {"question": "Which region's sales changed the most between the first and last month of the data, and what drove it?"}),
}


def blank(schema: dict):
    """The emptiest value a schema allows, so a dry run needs no model."""
    if "enum" in schema:
        return schema["enum"][0]
    if schema["type"] == "object":
        return {k: blank(v) for k, v in schema["properties"].items()}
    return {"array": [], "string": "", "boolean": True, "integer": 0, "number": 0}[schema["type"]]


def fake_client(sizes: list[int]):
    def create(**kw):
        if "format" not in kw["output_config"]:  # the analyst agent: look at the tables, then answer
            chars = len(kw["system"]) + len(json.dumps([kw["tools"], kw["messages"]], default=str))
            looked = len(kw["messages"]) > 1
            return SimpleNamespace(
                model="dry-run", stop_reason="end_turn" if looked else "tool_use", usage=SimpleNamespace(input_tokens=chars, output_tokens=0),
                content=[SimpleNamespace(type="text", text="Dry run.") if looked else SimpleNamespace(type="tool_use", id="t1", name="list_tables", input={})])
        schema = kw["output_config"]["format"]["schema"]
        chars = len(kw["system"]) + len(kw["messages"][0]["content"]) + len(json.dumps(schema))
        sizes.append(chars)
        return SimpleNamespace(model="dry-run", stop_reason="end_turn", usage=SimpleNamespace(input_tokens=chars, output_tokens=0),
                               content=[SimpleNamespace(type="text", text=json.dumps(blank(schema)))])
    return SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(create=create)))


def measure(extra_tables: int, repeats: int) -> dict[str, dict]:
    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine, select
    from sqlalchemy.orm import Session, sessionmaker

    from app import ratelimit
    from app.db import Base, get_db
    from app.main import app
    from app.models import AiAction
    from tests.test_pipelines_pro import edge, make, node, run
    from tests.test_query import sign_in, upload

    engine = create_engine(f"sqlite:///{tempfile.mkdtemp()}/m.db", connect_args={"check_same_thread": False, "timeout": 60})
    Base.metadata.create_all(engine)
    make_session = sessionmaker(bind=engine, expire_on_commit=False)

    def _get_db():
        with make_session() as db:
            yield db

    app.dependency_overrides[get_db] = _get_db
    try:
        with TestClient(app) as client:
            sign_in(client, engine)
            ids = {n: upload(client, (ROOT.parent / "docs/demo" / f"{n}.csv").read_bytes(), f"{n}.csv")["id"] for n in ("orders", "customers", "sales")}
            for i in range(extra_tables):
                cols = ["id", "created_at", "status", "amount"] + [f"field_{i}_{j}" for j in range(8)]
                rows = "\n".join(",".join([str(r), "2026-10-01", "open" if r % 2 else "closed", str(r * 3)] + [f"v{r % 3}"] * 8) for r in range(20))
                ratelimit.reset()  # 25 uploads in a row is over the per-minute limit
                upload(client, f"{','.join(cols)}\n{rows}\n".encode(), f"extra_{i}.csv")
            graph = {"nodes": [node("o", "Orders", {"type": "source", "name": "src", "dataset_id": ids["orders"]}),
                               node("q", "Revenue", {"type": "sql", "name": "revenue", "sql": "SELECT order_date, sum(total) AS revenue FROM src GROUP BY 1"}),
                               node("w", "Save", {"type": "destination", "target_name": "Daily revenue", "mode": "replace"})],
                     "edges": [edge("o", "q"), edge("q", "w")]}
            pipeline = make(client, graph)["id"]
            failed = run(client, pipeline)
            assert failed["status"] == "failed", failed
            ratelimit.reset()
            jobs = [*REQUESTS.items(), ("pipeline_debug", (f"/pipelines/{pipeline}/runs/{failed['id']}/debug", {}))] * repeats

            def send(job):
                kind, (path, body) = job
                r = client.post(path, json=body)
                return kind, r.status_code, "" if r.is_success else r.text[:200]

            with ThreadPoolExecutor(WORKERS) as pool:
                for kind, code, text in pool.map(send, jobs):
                    if text:
                        print(f"  {kind}: HTTP {code} {text}")
        with Session(engine) as db:
            db.info["rls_bypass"] = True
            by_kind = defaultdict(list)
            for a in db.scalars(select(AiAction)):
                by_kind[a.kind].append({"usage": (a.output or {}).get("usage"), "model": a.model, "status": a.status, "in": a.input_tokens, "out": a.output_tokens, "ms": a.duration_ms})
    finally:
        app.dependency_overrides.clear()
        engine.dispose()
    return dict(by_kind)


def report(name: str, calls: dict[str, list[dict]], repeats: int, model: str, dry: bool) -> dict:
    from app.plans import AI_CREDIT_COSTS

    price_in, price_out = PRICES[model]
    print(f"\n{name}" + (" (characters sent per call; no model was called)" if dry else f" ({model})"))
    print(f"{'action':<16}{'calls':>6}{'ok':>5}{'in/call':>9}{'out/call':>9}" + ("" if dry else f"{'$/request':>11}{'credits':>9}{'$/credit':>10}"))
    out = {}
    for kind in [*AI_CREDIT_COSTS, "agent"]:
        rows = [c for c in calls.get(kind, []) if c["in"] is not None]
        if not rows:
            print(f"{kind:<16} no usable calls")
            continue
        t_in, t_out = sum(c["in"] for c in rows), sum(c["out"] for c in rows)
        usd = (t_in * price_in + t_out * price_out) / 1e6 / repeats  # a repair round is part of the request's cost
        for c in rows:  # the agent caches its prompt: cached tokens cost less to read and more to write
            if c["usage"]:
                usd += (c["usage"]["cache_read"] * (CACHE_READ[model] - price_in) + c["usage"]["cache_write"] * price_in * 0.25) / 1e6 / repeats
        credits = AI_CREDIT_COSTS.get(kind)  # the agent isn't priced yet
        line = f"{kind:<16}{len(rows):>6}{sum(c['status'] == 'ok' for c in rows):>5}{t_in / len(rows):>9.0f}{t_out / len(rows):>9.0f}"
        print(line + ("" if dry else f"{usd:>11.4f}{credits or '-':>9}" + (f"{usd / credits:>10.4f}" if credits else "")))
        out[kind] = {"usd_per_request": None if dry else usd, "credits": credits, "calls": rows}
    return out


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--model", choices=PRICES, default="claude-opus-5-6")
    p.add_argument("--repeats", type=int, default=2)
    p.add_argument("--size", choices=SIZES, help="measure one workspace size only, so the two can run side by side")
    p.add_argument("--out")
    a = p.parse_args()

    from app import ai
    from app.config import get_settings

    s = get_settings()
    s.data_dir, s.ai_model, s.ask_agent_enabled = tempfile.mkdtemp(), a.model, True
    if a.dry_run:
        s.anthropic_api_key = "dry-run"
        client = fake_client([])
        ai._get_client = lambda: client
    elif not s.anthropic_api_key:
        sys.exit("ANTHROPIC_API_KEY isn't set. Add it to backend/.env, or use --dry-run.")

    result = {"model": a.model, "dry_run": a.dry_run}
    for size in [a.size] if a.size else SIZES:
        name, extra = SIZES[size]
        result[name] = report(name, measure(extra, a.repeats), a.repeats, a.model, a.dry_run)
    if a.out:
        Path(a.out).write_text(json.dumps(result, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
