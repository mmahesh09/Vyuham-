"""The Airflow and Kafka plugins against real servers. Skipped unless these point at disposable ones (CI starts them):

    TEST_KAFKA_SERVERS=127.0.0.1:9092          without a sign-in
    TEST_AIRFLOW_URL=http://127.0.0.1:8080     with a user `admin` and an unpaused workflow called `smoke`
    TEST_AIRFLOW_PASSWORD=...

A plugin may only be called "Production ready" while these run on every change.
"""

import os
import time
import uuid

import pytest

from app.config import get_settings
from app.hub import adapters
from app.hub.sdk import Context, PluginError

SCOPES = frozenset({"network.connect", "credentials.use", "metadata.read"})


def _need(name: str) -> str:
    value = os.environ.get(name)
    if not value:
        if os.environ.get("REQUIRE_LIVE_HUB"):
            pytest.fail(f"{name} is not set")
        pytest.skip(f"{name} is not set")
    return value


def _load(slug: str, config: dict, secrets: dict, *extra: str):
    return adapters.load(slug, "1.0.0", Context(config, secrets, SCOPES | set(extra)))


@pytest.fixture(autouse=True)
def private_addresses(monkeypatch):
    monkeypatch.setattr(get_settings(), "connections_allow_private", True)


@pytest.fixture(scope="module")
def topic():
    from kafka import KafkaConsumer, KafkaProducer, TopicPartition
    from kafka.admin import KafkaAdminClient, NewTopic
    from kafka.structs import OffsetAndMetadata

    servers, name = _need("TEST_KAFKA_SERVERS"), f"vyuham-live-{uuid.uuid4().hex[:8]}"
    admin = KafkaAdminClient(bootstrap_servers=servers)
    admin.create_topics([NewTopic(name, num_partitions=1, replication_factor=1)])
    producer = KafkaProducer(bootstrap_servers=servers)
    for n in range(10):
        producer.send(name, key=str(n).encode(), value=f"message {n}".encode()).get(30)
    producer.close()
    # A group that has read 4 of the 10.
    consumer, part = KafkaConsumer(bootstrap_servers=servers, group_id=name, enable_auto_commit=False), TopicPartition(name, 0)
    consumer.assign([part])
    consumer.commit({part: OffsetAndMetadata(4, "", -1)})
    consumer.close()
    yield servers, name
    admin.delete_topics([name])
    admin.close()


def _kafka(servers: str, *extra: str):
    return _load("kafka", {"servers": servers, "security": "PLAINTEXT"}, {}, *extra)


def test_kafka_topics_and_lag(topic):
    servers, name = topic
    k = _kafka(servers)
    assert k.test_connection().ok
    assert name in [r.cells["topic"] for r in k.execute("topics", {}).rows]
    lag = k.execute("lag", {"group": name}).rows
    assert [(r.cells["topic"], r.cells["lag"]) for r in lag] == [(name, 6)]


def test_kafka_messages_need_permission_and_move_nobody(topic):
    servers, name = topic
    with pytest.raises(PluginError):
        _kafka(servers).execute("messages", {"topic": name})
    k = _kafka(servers, "messages.read")
    assert "message 9" in [r.cells["value"] for r in k.execute("messages", {"topic": name}).rows]
    assert k.execute("lag", {"group": name}).rows[0].cells["lag"] == 6


def _airflow(password: str, *extra: str):
    return _load("airflow", {"url": _need("TEST_AIRFLOW_URL"), "username": "admin"}, {"password": password}, *extra)


def test_airflow_starts_a_run_and_follows_it():
    a = _airflow(_need("TEST_AIRFLOW_PASSWORD"), "actions.trigger")
    until = time.monotonic() + 120  # Airflow reads its workflow files a little after it starts
    while "smoke" not in [r.cells["id"] for r in a.execute("workflows", {}).rows]:
        assert time.monotonic() < until, "Airflow never listed the workflow"
        time.sleep(3)
    assert a.test_connection().ok
    a.execute("start", {"dag_id": "smoke"})
    while (runs := a.execute("runs", {"dag_id": "smoke"}).rows)[0].cells["state"] != "success":
        assert time.monotonic() < until + 60, runs[0].cells
        time.sleep(2)
    tasks = a.execute("tasks", {"dag_id": "smoke", "run_id": runs[0].cells["run"]}).rows
    assert [(t.cells["task"], t.cells["state"]) for t in tasks] == [("only", "success")]


def test_airflow_refuses_a_wrong_password_and_a_start_nobody_allowed():
    _need("TEST_AIRFLOW_URL")
    with pytest.raises(PluginError):
        _airflow("wrong").test_connection()
    with pytest.raises(PluginError):
        _airflow(_need("TEST_AIRFLOW_PASSWORD")).execute("start", {"dag_id": "smoke"})
