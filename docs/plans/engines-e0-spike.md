# Engines E0: compatibility spike results (2026-12-12)

Part of the engines plan (query router: DuckDB → DataFusion → customer Trino; Polars for Python). E0 checks, with
real SQL and before any product code, whether the fallback engines can run what Vyuham generates and enforce the
same masking.

## Method

- A pytest plugin wrapped `app.query._execute` and `app.query.connect` while `tests/test_query.py`,
  `test_chart_series.py`, `test_masking_paths.py` and `test_labs_alerts.py` ran (53 tests). It recorded **111 queries**
  (chart, rows, count, values, profile, quality, schedule, SQL Lab) and **164 dataset views** exactly as the app
  builds them.
- Each query was replayed on a fresh Parquet fixture: DuckDB 1.5.6 as the baseline, then DataFusion 55.0.0 and
  Polars 2.2.0, comparing result sets. 17 queries were excluded because the replay inlines parameters and DuckDB
  itself rejected them (`'2026-01-31' + INTERVAL`). That's a harness limit, not an engine one. **94 queries compared.**
- Fair setup: each engine builds the typed dataset views itself from the raw Parquet, as it would after a DuckDB
  failure.
- The four masking methods from `governance.mask_sql` were run on each engine against sample values.

## Results

| | Identical to DuckDB | Different | Error |
|---|---|---|---|
| **DataFusion 55**: sqlglot duckdb→postgres, stock | 33 | 0 | 61 |
| **DataFusion 55**: custom dialect (quote identifiers, keep `TRY_CAST`) | **77** | 7 | 10 |
| **Polars 2.2** SQLContext (`"DOUBLE"` unquoted) | **93** | 1 | 0 |

**Masking** (hash / partial / redact / null):
| | hash | partial | redact | null |
|---|---|---|---|---|
| DataFusion | same | same | same | same |
| Polars SQL | **no `sha256`** | **no `contains`** | same | same |

**DataFusion's 17 remaining misses come from 4 functions, all fixable in our dialect:**
- `strftime(x, '%Y-%m')`: sqlglot writes Postgres `to_char(x, 'YYYY-MM')`, but DataFusion's `to_char` takes chrono
  `%Y-%m` → keep the `%` format string (7 results different).
- `approx_distinct` on floats isn't implemented → cast to string first (5).
- `approx_quantile` → `approx_percentile_cont` (4).
- `quarter(x)` → `date_part('quarter', x)` (1).
- DuckDB `CREATE MACRO` (`vy_clean`, `vy_unparen`, `vy_num`, used for numbers stored as text) isn't supported. Port
  them as Python/Rust scalar UDFs. None of the captured queries needed them.

**Pyodide** (latest 314.0.8) ships Polars **1.33.1**, DuckDB 1.5.1, pandas 3.0.2, pyarrow 22, numpy, scipy,
scikit-learn 1.8, matplotlib. Browser notebooks can use Polars, but it's the 1.x API while the server pins 2.x.

## Conclusions

1. **Correction to the panel.** The panel said Polars SQL would often fail on our chart SQL. It doesn't: 93 of 94
   queries matched. What rules Polars out as the SQL fallback is **masking**: it has no SQL `sha256` or `contains`, so
   hash and partial masking can't be enforced in the view layer. A native-expression workaround would produce
   *different* hash values than DuckDB. The decision stands (DataFusion = SQL fallback, Polars = Python side), but
   for this reason.
2. **DataFusion is viable**: 82% identical out of the box with a ~10-line dialect, 100% expected after the 4
   function rules above, and masking matches.
3. E2 scope is now concrete: a `DataFusionDialect` (sqlglot Postgres subclass: identify, `TRY_CAST`, the 4
   functions) plus 3 UDFs. The differential test harness from this spike becomes the E2 regression suite.
4. The captured masking views were 0 of 164: the masking tests don't go through `connect()` with masks. E2 must add
   masked fixtures to the differential suite.

## Pinned versions (Python 3.13)

`datafusion==55.0.0`, `polars==2.2.0`, `trino==0.341.0`, `mlflow-skinny==3.18.1`, `presidio-analyzer==2.2.366`,
`presidio-anonymizer==2.2.366`, `pgvector==0.5.1`, `pyiceberg==0.12.0`. Not added to `requirements.txt` yet: each one
lands with the phase that uses it.
