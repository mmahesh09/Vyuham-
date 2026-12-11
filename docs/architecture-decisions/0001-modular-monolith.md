# ADR-0001: Stay a modular monolith

*Status: accepted, 2026-12-12.*

## Context
The backend is one FastAPI app (31 routers, 68 tables) plus Celery workers on separate queues (default, ml, ai,
sandbox). The enterprise program asks for clear module boundaries and scale-out. Splitting into microservices now
would add network hops, distributed transactions, separate deploys and observability work, with no workload yet
that one process plus workers can't serve once finding #2 (shared storage, Redis) is fixed.

## Decision
Keep one deployable API and scale it horizontally (2+ identical instances) once state leaves the process. Isolate
heavy or risky work by **queue**, not by service: queries stay in the API inside bounded slots; uploads above a
threshold, reports, ML and AI run on workers. Enforce boundaries inside the codebase (domain modules under
`app/`, routers stay thin, shared dependencies like `require(role)`).

## Consequences
- One codebase, one migration history, one test suite.
- A service is extracted only when it needs its own scaling, runtime or security boundary, with evidence
  (e.g. the ai-worker with Presidio, already separate by queue).
