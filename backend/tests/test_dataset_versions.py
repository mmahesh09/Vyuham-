"""Dataset versions (time travel), restore and clone: app/versions.py and the routes in app/routers/datasets.py."""

import os

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import AccessGrant, LineageEdge
from app.routers.datasets import parquet_path
from app.versions import folder
from tests.conftest import set_role
from tests.test_datasets import sign_in, upload

V1 = b"Client,Amount\nAcme,100\nBolt,250\n"
V2 = b"Client,Amount\nAcme,100\nBolt,250\nCorr,75\n"
V3 = b"Client,Amount\nZed,1\n"


def replace(client, ds_id, data):
    r = client.put(f"/datasets/{ds_id}/file", files={"file": ("sales.csv", data, "text/csv")})
    assert r.status_code == 200, r.text
    return r.json()


def test_replacing_data_keeps_the_old_file_as_a_version(client, engine):
    sign_in(client, engine)
    ds = upload(client, data=V1).json()
    assert [v["current"] for v in client.get(f"/datasets/{ds['id']}/versions").json()] == [True]  # nothing replaced yet

    replace(client, ds["id"], V2)
    versions = client.get(f"/datasets/{ds['id']}/versions").json()
    assert [(v["current"], v["row_count"]) for v in versions] == [(True, 3), (False, 2)]
    assert versions[1]["columns"] == ["Client", "Amount"] and versions[1]["replaced_at"]


def test_restore_brings_back_the_old_data_and_can_be_undone(client, engine):
    ws = sign_in(client, engine)
    ds = upload(client, data=V1).json()
    replace(client, ds["id"], V2)
    old = client.get(f"/datasets/{ds['id']}/versions").json()[1]["id"]

    r = client.post(f"/datasets/{ds['id']}/versions/{old}/restore")
    assert r.status_code == 200, r.text
    assert r.json()["row_count"] == 2
    assert pd.read_parquet(parquet_path(ws, ds["id"]))["Client"].tolist() == ["Acme", "Bolt"]
    # The 3-row data the restore replaced is a version now, so the restore can be undone.
    assert 3 in [v["row_count"] for v in client.get(f"/datasets/{ds['id']}/versions").json() if not v["current"]]


def test_only_the_newest_versions_are_kept(client, engine, monkeypatch):
    ws = sign_in(client, engine)
    monkeypatch.setattr(get_settings(), "dataset_versions_kept", 2)
    ds = upload(client, data=V1).json()
    for data in (V2, V3, V1, V2):
        replace(client, ds["id"], data)
    assert len(list(folder(parquet_path(ws, ds["id"])).glob("*.parquet"))) == 2


def test_a_bad_version_id_is_not_found(client, engine):
    sign_in(client, engine)
    ds = upload(client).json()
    for bad in ("..", "20260101T000000000000-zzzzzz", "nope"):
        assert client.post(f"/datasets/{ds['id']}/versions/{bad}/restore").status_code == 404


def test_viewers_cant_see_or_restore_versions(client, engine):
    sign_in(client, engine)
    ds = upload(client).json()
    set_role(engine, role="viewer")
    assert client.get(f"/datasets/{ds['id']}/versions").status_code == 403


def test_clone_shares_the_file_and_keeps_access_rules(client, engine):
    ws = sign_in(client, engine)
    ds = upload(client).json()
    with Session(engine) as s:
        s.add(AccessGrant(workspace_id=ws, dataset_id=ds["id"], column="Amount", role="viewer", access="masked"))
        s.commit()

    r = client.post(f"/datasets/{ds['id']}/clone")
    assert r.status_code == 201, r.text
    clone = r.json()
    assert clone["name"] == "sales (copy)" and clone["row_count"] == 2
    assert clone["origin"] == {"kind": "clone", "from": ds["id"]}
    assert os.path.samefile(parquet_path(ws, ds["id"]), parquet_path(ws, clone["id"]))  # no copy
    with Session(engine) as s:
        grants = s.scalars(select(AccessGrant).where(AccessGrant.dataset_id == clone["id"])).all()
        assert [(g.column, g.role, g.access) for g in grants] == [("Amount", "viewer", "masked")]
        assert s.scalars(select(LineageEdge.from_id).where(LineageEdge.to_id == clone["id"])).all() == [ds["id"]]

    # Replacing the original's data leaves the clone's as it was.
    replace(client, ds["id"], V2)
    assert len(pd.read_parquet(parquet_path(ws, clone["id"]))) == 2


def test_clone_of_an_earlier_version(client, engine):
    sign_in(client, engine)
    ds = upload(client, data=V1).json()
    replace(client, ds["id"], V2)
    old = client.get(f"/datasets/{ds['id']}/versions").json()[1]["id"]
    clone = client.post(f"/datasets/{ds['id']}/clone", params={"version": old}).json()
    assert clone["row_count"] == 2 and clone["origin"]["version"] == old


def test_deleting_a_dataset_deletes_its_versions(client, engine):
    ws = sign_in(client, engine)
    ds = upload(client, data=V1).json()
    replace(client, ds["id"], V2)
    where = folder(parquet_path(ws, ds["id"]))
    assert where.exists()
    assert client.delete(f"/datasets/{ds['id']}").status_code == 204
    assert not where.exists()
