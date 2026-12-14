#!/usr/bin/env bash
# Deploy an overlay in three steps, so a schema change is in place before new code runs:
#   1. infra: namespace, config, volume, Redis, services, ingress, backup job
#   2. migrate: alembic upgrade head as a Job; if it fails, stop here and the old pods keep serving
#   3. app: API, worker, beat; wait for each rollout
# Usage: deploy/k8s/deploy.sh overlays/prod [kube-context]
# The context is required unless KUBECONFIG names a single cluster (CI): never deploy to whatever is current.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
overlay="${1:?usage: deploy.sh overlays/<name> [kube-context]}"
ctx="${2:-}"
k() { if [ -n "$ctx" ]; then kubectl --context "$ctx" "$@"; else kubectl "$@"; fi; }

if [ -z "$ctx" ] && [ -z "${CI:-}" ]; then
  echo "Name the kube context (kubectl config get-contexts), e.g.: deploy.sh $overlay kind-vyuham" >&2
  exit 2
fi

rendered="$(mktemp)"
trap 'rm -f "$rendered"' EXIT
kubectl kustomize "$here/$overlay" > "$rendered"

if grep -q 'api\.example\.com' "$rendered"; then
  echo "Set your API domain in $overlay/ingress.yaml (it still says api.example.com)." >&2
  exit 2
fi

for s in vyuham-env vyuham-migrations; do
  if ! k -n vyuham get secret "$s" >/dev/null 2>&1; then
    echo "Secret $s is missing in namespace vyuham: create it first (DEPLOY.md, \"Kubernetes\")." >&2
    exit 2
  fi
done

echo "==> infra"
k apply -f "$rendered" -l vyuham.dev/stage=infra

echo "==> migrate"
k -n vyuham delete job migrate --ignore-not-found --wait=true
k apply -f "$rendered" -l vyuham.dev/stage=migrate
for _ in $(seq 1 180); do
  ok="$(k -n vyuham get job migrate -o jsonpath='{.status.succeeded}')"
  bad="$(k -n vyuham get job migrate -o jsonpath='{.status.failed}')"
  [ "$ok" = "1" ] && break
  if [ -n "$bad" ] && [ "$bad" != "0" ]; then
    k -n vyuham logs job/migrate --tail=100 || true
    echo "Migration failed: nothing else was changed; the running version keeps serving." >&2
    exit 1
  fi
  sleep 5
done
if [ "$ok" != "1" ]; then
  k -n vyuham logs job/migrate --tail=100 || true
  echo "Migration didn't finish in 15 minutes." >&2
  exit 1
fi
k -n vyuham logs job/migrate --tail=20 || true

echo "==> app"
k apply -f "$rendered" -l vyuham.dev/stage=app
for d in api worker beat; do
  k -n vyuham rollout status "deployment/$d" --timeout=10m
done
echo "Deployed $overlay."
