"""Apache Airflow through its stable REST API: /api/v2 on Airflow 3, /api/v1 on Airflow 2.

Reads workflows, their runs and their tasks. Starting a run is its own permission. Never reads variables, connections or
task logs, which can hold other systems' secrets.
"""

from __future__ import annotations

from datetime import datetime
from urllib.parse import quote, urlencode

from pydantic import Field

from app.hub.sdk import Button, Column, Done, Health, Link, Params, Plugin, PluginError, Row, Table, action
from app.ml import outbound

PAGE = 50
Id = Field(min_length=1, max_length=250)


class Page(Params):
    offset: int = Field(0, ge=0, le=100_000)


class Dag(Params):
    dag_id: str = Id


class Run(Params):
    dag_id: str = Id
    run_id: str = Id


def _seconds(start: str | None, end: str | None) -> float | None:
    if not start or not end:
        return None
    try:
        return round((datetime.fromisoformat(end) - datetime.fromisoformat(start)).total_seconds(), 1)
    except (ValueError, TypeError):
        return None


class Airflow(Plugin):
    home = "workflows"
    address_fields = ("url",)

    def initialize(self) -> None:
        self.base = str(self.ctx.config["url"]).rstrip("/")
        for tail in ("/home", "/api/v1", "/api/v2"):
            self.base = self.base.removesuffix(tail)
        self.api, self.token = "", self.ctx.secrets.get("token", "")

    def validate_configuration(self) -> None:
        try:
            self.address = outbound.check_url(self.base, "Airflow server", "https://airflow.example.com")
        except outbound.OutboundError as e:
            raise PluginError(str(e)) from None
        if not self.token and not (self.ctx.config.get("username") and self.ctx.secrets.get("password")):
            raise PluginError("Enter a username and password, or an access token.")

    def _call(self, path: str, method: str = "GET", body: dict | None = None, signed: bool = True) -> dict:
        basic = None
        if signed and not self.token:
            basic = (self.ctx.config["username"], self.ctx.secrets["password"])
        return outbound.call(self.address, self.base + path, self.token if signed else "", method, body, name="Airflow server", product="Airflow", basic=basic)

    def _connect(self) -> str:
        """Find out which Airflow this is and sign in; returns its version."""
        if self.api:
            return self.version
        self.validate_configuration()
        try:
            try:  # Airflow 3 says its version without a sign-in; Airflow 2 doesn't know this address
                self.version = str(self._call("/api/v2/version", signed=False).get("version") or "")
                if not self.version:
                    raise PluginError("That address answered, but not like Airflow.")
                if not self.token:
                    body = {"username": self.ctx.config["username"], "password": self.ctx.secrets["password"]}
                    self.token = str(self._call("/auth/token", "POST", body, signed=False).get("access_token") or "")
                    if not self.token:
                        raise PluginError("Airflow didn't give us an access token. Create one yourself and enter it instead.")
                self.api = "/api/v2"
            except outbound.Answered as e:
                if e.status not in (404, 405):
                    raise
                self.version = str(self._call("/api/v1/version").get("version") or "")
                if not self.version:
                    raise PluginError("That address answered, but not like Airflow.") from None
                self.api = "/api/v1"
        except outbound.OutboundError as e:
            raise self._explain(e) from None
        return self.version

    @staticmethod
    def _explain(e: outbound.OutboundError) -> PluginError:
        if isinstance(e, outbound.Answered):
            if e.status == 401:
                return PluginError("Airflow didn't accept those credentials. On Airflow 2, the REST API also has to allow password sign-in.")
            if e.status == 403:
                return PluginError("Airflow signed us in, but this user isn't allowed to do that.")
            if e.status == 404:
                return PluginError("Airflow has nothing there. It may have been deleted, or the address may be wrong.")
            if e.status in (301, 302, 307, 308):
                return PluginError("That address redirects somewhere else. Enter the address it ends up at.")
        return PluginError(str(e))

    def _api(self, path: str, method: str = "GET", body: dict | None = None) -> dict:
        self._connect()
        try:
            return self._call(self.api + path, method, body)
        except outbound.OutboundError as e:
            raise self._explain(e) from None

    def test_connection(self) -> Health:
        version = self._connect()
        total = int(self._api("/dags?limit=1").get("total_entries") or 0)
        facts = {"Airflow version": version, "Workflows": str(total)}
        try:
            seen = self._call("/api/v2/monitor/health" if self.api == "/api/v2" else "/health", signed=self.api == "/api/v1")
            facts["Scheduler"] = str((seen.get("scheduler") or {}).get("status") or "unknown")
        except outbound.OutboundError:  # some hosts hide it; the workflows above already prove the connection
            facts["Scheduler"] = "unknown"
        if facts["Scheduler"] == "unhealthy":
            return Health(ok=False, detail="Airflow answers, but its scheduler isn't running, so nothing will start.", facts=facts)
        return Health(ok=True, detail=f"Connected to Airflow {version}. {total} workflow{'' if total == 1 else 's'} found.", facts=facts)

    @action("Workflows", "metadata.read")
    def workflows(self, p: Page) -> Table:
        d = self._api("/dags?" + urlencode({"limit": PAGE, "offset": p.offset, "order_by": "dag_id"}))
        can_start = "actions.trigger" in self.ctx.scopes
        rows = []
        for x in d.get("dags", []):
            schedule = x.get("timetable_summary") or x.get("timetable_description")
            if not schedule and isinstance(x.get("schedule_interval"), dict):
                schedule = x["schedule_interval"].get("value")
            start = Button(action="start", params={"dag_id": x["dag_id"]}, label="Start", confirm=f"Start {x['dag_id']} in Airflow now?")
            rows.append(Row(
                cells={"id": x["dag_id"], "schedule": schedule or "None", "state": "Paused" if x.get("is_paused") else "Active", "owners": ", ".join(x.get("owners") or [])},
                open=Link(action="runs", params={"dag_id": x["dag_id"]}), buttons=[start] if can_start and not x.get("is_paused") else []))
        more = p.offset + PAGE < int(d.get("total_entries") or 0)
        return Table(
            title="Workflows", rows=rows, empty="This user can't see any workflows.",
            columns=[Column(id="id", label="Workflow"), Column(id="schedule", label="Schedule"), Column(id="state", label="State"), Column(id="owners", label="Owners")],
            next=Link(action="workflows", params={"offset": p.offset + PAGE}) if more else None)

    @action("Runs of a workflow", "metadata.read")
    def runs(self, p: Dag) -> Table:
        by = "-start_date"
        d = self._api(f"/dags/{quote(p.dag_id, safe='')}/dagRuns?" + urlencode({"limit": PAGE, "order_by": by}))
        return Table(
            title=p.dag_id, empty="It hasn't run yet.",
            columns=[Column(id="run", label="Run"), Column(id="state", label="Result"), Column(id="start", label="Started"),
                     Column(id="seconds", label="Seconds", numeric=True), Column(id="type", label="Started by")],
            rows=[Row(
                cells={"run": r["dag_run_id"], "state": r.get("state"), "start": r.get("start_date"), "seconds": _seconds(r.get("start_date"), r.get("end_date")), "type": r.get("run_type")},
                open=Link(action="tasks", params={"dag_id": p.dag_id, "run_id": r["dag_run_id"]})) for r in d.get("dag_runs", [])])

    @action("Tasks of a run", "metadata.read")
    def tasks(self, p: Run) -> Table:
        d = self._api(f"/dags/{quote(p.dag_id, safe='')}/dagRuns/{quote(p.run_id, safe='')}/taskInstances?limit=100")
        return Table(
            title=p.run_id, empty="This run has no tasks.",
            columns=[Column(id="task", label="Task"), Column(id="state", label="Result"), Column(id="start", label="Started"),
                     Column(id="seconds", label="Seconds", numeric=True), Column(id="tries", label="Tries", numeric=True)],
            rows=[Row(cells={
                "task": t["task_id"], "state": t.get("state") or "waiting", "start": t.get("start_date"),
                "seconds": round(t["duration"], 1) if t.get("duration") is not None else None, "tries": t.get("try_number")}) for t in d.get("task_instances", [])])

    @action("Start a workflow", "actions.trigger", changes=True)
    def start(self, p: Dag) -> Done:
        self._connect()
        r = self._api(f"/dags/{quote(p.dag_id, safe='')}/dagRuns", "POST", {"logical_date": None} if self.api == "/api/v2" else {})
        return Done(message=f"Started {p.dag_id} as {r.get('dag_run_id', 'a new run')}.")
