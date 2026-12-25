# ADR-0002: Dataset files move to object storage

*Status: proposed, 2026-12-12 (implemented in Phase 2).*

*2026-12-25: built locally behind `DATASET_STORAGE=s3` (off by default, not deployed), with one change from the decision
below. The bucket holds the master copy and the local disk is a cache; DuckDB still reads local files, so its sandbox
keeps all network access off and `httpfs` isn't used. See `backend/app/files.py`.*

## Context
Datasets are Parquet files on the API's local disk (`DATA_DIR`), the only copy. That pins production to one instance
and makes the disk a single point of failure. Report files already support S3 (`REPORT_STORAGE=s3`).

## Decision
Put dataset Parquet and original uploads behind a storage interface with two backends: local disk (dev, tests,
self-hosted) and S3-compatible object storage (Cloudflare R2 in production; MinIO locally). DuckDB reads objects
through `httpfs` with credentials scoped to the workspace prefix, keeping the sandbox (`allowed_directories`
becomes an allowed-prefix check). Cache keys use the dataset version id or the object ETag instead of file mtime.

## Consequences
- The API becomes stateless: 2+ instances and zero-downtime deploys.
- Reads gain network latency; mitigated by DuckDB's object cache and the result cache. Benchmark against the
  baselines in `docs/backend-roadmap.md` before switching production.
- A one-time copy of existing files to the bucket, with a verify step before the disk copy is retired.
