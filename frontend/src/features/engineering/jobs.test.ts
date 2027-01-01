import assert from "node:assert/strict";
import { test } from "node:test";

import { duration, jobDuration, jobHref, runAgain, startedBy, starts, statusTone, when, type Job, type JobStep } from "./jobs.ts";

const job = (over: Partial<Job> = {}): Job => ({
  kind: "pipeline", id: "r1", target_id: "p1", name: "Orders", status: "failed", trigger: "schedule", started_by: null, created_at: "2027-01-01T10:00:00Z",
  started_at: "2027-01-01T10:00:00Z", starts_at: null, finished_at: null, duration_ms: null, rows_read: null, rows_written: null, rows_rejected: null, error: null, ...over,
});
const step = (id: string, status: string): JobStep => ({ id, name: id, status, rows: null, duration_ms: null, error: null, logs: [] });

test("a failed pipeline restarts at the step that failed, keeping the work before it", () => {
  const again = runAgain(job(), [step("read", "completed"), step("join", "failed"), step("write", "skipped")]);
  assert.deepEqual(again?.body, { retry_of: "r1", only_steps: ["join"] });
  assert.equal(again?.path, "/pipelines/p1/runs");
  assert.deepEqual(runAgain(job({ status: "cancelled" }), [step("join", "cancelled")])?.body, {}); // nothing failed: the whole pipeline
});

test("nothing can be started twice while it is still going", () => {
  for (const status of ["running", "queued", "waiting"]) assert.equal(runAgain(job({ status })), null);
});

test("each kind links to what ran and runs again through its own route", () => {
  assert.equal(jobHref(job({ kind: "quality", target_id: "d1" })), "/data/d1?tab=quality");
  assert.equal(runAgain(job({ kind: "sync", target_id: "d1" }))?.path, "/datasets/d1/sync");
  assert.equal(runAgain(job({ kind: "refresh", target_id: "t1" }))?.path, "/dynamic-tables/t1/refresh");
});

test("who or what started it", () => {
  assert.equal(startedBy(job({ started_by: "Asha Rao", trigger: "manual" })), "Asha Rao");
  assert.equal(startedBy(job({ trigger: "upstream" })), "Another pipeline");
  assert.equal(startedBy(job({ kind: "refresh", trigger: "upstream" })), "New data in its source");
});

test("times", () => {
  const now = Date.parse("2027-01-01T10:01:34Z");
  assert.deepEqual([null, 420, 42_000, 94_000, 120_000, 3_900_000].map((ms) => duration(ms)), ["–", "420 ms", "42 s", "1 min 34 s", "2 min", "1 h 5 min"]);
  assert.equal(jobDuration(job({ status: "running" }), now), "1 min 34 s");
  assert.equal(when("2027-01-01T10:06:00Z", now), "in 4 min");
  assert.equal(when("2027-01-01T08:00:00Z", now), "2 h ago");
  assert.equal(starts("2027-01-01T10:06:00Z", now), "Starts in 4 min");
  assert.equal(starts("2027-01-01T09:00:00Z", now), "Starts soon"); // never "Starts 1 h ago"
  assert.equal(when("2027-01-01T10:01:30Z", now), "Just now");
});

test("stopping a job isn't shown as a failure", () => assert.equal(statusTone("cancelled"), "queued"));
