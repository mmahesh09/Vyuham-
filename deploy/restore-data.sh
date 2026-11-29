#!/usr/bin/env sh
# Restore the data volume (uploaded datasets, report files) from a backup made by backup-data.sh.
#   ./deploy/restore-data.sh /var/backups/vyuham/data-2026-11-30T0215Z.tar.gz
# Stops the API, worker and beat, keeps the current contents as a safety copy, unpacks the backup and
# starts everything again. Restore Postgres to the same point in time with your provider first, so the
# database's dataset records match the files.
set -eu

cd "$(dirname "$0")/.."
BACKUP="${1:?usage: $0 <backup .tar.gz>}"
VOLUME="vyuham_appdata"
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.prod"
STAMP="$(date -u +%Y-%m-%dT%H%MZ)"
SAFETY_DIR="${BACKUP_DIR:-/var/backups/vyuham}"

[ -f "$BACKUP" ] || { echo "No such backup: $BACKUP" >&2; exit 1; }
tar -tzf "$BACKUP" >/dev/null || { echo "$BACKUP is not a readable .tar.gz; nothing was changed." >&2; exit 1; }
BACKUP_ABS="$(cd "$(dirname "$BACKUP")" && pwd)/$(basename "$BACKUP")"

$COMPOSE stop backend worker beat
mkdir -p "$SAFETY_DIR"
docker run --rm -v "$VOLUME":/data:ro -v "$SAFETY_DIR":/backup alpine:3.20 \
  tar -czf "/backup/pre-restore-$STAMP.tar.gz" -C /data .
echo "Current data saved to $SAFETY_DIR/pre-restore-$STAMP.tar.gz"

# 10001 is the API's user in backend/Dockerfile; the files must stay writable by it.
docker run --rm -v "$VOLUME":/data -v "$BACKUP_ABS":/restore.tar.gz:ro alpine:3.20 \
  sh -c 'find /data -mindepth 1 -delete && tar -xzf /restore.tar.gz -C /data && chown -R 10001 /data'

$COMPOSE up -d
echo "Restored $BACKUP. Check: curl https://\$API_DOMAIN/health/ready"
