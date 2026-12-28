"""S3 file and report storage. The round trips run against a local S3 (MiniStack) and are skipped unless
S3_TEST_ENDPOINT is set.

    pip install ministack && ministack            # or: docker compose --profile dev up s3
    S3_TEST_ENDPOINT=http://localhost:4566 pytest tests/test_storage_s3.py
"""

import os

import pytest

ENDPOINT = os.environ.get("S3_TEST_ENDPOINT")
needs_s3 = pytest.mark.skipif(not ENDPOINT, reason="set S3_TEST_ENDPOINT to run against a local S3")
BUCKET = "vyuham-reports-test"


@pytest.fixture
def s3_storage(monkeypatch):
    boto3 = pytest.importorskip("boto3")
    from app.config import get_settings
    from app.reports import storage

    s = get_settings()
    for attr, value in {
        "report_storage": "s3",
        "s3_bucket": BUCKET,
        "s3_endpoint_url": ENDPOINT,
        "s3_region": "us-east-1",
        "s3_access_key": "test",
        "s3_secret_key": "test",
    }.items():
        monkeypatch.setattr(s, attr, value)
    client = boto3.client("s3", endpoint_url=ENDPOINT, region_name="us-east-1", aws_access_key_id="test", aws_secret_access_key="test")
    try:
        client.create_bucket(Bucket=BUCKET)
    except client.exceptions.BucketAlreadyOwnedByYou:
        pass
    storage._storage.cache_clear()
    yield storage.get_storage()
    storage._storage.cache_clear()


@needs_s3
def test_s3_round_trip(s3_storage, tmp_path):
    from app.reports.storage import S3Storage

    assert isinstance(s3_storage, S3Storage)
    src = tmp_path / "report.csv"
    src.write_bytes(b"Region,Amount\nNorth,100\n" * 20_000)  # ~480 KB: more than one stream chunk
    key = "ws1/run1.csv"

    s3_storage.put(key, str(src))
    assert s3_storage.local_path(key) is None  # downloads stream from S3, never a local path
    assert s3_storage.read(key) == src.read_bytes()
    assert b"".join(s3_storage.stream(key)) == src.read_bytes()

    s3_storage.delete(key)
    with pytest.raises(Exception):
        s3_storage.read(key)


def test_every_client_puts_the_bucket_in_the_path(monkeypatch, tmp_path):
    """Neon has no bucket.host addresses, so an AWS setting on the machine must not switch them on."""
    from app import files
    from app.config import get_settings
    from app.reports.storage import S3Storage

    s = get_settings()
    host = "https://storage.example.com"
    (tmp_path / "aws").write_text("[default]\ns3 =\n    addressing_style = virtual\n")
    monkeypatch.setenv("AWS_CONFIG_FILE", str(tmp_path / "aws"))
    files._client.cache_clear()
    for attr, value in {"s3_bucket": "vyuham-data", "s3_endpoint_url": host, "s3_access_key": "test", "s3_secret_key": "test"}.items():
        monkeypatch.setattr(s, attr, value)
    for client in (files._client(host, "us-east-1", "test", "test"), S3Storage().client):
        url = client.generate_presigned_url("get_object", Params={"Bucket": "vyuham-data", "Key": "data/a.parquet"})
        assert url.startswith(f"{host}/vyuham-data/data/a.parquet?")
    files._client.cache_clear()


@needs_s3
def test_data_files_survive_losing_the_disk(s3_storage, monkeypatch, tmp_path):
    """What a restart on Render does: DATA_DIR comes back empty, the bucket still has everything."""
    import shutil

    from app import files
    from app.config import get_settings

    s = get_settings()
    monkeypatch.setattr(s, "dataset_storage", "s3")
    monkeypatch.setattr(s, "data_dir", str(tmp_path / "data"))
    files.reset()
    assert files.reachable()
    folder = tmp_path / "data" / "ws1"
    folder.mkdir(parents=True)
    path, content = folder / "sales.parquet", b"rows" * 50_000
    path.write_bytes(content)
    files.save(path)
    assert files.copy(path, folder / "sales.v1.parquet")

    shutil.rmtree(tmp_path / "data")
    files.reset()
    assert files.names(folder, ".parquet") == ["sales.parquet", "sales.v1.parquet"]
    assert files.local(path).read_bytes() == content

    files.remove(path)
    files.remove_tree(folder)
    files.reset()
    assert files.names(folder, ".parquet") == []
    monkeypatch.setattr(s, "s3_bucket", "no-such-bucket")
    assert not files.reachable()
    files.reset()
