"""The upload wizard's API: inspect a file without saving it, then upload with corrections."""

import hashlib
import io
import json
import zipfile
from pathlib import Path

import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

from app.routers.datasets import parquet_path
from tests.conftest import set_role
from tests.test_datasets import sign_in

SEMI = "Région;Montant;Date\nNord;1 200,5;03/04/2026\nSud;980;04/04/2026\nEst;12,3,4;x\n".encode("cp1252")


def _post(client, path, name, data, **form):
    return client.post(path, files={"file": (name, data, "application/octet-stream")}, data=form)


def test_inspect_reports_detection_and_saves_nothing(client, engine):
    ws = sign_in(client, engine)
    body = "\n".join(f"{i},{i * 2}" for i in range(30))
    r = _post(client, "/datasets/inspect", "m.csv", f"a,b\n{body}\n1,2,3\n".encode())
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["report"]["delimiter"] == "," and out["report"]["header"] is True
    assert out["report"]["encoding"] == "utf-8"
    assert out["report"]["bad_row_count"] == 1
    assert out["rows"] == 30 and len(out["preview"]) == 30
    assert out["preview"][0] == {"a": 0, "b": 0}
    assert client.get("/datasets").json() == []
    assert not parquet_path(ws, "x").parent.exists() or not any(parquet_path(ws, "x").parent.iterdir())


def test_inspect_detects_semicolon_and_cp1252(client, engine):
    sign_in(client, engine)
    out = _post(client, "/datasets/inspect", "fr.csv", SEMI).json()
    assert out["report"]["delimiter"] == ";" and out["report"]["encoding"] == "cp1252"
    assert [c["name"] for c in out["columns"]] == ["Région", "Montant", "Date"]


def test_upload_with_mapping_and_overrides(client, engine):
    ws = sign_in(client, engine)
    options = {
        "delimiter": ";",
        "encoding": "cp1252",
        "header": True,
        "mapping": [{"source": "Région", "name": "region"}, {"source": "Date", "skip": True}],
    }
    r = _post(client, "/datasets", "fr.csv", SEMI, options=json.dumps(options))
    assert r.status_code == 201, r.text
    frame = pd.read_parquet(parquet_path(ws, r.json()["id"]))
    assert list(frame.columns) == ["region", "Montant"]
    assert frame["region"].tolist() == ["Nord", "Sud", "Est"]


def test_bad_options_are_a_clear_422(client, engine):
    sign_in(client, engine)
    for options in ['{"delimiter": ":"}', '{"surprise": 1}', "not json", '{"encoding": "rot13"}']:
        r = _post(client, "/datasets/inspect", "a.csv", b"a\n1\n", options=options)
        assert r.status_code == 422, (options, r.text)


def test_parquet_upload_keeps_types_and_selects_columns(client, engine):
    ws = sign_in(client, engine)
    buf = io.BytesIO()
    pq.write_table(pa.table({"zip": ["01234", "99999"], "n": [1, 2], "x": [0.5, 1.5]}), buf)
    raw = buf.getvalue()
    meta = _post(client, "/datasets/inspect", "z.parquet", raw).json()["report"]
    assert {c["name"]: c["type"] for c in meta["columns"]} == {"zip": "string", "n": "int64", "x": "double"}
    r = _post(client, "/datasets", "z.parquet", raw, options=json.dumps({"columns": ["zip", "n"]}))
    assert r.status_code == 201, r.text
    assert r.json()["source_kind"] == "parquet"
    frame = pd.read_parquet(parquet_path(ws, r.json()["id"]))
    assert list(frame.columns) == ["zip", "n"] and frame["zip"].tolist() == ["01234", "99999"]


def test_partitioned_zip_upload(client, engine):
    sign_in(client, engine)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for region, ids in (("eu", [1, 2]), ("us", [3])):
            part = io.BytesIO()
            pq.write_table(pa.table({"id": ids}), part)
            z.writestr(f"region={region}/part-0.parquet", part.getvalue())
    r = _post(client, "/datasets", "orders.zip", buf.getvalue())
    assert r.status_code == 201, r.text
    assert r.json()["row_count"] == 3 and r.json()["source_kind"] == "parquet"
    assert {c["name"] for c in r.json()["columns"]} == {"id", "region"}


def test_traversal_zip_is_rejected(client, engine):
    sign_in(client, engine)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("../../evil.parquet", b"PAR1xxxxPAR1")
    r = _post(client, "/datasets", "evil.zip", buf.getvalue())
    assert r.status_code == 422 and "isn't allowed" in r.json()["detail"]


def test_viewers_cannot_inspect(client, engine):
    sign_in(client, engine)
    set_role(engine, role="viewer")
    r = _post(client, "/datasets/inspect", "a.csv", b"a\n1\n")
    assert r.status_code == 403


# ---------- kept uploads and reprocessing ----------


def _kept(engine):
    from sqlalchemy import select
    from sqlalchemy.orm import Session

    from app.models import UploadedFile

    with Session(engine) as db:
        db.info["rls_bypass"] = True
        return db.scalars(select(UploadedFile).order_by(UploadedFile.created_at)).all()


def test_upload_keeps_the_original_file(client, engine):
    from app.config import get_settings

    sign_in(client, engine)
    r = _post(client, "/datasets", "fr.csv", SEMI, options=json.dumps({"delimiter": ";"}))
    assert r.status_code == 201, r.text
    (row,) = _kept(engine)
    stored = Path(get_settings().data_dir) / row.storage_key
    assert stored.read_bytes() == SEMI
    assert row.sha256 == hashlib.sha256(SEMI).hexdigest() and row.bytes == len(SEMI)
    assert row.options == {"delimiter": ";"} and row.report["encoding"] == "cp1252"
    assert ".." not in row.storage_key and row.storage_key.endswith(".csv")
    info = client.get(f"/datasets/{r.json()['id']}/upload").json()
    assert info["report"]["delimiter"] == ";"


def test_reprocess_reads_the_stored_file_with_new_options(client, engine):
    ws = sign_in(client, engine)
    did = _post(client, "/datasets", "fr.csv", SEMI).json()["id"]
    body = {"mapping": [{"source": "Région", "name": "region"}, {"source": "Montant", "skip": True}]}
    r = client.post(f"/datasets/{did}/reprocess", json=body)
    assert r.status_code == 200, r.text
    assert [c["name"] for c in r.json()["columns"]] == ["region", "Date"]
    frame = pd.read_parquet(parquet_path(ws, did))
    assert list(frame.columns) == ["region", "Date"]
    versions = client.get(f"/datasets/{did}/versions").json()
    assert len(versions) >= 1  # the previous read is kept as a version
    bad = client.post(f"/datasets/{did}/reprocess", json={"mapping": [{"source": "nope"}]})
    assert bad.status_code == 422


def test_reprocess_without_an_upload_is_a_conflict(client, engine):
    sign_in(client, engine)
    did = _post(client, "/datasets", "a.csv", b"a,b\n1,2\n").json()["id"]
    from sqlalchemy.orm import Session

    from app.models import UploadedFile

    with Session(engine) as db:
        db.info["rls_bypass"] = True
        for f in db.query(UploadedFile).all():
            db.delete(f)
        db.commit()
    assert client.post(f"/datasets/{did}/reprocess", json={}).status_code == 409


def test_only_the_newest_uploads_are_kept_and_delete_removes_them(client, engine):
    from app.config import get_settings
    from app.routers.datasets import UPLOADS_KEPT

    sign_in(client, engine)
    did = _post(client, "/datasets", "a.csv", b"a,b\n1,2\n").json()["id"]
    for i in range(UPLOADS_KEPT + 1):
        r = client.put(f"/datasets/{did}/file", files={"file": ("a.csv", f"a,b\n{i},2\n".encode(), "text/csv")})
        assert r.status_code == 200, r.text
    kept = _kept(engine)
    assert len(kept) == UPLOADS_KEPT
    paths = [Path(get_settings().data_dir) / k.storage_key for k in kept]
    assert all(p.exists() for p in paths)
    uploads_dir = paths[0].parent
    assert len(list(uploads_dir.iterdir())) == UPLOADS_KEPT  # pruned files are gone from disk too
    assert client.delete(f"/datasets/{did}").status_code == 204
    assert _kept(engine) == [] and not any(p.exists() for p in paths)


def test_viewers_cannot_read_upload_reports(client, engine):
    sign_in(client, engine)
    did = _post(client, "/datasets", "a.csv", b"a,b\n1,2\n").json()["id"]
    set_role(engine, role="viewer")
    assert client.get(f"/datasets/{did}/upload").status_code == 403
    assert client.post(f"/datasets/{did}/reprocess", json={}).status_code == 403
