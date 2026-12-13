"""Load a demo organization into the database: a workspace, the docs/demo datasets and a dashboard.

The demo belongs to an account that already exists. Sign up in the app first (Better Auth owns users and
password hashing), then run this with that email. Running it again changes nothing: the organization is found
by its creation key, and datasets and the dashboard by name.

    python database/dbctl.py seed --email you@example.com      # usual way (Docker or native)
    python database/seed/demo.py --email you@example.com        # direct: uses the backend's DATABASE_URL and DATA_DIR
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
# The backend package: ../backend from a checkout, or the working directory inside the backend container (/app).
for _p in (ROOT / "backend", Path.cwd()):
    if (_p / "app").is_dir():
        sys.path.insert(0, str(_p))
        break

from sqlalchemy import func, select  # noqa: E402

from app import tenancy  # noqa: E402
from app.auth_tables import user_table  # noqa: E402
from app.db import SessionLocal  # noqa: E402
from app.ingest import ingest, write_parquet  # noqa: E402
from app.models import Chart, Dashboard, Dataset, Organization, Workspace  # noqa: E402
from app.routers.datasets import parquet_path, source_kind_for  # noqa: E402
from app.schemas import ChartSpecIn  # noqa: E402

CREATION_KEY = "demo-seed"
DATASETS = ("sales.csv", "orders.csv", "customers.csv")
DASHBOARD = "Sales overview"


def _user_id(db, email: str) -> str:
    row = db.execute(select(user_table.c.id).where(func.lower(user_table.c.email) == email.lower())).first()
    if row is None:
        sys.exit(f"No account for {email}. Sign up in the app first (http://localhost:3000), then run this again.")
    return row.id


def _workspace(db, user_id: str) -> Workspace:
    org = db.scalar(select(Organization).where(Organization.created_by == user_id, Organization.creation_key == CREATION_KEY))
    if org is None:
        _, ws = tenancy.create_organization(
            db, user_id, "Demo Company", "Demo workspace", creation_key=CREATION_KEY, completed=True,
        )
        print(f"created organization 'Demo Company' and workspace {ws.id}")
        return ws
    ws = db.scalar(select(Workspace).where(Workspace.organization_id == org.id, Workspace.is_default.is_(True)))
    print(f"organization 'Demo Company' already exists; workspace {ws.id}")
    return ws


def _dataset(db, ws: Workspace, user_id: str, path: Path, new_files: list[Path]) -> Dataset:
    name = path.stem.capitalize()
    existing = db.scalar(select(Dataset).where(Dataset.workspace_id == ws.id, Dataset.name == name))
    if existing is not None:
        print(f"  dataset {name}: already there")
        return existing
    result = ingest(path.read_bytes(), path.name)
    ds = Dataset(
        workspace_id=ws.id, created_by=user_id, name=name, source_filename=path.name,
        source_kind=source_kind_for(path.name), row_count=len(result.frame),
        columns=[c.as_dict() for c in result.columns], file_size=0, layer="gold",
    )
    db.add(ds)
    db.flush()  # assigns the id the Parquet file is named after
    target = parquet_path(ws.id, ds.id)
    new_files.append(target)
    ds.file_size = write_parquet(result.frame, target)
    print(f"  dataset {name}: {ds.row_count} rows")
    return ds


def _dashboard(db, ws: Workspace, user_id: str, sales: Dataset) -> None:
    if db.scalar(select(Dashboard).where(Dashboard.workspace_id == ws.id, Dashboard.name == DASHBOARD)):
        print(f"  dashboard {DASHBOARD}: already there")
        return
    cols = {c["name"].lower(): c["name"] for c in sales.columns}
    amount, region, date = cols["amount"], cols["region"], cols["date"]
    revenue = [{"field": amount, "agg": "sum"}]
    charts = [
        ("kpi", {"dataset": sales.id, "metrics": revenue, "chartType": "kpi", "title": "Total revenue"}),
        ("card", {"dataset": sales.id, "metrics": revenue, "groupBy": date, "dateBucket": "month", "chartType": "line", "title": "Revenue by month"}),
        ("card", {"dataset": sales.id, "metrics": revenue, "groupBy": region, "chartType": "bar", "sort": "value_desc", "title": "Revenue by region"}),
    ]
    dash = Dashboard(workspace_id=ws.id, name=DASHBOARD, description="Seeded demo data (database/seed/demo.py)",
                     date_fields={sales.id: date}, filter_columns=[region], created_by=user_id, updated_by=user_id)
    db.add(dash)
    db.flush()
    for i, (kind, spec) in enumerate(charts):
        valid = ChartSpecIn(**spec).model_dump(exclude_none=True)  # the same check the API applies
        db.add(Chart(dashboard_id=dash.id, workspace_id=ws.id, dataset_id=sales.id, spec=valid, kind=kind, position=i))
    print(f"  dashboard {DASHBOARD}: {len(charts)} charts")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--email", required=True, help="the account (already signed up) that owns the demo")
    ap.add_argument("--demo-dir", type=Path, default=ROOT / "docs" / "demo", help="folder with the demo CSV files")
    args = ap.parse_args()

    db = SessionLocal()
    tenancy.bypass(db)  # seeding spans the new workspace before any request binds one
    new_files: list[Path] = []  # removed again if the transaction fails, as the upload route does
    try:
        user_id = _user_id(db, args.email)
        ws = _workspace(db, user_id)
        datasets = {}
        for name in DATASETS:
            datasets[name] = _dataset(db, ws, user_id, args.demo_dir / name, new_files)
        _dashboard(db, ws, user_id, datasets["sales.csv"])
        db.commit()
    except BaseException:
        db.rollback()
        for f in new_files:
            f.unlink(missing_ok=True)
        raise
    finally:
        db.close()
    print(f"done: sign in as {args.email} and open 'Demo workspace'")


if __name__ == "__main__":
    main()
