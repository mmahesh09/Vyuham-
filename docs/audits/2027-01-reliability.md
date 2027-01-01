# Data platform reliability (Task 21)

1 January 2027. This covers the pipeline, connection, quality and query findings from
the internal technical audit (T numbers) and says what is still limited. **The live site doesn't have any
of this until the backend is deployed**, which waits for a tested backup restore.

## What changed

### Pipelines

| Before | Now |
| --- | --- |
| An unexpected error left a run "running" for 45 minutes and blocked the next one (T5) | The run ends as failed, with a plain message and a reference to give support. The next run can start at once |
| No time limit on the live server (T6) | A run is stopped after 4.5 minutes and says so. The setting is `PIPELINE_MAX_SECONDS` |
| Automatic retries were stored but never happened (T7) | A failed run is tried again 1 to 5 times, 1 to 60 minutes apart. The setting is next to the schedule, and it is off unless someone turns it on |
| A run lost in a server restart stayed failed | It is retried too, if the pipeline retries |
| A cancelled run started by another pipeline counted as a failed job (T11) | Counted as done, like other cancelled runs |

How retries behave:

- Only failures that can clear by themselves are retried: a file or network problem, a full memory, or an error on our side.
  A mistake in a step, bad data or running out of time isn't.
- Steps that finished are reused, and tables already written aren't written again.
- **A step that adds rows to a table is never repeated automatically after it breaks off.** Nobody can tell whether its rows were
  saved, so a retry could add them twice. A person decides.
- A new run replaces a waiting retry. Pausing the pipeline or publishing a new version cancels it.
- The failure notice is sent once, when no retry is left.

### Database connections

- Every saved connection that nothing has used for a day is checked, three per minute at most (T14).
- Owners and admins get one notice when a connection starts failing, with the reason. Syncs use the same notice.
- Connections that are turned off are never contacted.

Already in place, and kept: encrypted credentials that are never returned or logged, connection and query time-outs, limits per
workspace, plain reasons for each failure, and turning a connection off without deleting it.

### Data quality

- A scheduled check that couldn't run is now a failed job, not a finished one (T10).
- If the checks after a pipeline write crash, the written rows are kept and the run's log says the checks didn't run.

Already in place, and kept: 13 kinds of check, including empty values, duplicates, types, allowed values and row counts; a
quality score; checks that hold data back; and a CSV report for each run. No missing check was found, so none was added.

### SQL and records

- Failed queries record what kind of failure it was: time limit, memory, definition, data, connection or our side. The
  error's text is never stored, because it can quote values.
- Failed exports are recorded (T13).
- The pipelines and reports lists make the same number of database queries for 1 item or 100 (T19).

### Health

- The status page no longer reports an outage for the first minutes after the server wakes up. It still says the checks are old.
- The error page doesn't ask the database for help when the database is what failed (T24).

**Correction to the audit:** T15 said background-job health always passes without Redis. The stored check does, but the status page
also requires a recent one, so a stopped scheduler already showed as an outage. The wake-up false alarm was the real problem.

## Database change

One new column that can be empty: `query_executions.error_category` (migration `a7c4e2f9b183`). Existing API fields are unchanged.

## How it was checked

- **Backend:** the full suite on SQLite, 1,511 passed, 69 skipped, none failed. Skipped tests need Postgres, Redis, a storage
  server or real outside databases.
- **On the old code**, 21 of the 22 pipeline reliability tests that could run there failed, so they do prove the change.
- **Migration:** applied, undone and applied again on a temporary SQLite database.
- **Frontend:** types, lint and 83 unit tests.
- **In the browser**, with a throwaway database: retries turned on, a run that failed on purpose, the waiting retry, and the retry
  succeeding a minute later with 3 rows written. Looked at in dark and light, and at 390 px wide.

**A bug this testing found in the new code, now fixed:** when a query used `SELECT *` on data with a hidden column, every column
of the copy was hidden from data engineers. There is a test for it.

**Not checked:** Postgres and row-level security for these changes (GitHub runs those after a push), Redis, a real customer
database, and anything on the live service.

## Still limited

| Limit | Why, and what would help |
| --- | --- |
| Schedules, retries and connection checks run only while the server is awake (T4) | The free plan sleeps. A paid plan fixes it |
| If our own database is down when a run crashes, that run stays "running" until the 45-minute tidy-up | The failure can't be saved anywhere else |
| The time limit can't interrupt saving a finished file, so a run can end slightly late | Stopping a write halfway is worse |
| Writing a table loads it into memory (T16) | Limited to 1 million rows. Large tables could still fill the 512 MB server |
| One query at a time for all customers (T17), and repeated work when many people open one dashboard (T18) | Wait for regular users and a bigger server |
| Uploaded files can be lost on restart (T1) | The file storage code is ready and needs its keys and a deploy |
| Pipelines already saved don't retry until someone turns it on | Deliberate, so nothing changes by itself |
| Failures from before this change have no recorded kind | Shown as not recorded, never guessed |
