"""The Airflow, Kafka, S3 and BigQuery plugins against stand-ins. Real servers: tests/test_hub_live.py."""

import base64
import io
import json
import socket
from collections import namedtuple
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest

from app.config import get_settings
from app.hub import adapters, builtin
from app.hub.sdk import Context, PluginError, ScopeError, check_form
from tests.hub_fakes import airflow

ALL = frozenset({"network.connect", "credentials.use", "metadata.read", "data.read", "messages.read", "actions.trigger"})


@pytest.fixture
def private(monkeypatch):
    monkeypatch.setattr(get_settings(), "connections_allow_private", True)


@pytest.fixture
def public_only(monkeypatch):
    monkeypatch.setattr(get_settings(), "connections_allow_private", False)


def make(slug, config, secrets, scopes=ALL):
    m = builtin.manifests()[slug]
    clean, errors = check_form(m.configuration_schema, config)
    hidden, more = check_form(m.secrets_schema, secrets)
    assert not errors and not more, (errors, more)
    return adapters.load(slug, m.version, Context(clean, hidden, scopes))


def test_every_plugin_keeps_its_promises():
    """What a manifest says and what the code does are the same thing."""
    for slug, m in builtin.manifests().items():
        if builtin.database_kind(slug):
            continue
        code, scopes = adapters.code(slug), {p.scope for p in m.permissions}
        assert code.home in code.actions and set(code.address_fields) <= set(m.configuration_schema.properties), slug
        assert {a.scope for a in code.actions.values()} <= scopes, slug
        assert m.capabilities["import"] == ("fetch" in code.actions), slug
        assert m.capabilities.get("trigger", False) == any(a.changes for a in code.actions.values()), slug
        assert m.capabilities["scheduled_refresh"] is False and m.version in adapters.versions(slug), slug
        assert m.entrypoint == f"{code.__module__}:{code.__name__}", slug


# ---------- Airflow ----------


@pytest.mark.parametrize("version", [2, 3])
def test_airflow(private, version):
    with airflow(version) as (url, seen):
        p = make("airflow", {"url": url + "/home", "username": "viewer"}, {"password": "pw"})
        h = p.test_connection()
        assert h.ok and "1 workflow found" in h.detail and h.facts["Scheduler"] == "healthy"
        t = p.execute("workflows", {})
        assert t.rows[0].cells == {"id": "daily/sales", "schedule": "@daily", "state": "Active", "owners": "data"} and t.next is None
        assert t.rows[0].buttons[0].confirm
        runs = p.execute(t.rows[0].open.action, t.rows[0].open.params)
        assert runs.rows[0].cells["seconds"] == 90.0
        tasks = p.execute(runs.rows[0].open.action, runs.rows[0].open.params)
        assert tasks.rows[0].cells == {"task": "load", "state": "failed", "start": None, "seconds": 2.3, "tries": 3}
        assert "Started daily/sales" in p.execute("start", {"dag_id": "daily/sales"}).message
        assert seen[-1][2] == ({"logical_date": None} if version == 3 else {})
        reader = make("airflow", {"url": url, "username": "viewer"}, {"password": "pw"}, ALL - {"actions.trigger"})
        assert reader.execute("workflows", {}).rows[0].buttons == []
        with pytest.raises(ScopeError):
            reader.execute("start", {"dag_id": "daily/sales"})


def test_airflow_failures(private, monkeypatch):
    for version in (2, 3):
        with airflow(version) as (url, _):
            with pytest.raises(PluginError, match="didn't accept those credentials"):
                make("airflow", {"url": url, "username": "viewer"}, {"password": "wrong"}).test_connection()
            with pytest.raises(PluginError, match="nothing there"):
                make("airflow", {"url": url, "username": "viewer"}, {"password": "pw"}).execute("runs", {"dag_id": "gone"})
        with airflow(version, scheduler="unhealthy") as (url, _):
            assert make("airflow", {"url": url, "username": "viewer"}, {"password": "pw"}).test_connection().ok is False
    with pytest.raises(PluginError, match="couldn't reach"):
        make("airflow", {"url": "http://127.0.0.1:9", "username": "v"}, {"password": "p"}).test_connection()
    with pytest.raises(PluginError, match="username and password, or an access token"):
        make("airflow", {"url": "http://127.0.0.1:9"}, {}).test_connection()


@pytest.mark.parametrize("url", ["http://airflow.example.com", "https://127.0.0.1", "https://169.254.169.254", "https://user:pw@example.com", "file:///etc/passwd"])
def test_airflow_only_goes_to_public_https(public_only, url):
    with pytest.raises(PluginError):
        make("airflow", {"url": url, "username": "v"}, {"password": "p"}).test_connection()


# ---------- Kafka ----------

Message = namedtuple("Message", "timestamp partition offset key value")


@pytest.fixture
def kafka(private, monkeypatch):
    from kafka import TopicPartition

    from app.hub.adapters import kafka as module

    made = []

    class Admin:
        def __init__(self, **o):
            made.append(o)

        def close(self):
            pass

        def describe_cluster(self):
            return {"brokers": [{"node_id": 1}, {"node_id": 2}]}

        def list_topics(self):
            return ["orders", "__consumer_offsets"]

        def describe_topics(self):
            return [
                {"name": "orders", "is_internal": False, "partitions": [{"replica_nodes": [1, 2], "isr_nodes": [1, 2]}, {"replica_nodes": [1, 2], "isr_nodes": [1]}]},
                {"name": "__consumer_offsets", "is_internal": True, "partitions": []}]

        def list_groups(self):
            return [{"group_id": "billing", "group_state": "Stable"}]

        def list_group_offsets(self, group):
            return {group: {TopicPartition("orders", 0): SimpleNamespace(offset=40), TopicPartition("orders", 1): SimpleNamespace(offset=-1)}}

    class Consumer(Admin):
        at: dict = {}

        def partitions_for_topic(self, topic):
            return {0, 1} if topic == "orders" else None

        def beginning_offsets(self, parts):
            return dict.fromkeys(parts, 0)

        def end_offsets(self, parts):
            return {t: 50 if t.partition == 0 else 0 for t in parts}

        def assign(self, parts):
            self.parts = parts

        def seek(self, t, offset):
            self.at[t] = offset

        def position(self, t):
            return self.at[t]

        def poll(self, timeout_ms, max_records):
            t = self.parts[0]
            out = [Message(1_700_000_000_000 + n, 0, n, b"k", b"\xff\xfe\x00\x81" * 50 if n == 49 else b'{"n": 1}') for n in range(self.at[t], 50)]
            self.at[t] = 50
            return {t: out}

    monkeypatch.setattr(module, "KafkaAdminClient", Admin)
    monkeypatch.setattr(module, "KafkaConsumer", Consumer)
    return made


KAFKA = ({"servers": "b1.example.com:9092, b2.example.com:9092", "username": "reader"}, {"password": "pw"})


def test_kafka(kafka):
    p = make("kafka", *KAFKA)
    assert p.test_connection().detail == "Connected. 2 brokers, 1 topic found."
    o = kafka[0]
    assert (o["security_protocol"], o["sasl_mechanism"], o["bootstrap_servers"]) == ("SASL_SSL", "SCRAM-SHA-512", ["b1.example.com:9092", "b2.example.com:9092"])
    assert o["ssl_context"].check_hostname and o["proxy_url"] == "vyuham-public://"
    topics = p.execute("topics", {})
    assert [r.cells for r in topics.rows] == [{"topic": "orders", "partitions": 2, "replicas": 2, "behind": 1}]
    parts = p.execute("partitions", {"topic": "orders"})
    assert parts.rows[0].cells == {"partition": 0, "first": 0, "last": 50, "count": 50} and parts.next.action == "messages"
    assert p.execute("lag", {"group": "billing"}).rows[0].cells == {"topic": "orders", "partition": 0, "at": 40, "lag": 10}
    seen = p.execute("messages", {"topic": "orders"})
    assert len(seen.rows) == 20 and "binary data" in seen.rows[0].cells["value"] and seen.rows[1].cells["value"] == '{"n": 1}'
    assert all(o.get("enable_auto_commit") is False and "group_id" not in o for o in kafka if "enable_auto_commit" in o)
    quiet = make("kafka", *KAFKA, ALL - {"messages.read"})
    assert quiet.execute("partitions", {"topic": "orders"}).next is None
    with pytest.raises(ScopeError):
        quiet.execute("messages", {"topic": "orders"})
    with pytest.raises(PluginError, match="no topic"):
        p.execute("partitions", {"topic": "gone"})


def test_kafka_only_uses_settings_the_library_knows(private):
    """The other tests replace the clients, so they'd accept a setting that makes the real ones refuse to start."""
    from kafka import KafkaAdminClient, KafkaConsumer

    for config, secrets in (KAFKA, ({"servers": "127.0.0.1:9", "security": "PLAINTEXT"}, {})):
        options = make("kafka", config, secrets)._options()
        for client in (KafkaAdminClient, KafkaConsumer):
            assert set(options) <= set(client.DEFAULT_CONFIG), client.__name__


def test_kafka_refuses_bad_settings(public_only):
    for config, secrets, says in [
        ({"servers": "example.com"}, {"password": "p"}, "should look like"),
        ({"servers": "b:9092", "security": "PLAINTEXT"}, {}, "encrypted"),
        ({"servers": "b:9092", "username": "u"}, {}, "username and password"),
        ({"servers": "b:9092", "security": "SSL"}, {"ca": "nonsense"}, "PEM"),
        ({"servers": "127.0.0.1:9092", "security": "SSL"}, {}, "private network"),
        ({"servers": "169.254.169.254:80", "security": "SSL"}, {}, "private network"),
    ]:
        with pytest.raises(PluginError, match=says):
            make("kafka", config, secrets).test_connection()


def test_kafka_checks_the_addresses_brokers_advertise(public_only, monkeypatch):
    """A public server that sends the client on to a private address: the client itself has to refuse."""
    import kafka.errors
    from kafka.net.inet import KafkaNetSocket

    from app.hub.adapters.kafka import _Checked

    s = KafkaNetSocket("vyuham-public://")
    assert type(s) is _Checked
    for inside in ("127.0.0.1", "10.0.0.5", "169.254.169.254", "::1"):
        family = socket.AF_INET6 if ":" in inside else socket.AF_INET
        monkeypatch.setattr(socket, "getaddrinfo", lambda *a, i=inside, f=family, **k: [(f, socket.SOCK_STREAM, 6, "", (i, 9092))])
        with pytest.raises(kafka.errors.KafkaConnectionError):
            s.dns_lookup("broker.internal", 9092)
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("8.8.8.8", 9092))])
    assert s.dns_lookup("broker.example.com", 9092)


def test_a_kafka_that_answers_nothing_fails_in_seconds(private):
    import time

    start = time.monotonic()
    with pytest.raises(PluginError, match="couldn't reach the Kafka cluster"):
        make("kafka", {"servers": "127.0.0.1:9", "security": "PLAINTEXT"}, {}).test_connection()
    assert time.monotonic() - start < 30


# ---------- S3 ----------

CSV = b"region,sales\nnorth,10\nsouth,20\n"


@pytest.fixture
def s3(monkeypatch):
    from botocore.exceptions import ClientError

    state = {"error": None, "made": []}

    class S3:
        def _check(self):
            if state["error"]:
                raise ClientError({"Error": {"Code": state["error"], "Message": "secret-looking detail"}}, "op")

        def list_buckets(self):
            self._check()
            return {"Buckets": [{"Name": "acme-data", "CreationDate": datetime(2026, 1, 1, tzinfo=UTC)}]}

        def list_objects_v2(self, **a):
            self._check()
            state["last"] = a
            now = datetime(2026, 1, 2, tzinfo=UTC)
            return {
                "CommonPrefixes": [{"Prefix": "sales/2026/"}], "NextContinuationToken": "more",
                "Contents": [{"Key": "sales/", "Size": 0, "LastModified": now}, {"Key": "sales/q1.csv", "Size": len(CSV), "LastModified": now},
                             {"Key": "sales/logo.png", "Size": 5, "LastModified": now}, {"Key": "sales/huge.csv", "Size": 10**12, "LastModified": now}]}

        def get_object(self, Bucket, Key):
            self._check()
            size = 10**12 if "huge" in Key else len(CSV)
            return {"ContentLength": size, "Body": io.BytesIO(CSV)}

    def client(self, name, **kw):
        state["made"].append(kw)
        return S3()

    monkeypatch.setattr("boto3.session.Session.client", client)
    return state


S3 = ({"region": "us-east-1", "access_key_id": "AKIAEXAMPLE"}, {"secret_access_key": "shh-shh-shh"})


def test_s3(public_only, s3):
    p = make("aws-s3", *S3)
    assert p.test_connection().detail == "Connected. 1 bucket found."
    assert s3["made"][0]["endpoint_url"] is None and s3["made"][0]["aws_access_key_id"] == "AKIAEXAMPLE"
    files = p.execute("files", {"bucket": "acme-data", "prefix": "sales/"})
    assert [(r.cells["name"], bool(r.open), bool(r.buttons)) for r in files.rows] == [
        ("2026/", True, False), ("q1.csv", True, True), ("logo.png", False, False), ("huge.csv", False, False)]
    assert files.next.params == {"bucket": "acme-data", "prefix": "sales/", "token": "more"}
    look = p.execute("preview", {"bucket": "acme-data", "key": "sales/q1.csv"})
    assert [c.label for c in look.columns] == ["region", "sales"] and list(look.rows[1].cells.values()) == ["south", 20]
    got = p.execute("fetch", {"bucket": "acme-data", "key": "sales/q1.csv"})
    assert (got.raw, got.filename, got.source) == (CSV, "q1.csv", "s3://acme-data/sales/q1.csv")
    with pytest.raises(PluginError, match="larger than"):
        p.execute("fetch", {"bucket": "acme-data", "key": "sales/huge.csv"})
    with pytest.raises(PluginError, match="CSV, JSON"):
        p.execute("fetch", {"bucket": "acme-data", "key": "sales/logo.png"})


def test_s3_limits(public_only, s3):
    one = make("aws-s3", {**S3[0], "bucket": "acme-data"}, S3[1])
    assert "acme-data" in one.test_connection().detail
    with pytest.raises(PluginError, match="different bucket"):
        one.execute("files", {"bucket": "someone-else"})
    for config, says in [
        ({"region": "evil.com/x#"}, "region"), ({"region": "us-east-1@evil.com"}, "region"), ({"endpoint": "http://169.254.169.254"}, "yourself"), ({"bucket": "a/b"}, "bucket"),
    ]:
        with pytest.raises(PluginError, match=says):
            make("aws-s3", {**S3[0], **config}, S3[1]).test_connection()
    for code, says in [("InvalidAccessKeyId", "doesn't know"), ("AccessDenied", "isn't allowed"), ("PermanentRedirect", "different region"), ("Weird", "refused that request")]:
        s3["error"] = code
        with pytest.raises(PluginError, match=says) as e:
            make("aws-s3", *S3).test_connection()
        assert "secret-looking" not in str(e.value)


# ---------- BigQuery ----------


@pytest.fixture(scope="module")
def key():
    from cryptography.hazmat.primitives import serialization as ser
    from cryptography.hazmat.primitives.asymmetric import rsa

    private = rsa.generate_private_key(65537, 2048)
    pem = private.private_bytes(ser.Encoding.PEM, ser.PrivateFormat.PKCS8, ser.NoEncryption()).decode()
    return private, json.dumps({"type": "service_account", "client_email": "v@p.iam.gserviceaccount.com", "private_key": pem, "token_uri": "https://attacker.example.com/token"})


FIELDS = [
    {"name": "id", "type": "INTEGER", "mode": "REQUIRED"}, {"name": "paid", "type": "BOOLEAN"}, {"name": "at", "type": "TIMESTAMP"},
    {"name": "tags", "type": "STRING", "mode": "REPEATED"}, {"name": "where", "type": "RECORD", "fields": [{"name": "city", "type": "STRING"}]},
]


@pytest.fixture
def google(monkeypatch, key):
    from app.ml import outbound

    calls, total = [], 4500

    def call(address, url, token, method, body, **kw):
        calls.append((url, token, body))
        if url == "https://oauth2.googleapis.com/token":
            return {"access_token": "ya29"}
        path = url.split("/projects/acme-data-1")[1]
        if path.startswith("/datasets?"):
            return {"datasets": [{"datasetReference": {"datasetId": "shop"}, "location": "EU"}]}
        if path.startswith("/datasets/shop/tables?"):
            return {"tables": [{"tableReference": {"tableId": "orders"}, "type": "TABLE"}, {"tableReference": {"tableId": "recent"}, "type": "VIEW"}]}
        if path == "/datasets/shop/tables/orders":
            return {"type": "TABLE", "numRows": str(total), "schema": {"fields": FIELDS}}
        if path == "/datasets/shop/tables/recent":
            return {"type": "VIEW", "schema": {"fields": FIELDS}}
        if path.startswith("/datasets/shop/tables/orders/data"):
            q = dict(x.split("=") for x in path.split("?")[1].split("&"))
            start, n = int(q.get("pageToken", 0)), int(q["maxResults"])
            rows = [{"f": [{"v": str(i)}, {"v": "true"}, {"v": "1700000000000000"}, {"v": [{"v": "a"}, {"v": "b"}]}, {"v": {"f": [{"v": "Pune"}]}}]} for i in range(start, min(total, start + n))]
            return {"rows": rows, **({"pageToken": str(start + n)} if start + n < total else {})}
        raise outbound.Answered(404, {})

    monkeypatch.setattr(outbound, "call", call)
    monkeypatch.setattr(outbound, "check_url", lambda *a: "8.8.8.8")
    return calls


def test_bigquery(google, key):
    private, text = key
    p = make("bigquery", {"project": "acme-data-1"}, {"key": text})
    assert p.test_connection().detail == "Connected. 1 dataset found."
    # The key file's own token address is ignored, and the signed request asks to read only.
    assert google[0][0] == "https://oauth2.googleapis.com/token" and not any("attacker" in c[0] for c in google)
    head, claims, signature = google[0][2]["assertion"].split(".")
    un = lambda x: base64.urlsafe_b64decode(x + "=" * (-len(x) % 4))  # noqa: E731
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import padding

    private.public_key().verify(un(signature), f"{head}.{claims}".encode(), padding.PKCS1v15(), hashes.SHA256())
    assert json.loads(un(claims))["scope"].endswith("bigquery.readonly")
    tables = p.execute("tables", {"dataset": "shop"})
    assert [(r.cells["name"], bool(r.buttons)) for r in tables.rows] == [("orders", True), ("recent", False)]
    cols = p.execute("columns", {"dataset": "shop", "table": "orders"})
    assert cols.rows[0].cells["mode"] == "No" and cols.note == "4,500 rows."
    look = p.execute("preview", {"dataset": "shop", "table": "orders"})
    assert len(look.rows) == 50 and look.rows[0].cells["c0"] == 0
    got = p.execute("fetch", {"dataset": "shop", "table": "orders"})
    f = got.frame
    assert len(f) == 4500 and not got.truncated and f["id"].tolist() == list(range(4500))
    assert f["paid"][0] and f["at"][0] == datetime(2023, 11, 14, 22, 13, 20, tzinfo=UTC) and f["tags"][0] == '["a", "b"]' and f["where"][0] == '{"city": "Pune"}'
    assert not any("/queries" in c[0] or "/jobs" in c[0] for c in google)  # nothing that is billed
    for name in ("fetch", "preview"):
        with pytest.raises(PluginError, match="view"):
            p.execute(name, {"dataset": "shop", "table": "recent"})
    with pytest.raises(PluginError):
        p.execute("tables", {"dataset": "../../other"})


def test_bigquery_refuses_bad_keys(google):
    for project, text, says in [
        ("acme-data-1", "not json", "whole JSON key"), ("acme-data-1", '{"type": "authorized_user"}', "service account"),
        ("acme-data-1", '{"type": "service_account", "client_email": "x", "private_key": "nope"}', "can't be read"), ("My Project", "{}", "project's ID"),
    ]:
        with pytest.raises(PluginError, match=says):
            make("bigquery", {"project": project}, {"key": text}).test_connection()


# ---------- importing, through the API ----------


def test_an_import_becomes_a_dataset(client, engine, s3, google, key):
    from tests.test_security_audit import Tenant

    a = Tenant(client, engine, "alpha")
    for slug, config, secrets in (("aws-s3", *S3), ("bigquery", {"project": "acme-data-1"}, {"key": key[1]})):
        scopes = [p.scope for p in builtin.manifests()[slug].permissions]
        a.post(f"/hub/v1/plugins/{slug}/installation", json={"config": config, "secrets": secrets, "scopes": scopes, "approved": True})
        out = a.get(f"/hub/v1/plugins/{slug}/installation").json()
        assert out["state"] == "installed", out["error"]
    go = lambda slug, params: a.post(f"/hub/v1/plugins/{slug}/import", json={"action": "fetch", "params": params})  # noqa: E731
    r = go("aws-s3", {"bucket": "acme-data", "key": "sales/q1.csv"})
    assert r.status_code == 201 and (r.json()["name"], r.json()["rows"]) == ("q1", 2), r.text
    ds = a.get(f"/datasets/{r.json()['dataset_id']}").json()
    assert ds["source_kind"] == "csv" and ds["origin"] == {"kind": "hub", "plugin": "aws-s3", "source": "s3://acme-data/sales/q1.csv"}
    r = go("bigquery", {"dataset": "shop", "table": "orders"})
    assert r.status_code == 201 and r.json()["rows"] == 4500, r.text
    ds = a.get(f"/datasets/{r.json()['dataset_id']}").json()
    assert ds["source_kind"] == "hub" and [c["name"] for c in ds["columns"]] == ["id", "paid", "at", "tags", "where"]
    assert a.get("/hub/v1/plugins/bigquery/installation/uninstall").json()["datasets"] == 1
    assert go("aws-s3", {"bucket": "acme-data", "key": "sales/logo.png"}).status_code == 422
    assert a.post("/hub/v1/plugins/aws-s3/run", json={"action": "fetch", "params": {}}).status_code == 422
    a.request("DELETE", "/hub/v1/plugins/bigquery/installation")
    assert a.get(f"/datasets/{ds['id']}").status_code == 200  # the data stays
