"""Apache Kafka: brokers, topics, partitions and consumer lag, and recent messages as a separate permission.

Kafka answers the first connection with the addresses of its other brokers, and the client then connects to those. So
checking the address someone typed isn't enough: every socket is opened through `_Checked`, which refuses private
addresses for advertised brokers too. Nothing is ever committed, produced or changed.
"""

from __future__ import annotations

import ipaddress
import re
import socket
import ssl
from contextlib import contextmanager
from datetime import UTC, datetime

from kafka import KafkaAdminClient, KafkaConsumer, TopicPartition
from kafka import errors as ke
from kafka.net.inet import KafkaNetSocket
from pydantic import Field

from app.config import get_settings
from app.connectors.base import blocked_address
from app.hub.sdk import MAX_ROWS, Column, Health, Link, Params, Plugin, PluginError, Row, Table, action

TIMEOUT_MS = 10_000
MESSAGES = 20
SHOWN = 2_000  # characters of one message
PRIVATE = "That Kafka cluster is on a private network, or its brokers advertise private addresses. Its advertised listeners must be public."
_SERVER = re.compile(r"^([A-Za-z0-9.-]{1,253}|\[[0-9a-fA-F:]+\]):(\d{1,5})$")


class _Checked(KafkaNetSocket):
    """kafka-python picks its socket class by `proxy_url` scheme; this one checks addresses instead of using a proxy."""

    SCHEMES = ("vyuham-public",)

    def dns_lookup(self, host, port, raise_error=False):
        found = super().dns_lookup(host, port, raise_error)
        if get_settings().connections_allow_private:
            return found
        if any(blocked_address(ipaddress.ip_address(a[4][0].split("%")[0])) for a in found):
            raise ke.KafkaConnectionError("private address")
        return found


class Topic(Params):
    topic: str = Field(min_length=1, max_length=249, pattern=r"^[A-Za-z0-9._-]+$")


class Group(Params):
    group: str = Field(min_length=1, max_length=255)


def _text(raw: bytes | None) -> str | None:
    if raw is None:
        return None
    text = raw[: SHOWN * 4].decode("utf-8", errors="replace")
    if text.count("�") > max(3, len(text) // 10):
        return f"{len(raw)} bytes of binary data"
    return text[:SHOWN] + ("…" if len(text) > SHOWN else "")


class Kafka(Plugin):
    home = "topics"
    address_fields = ("servers", "security")

    def validate_configuration(self) -> None:
        c = self.ctx.config
        self.servers = [s.strip() for s in str(c["servers"]).split(",") if s.strip()]
        if not self.servers or len(self.servers) > 20:
            raise PluginError("Enter one to twenty servers, separated by commas.")
        for s in self.servers:
            m = _SERVER.match(s)
            if not m or not 0 < int(m[2]) < 65536:
                raise PluginError(f"“{s[:80]}” should look like broker.example.com:9092.")
        security = c.get("security") or "SASL_SSL"
        if security.endswith("PLAINTEXT") and not get_settings().connections_allow_private:
            raise PluginError("Choose an encrypted connection. Over the internet, anyone between us could read an unencrypted one.")
        if security.startswith("SASL") and not (c.get("username") and self.ctx.secrets.get("password")):
            raise PluginError("Enter the username and password.")

    def _options(self) -> dict:
        self.validate_configuration()
        c = self.ctx.config
        security = c.get("security") or "SASL_SSL"
        o = {
            "bootstrap_servers": self.servers, "security_protocol": security, "client_id": "vyuham", "proxy_url": "vyuham-public://",
            "request_timeout_ms": TIMEOUT_MS, "socket_connection_setup_timeout_ms": 5_000, "socket_connection_setup_timeout_max_ms": 5_000,
        }
        if security.endswith("SSL"):
            ca = self.ctx.secrets.get("ca")
            try:
                o["ssl_context"] = ssl.create_default_context(cadata=ca or None)
            except (ssl.SSLError, ValueError):
                raise PluginError("The server CA certificate must be PEM text, starting with -----BEGIN CERTIFICATE-----.") from None
        if security.startswith("SASL"):
            o |= {"sasl_mechanism": c.get("mechanism") or "SCRAM-SHA-512", "sasl_plain_username": c["username"], "sasl_plain_password": self.ctx.secrets["password"]}
        return o

    @contextmanager
    def _client(self, make, **extra):
        options = self._options()
        if not get_settings().connections_allow_private:  # say so plainly here; `_Checked` is what enforces it
            for s in self.servers:
                host = s.rpartition(":")[0].strip("[]")
                try:
                    found = socket.getaddrinfo(host, None, proto=socket.IPPROTO_TCP)
                except (OSError, UnicodeError):
                    raise PluginError(f"We couldn't find “{host}”. Check the spelling.") from None
                if any(blocked_address(ipaddress.ip_address(a[4][0].split("%")[0])) for a in found):
                    raise PluginError(PRIVATE)
        client = None
        try:
            client = make(**options, **extra)
            yield client
        except (ke.SaslAuthenticationFailedError, ke.UnsupportedSaslMechanismError, ke.IllegalSaslStateError):
            raise PluginError("Kafka didn't accept that username, password or sign-in method.") from None
        except (ke.TopicAuthorizationFailedError, ke.GroupAuthorizationFailedError, ke.ClusterAuthorizationFailedError):
            raise PluginError("Kafka signed us in, but this user isn't allowed to see that.") from None
        except ke.UnknownTopicOrPartitionError:
            raise PluginError("Kafka has no topic with that name.") from None
        except (ke.KafkaError, OSError, ssl.SSLError):
            raise PluginError(
                "We couldn't reach the Kafka cluster. Check the servers, the security setting, and that every broker's advertised address is public."
            ) from None
        finally:
            if client is not None:
                try:
                    client.close()
                except Exception:  # noqa: BLE001 - closing a broken connection
                    pass

    def test_connection(self) -> Health:
        with self._client(KafkaAdminClient) as k:
            cluster, names = k.describe_cluster(), k.list_topics()
        brokers = len(cluster.get("brokers") or [])
        n = len([t for t in names if not t.startswith("__")])
        return Health(
            ok=brokers > 0, facts={"Brokers": str(brokers), "Topics": str(n)},
            detail=f"Connected. {brokers} broker{'' if brokers == 1 else 's'}, {n} topic{'' if n == 1 else 's'} found." if brokers else "Kafka answered, but reports no brokers.")

    @action("Topics", "metadata.read")
    def topics(self) -> Table:
        with self._client(KafkaAdminClient) as k:
            found = [t for t in k.describe_topics() if not (t.get("is_internal") or t["name"].startswith("__"))]
        found.sort(key=lambda t: t["name"])
        return Table(
            title="Topics", empty="This user can't see any topics.",
            columns=[Column(id="topic", label="Topic"), Column(id="partitions", label="Partitions", numeric=True),
                     Column(id="replicas", label="Copies", numeric=True), Column(id="behind", label="Partitions missing a copy", numeric=True)],
            rows=[Row(
                cells={"topic": t["name"], "partitions": len(t["partitions"]), "replicas": max((len(self._nodes(p, "replica")) for p in t["partitions"]), default=0),
                       "behind": sum(len(self._nodes(p, "isr")) < len(self._nodes(p, "replica")) for p in t["partitions"])},
                open=Link(action="partitions", params={"topic": t["name"]})) for t in found[:MAX_ROWS]],
            note=f"Showing the first {MAX_ROWS} of {len(found)}." if len(found) > MAX_ROWS else None)

    @staticmethod
    def _nodes(partition: dict, which: str) -> list:
        """The client has used both `replicas` and `replica_nodes` for this."""
        for key in (f"{which}_nodes", f"{which}s", which):
            if partition.get(key) is not None:
                return partition[key]
        return []

    @action("Partitions of a topic", "metadata.read")
    def partitions(self, p: Topic) -> Table:
        with self._client(KafkaConsumer, enable_auto_commit=False) as c:
            parts = [TopicPartition(p.topic, n) for n in sorted(c.partitions_for_topic(p.topic) or [])]
            if not parts:
                raise PluginError("Kafka has no topic with that name.")
            first, last = c.beginning_offsets(parts), c.end_offsets(parts)
        return Table(
            title=p.topic, next=Link(action="messages", params={"topic": p.topic}) if "messages.read" in self.ctx.scopes else None,
            columns=[Column(id="partition", label="Partition", numeric=True), Column(id="first", label="First offset", numeric=True),
                     Column(id="last", label="Next offset", numeric=True), Column(id="count", label="Offsets kept", numeric=True)],
            rows=[Row(cells={"partition": t.partition, "first": first[t], "last": last[t], "count": last[t] - first[t]}) for t in parts[:MAX_ROWS]])

    @action("Consumer groups", "metadata.read")
    def groups(self) -> Table:
        with self._client(KafkaAdminClient) as k:
            found = sorted((g["group_id"], g.get("group_state") or g.get("state") or "") for g in k.list_groups())
        return Table(
            title="Consumer groups", empty="No consumer groups.",
            columns=[Column(id="group", label="Group"), Column(id="state", label="State")],
            rows=[Row(cells={"group": g, "state": s}, open=Link(action="lag", params={"group": g})) for g, s in found[:MAX_ROWS]],
            note=f"Showing the first {MAX_ROWS} of {len(found)}." if len(found) > MAX_ROWS else None)

    @action("Lag of a consumer group", "metadata.read")
    def lag(self, p: Group) -> Table:
        with self._client(KafkaAdminClient) as k:
            offsets = k.list_group_offsets(p.group).get(p.group, {})
        committed = {t: o.offset for t, o in offsets.items() if o.offset >= 0}
        ends: dict = {}
        if committed:
            with self._client(KafkaConsumer, enable_auto_commit=False) as c:
                ends = c.end_offsets(list(committed))
        return Table(
            title=p.group, empty="This group hasn't saved its place in any topic.",
            columns=[Column(id="topic", label="Topic"), Column(id="partition", label="Partition", numeric=True),
                     Column(id="at", label="Read up to", numeric=True), Column(id="lag", label="Behind by", numeric=True)],
            rows=[Row(cells={"topic": t.topic, "partition": t.partition, "at": at, "lag": max(0, ends.get(t, at) - at)}) for t, at in sorted(committed.items())[:MAX_ROWS]])

    @action("Recent messages", "messages.read")
    def messages(self, p: Topic) -> Table:
        """The newest messages of each partition. No consumer group, so nobody's place in the topic moves."""
        with self._client(KafkaConsumer, enable_auto_commit=False, max_partition_fetch_bytes=256 * 1024, fetch_max_bytes=2 * 1024 * 1024) as c:
            parts = [TopicPartition(p.topic, n) for n in sorted(c.partitions_for_topic(p.topic) or [])]
            if not parts:
                raise PluginError("Kafka has no topic with that name.")
            parts = parts[:MESSAGES]
            first, last = c.beginning_offsets(parts), c.end_offsets(parts)
            parts = [t for t in parts if last[t] > first[t]]
            got = []
            if parts:
                c.assign(parts)
                each = max(1, MESSAGES // len(parts))
                for t in parts:
                    c.seek(t, max(first[t], last[t] - each))
                until = datetime.now(UTC).timestamp() + 6
                while len(got) < MESSAGES and datetime.now(UTC).timestamp() < until:
                    batch = [m for ms in c.poll(timeout_ms=1_500, max_records=MESSAGES).values() for m in ms]
                    got += batch
                    if all(c.position(t) >= last[t] for t in parts):
                        break
        got.sort(key=lambda m: m.timestamp or 0, reverse=True)
        when = lambda ms: datetime.fromtimestamp(ms / 1000, UTC).isoformat() if ms and ms > 0 else None  # noqa: E731
        return Table(
            title=f"Recent messages in {p.topic}", empty="No messages are kept in this topic right now.",
            columns=[Column(id="time", label="Time"), Column(id="partition", label="Partition", numeric=True), Column(id="offset", label="Offset", numeric=True),
                     Column(id="key", label="Key"), Column(id="value", label="Message")],
            rows=[Row(cells={"time": when(m.timestamp), "partition": m.partition, "offset": m.offset, "key": _text(m.key), "value": _text(m.value)}) for m in got[:MESSAGES]],
            note="Read without joining a consumer group, so nobody's place in the topic moves.")
