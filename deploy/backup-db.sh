#!/usr/bin/env sh
# Nightly backup of Vyuham's own Postgres (accounts, dashboards, encrypted connection passwords), kept away from the
# provider that hosts it. Run it from cron next to backup-data.sh, e.g.:
#   0 2 * * *  cd /opt/vyuham && ./deploy/backup-db.sh >> /var/log/vyuham-backup.log 2>&1
# Keeps 14 days in $BACKUP_DIR; with BACKUP_S3_URI set (in .env.prod) each dump is also copied there with the aws CLI.
# Restoring, and proving it worked: DEPLOY.md, "Restore drill". The dump can't open customers' database passwords
# without CONNECTIONS_KEY, so keep that key somewhere else, never next to the backups.
set -eu

cd "$(dirname "$0")/.."
BACKUP_DIR="${BACKUP_DIR:-/var/backups/vyuham}"
KEEP_DAYS="${KEEP_DAYS:-14}"
IMAGE="${PG_IMAGE:-postgres:18-alpine}"  # must be at least as new as the server
STAMP="$(date -u +%Y-%m-%dT%H%MZ)"
FILE="db-$STAMP.dump"

setting() { sed -n "s/^$1=//p" .env.prod 2>/dev/null | tail -n 1; }
# The owner's direct (unpooled) URL: the API's own role is held back by row-level security and would dump nothing.
URL="${BACKUP_DATABASE_URL:-$(setting MIGRATIONS_DATABASE_URL)}"
BACKUP_S3_URI="${BACKUP_S3_URI:-$(setting BACKUP_S3_URI)}"
if [ -z "$URL" ]; then
  echo "$(date -u) ERROR: set MIGRATIONS_DATABASE_URL in .env.prod (the owner's unpooled URL)" >&2
  exit 1
fi
PGURL="$(printf '%s' "$URL" | sed 's/^postgresql+psycopg:/postgresql:/')"
export PGURL

umask 077
mkdir -p "$BACKUP_DIR"
# The URL goes in through the environment, so the password isn't in this server's process list.
if ! docker run --rm -e PGURL -v "$BACKUP_DIR":/backup "$IMAGE" \
  sh -c 'pg_dump -Fc --no-owner --no-privileges -f "/backup/$1" -d "$PGURL" && pg_restore -l "/backup/$1" | grep -q "TABLE DATA public user "' sh "$FILE"; then
  echo "$(date -u) ERROR: the database backup failed or has no accounts in it; removed $FILE" >&2
  rm -f "$BACKUP_DIR/$FILE"
  exit 1
fi
echo "$(date -u) wrote $BACKUP_DIR/$FILE ($(du -h "$BACKUP_DIR/$FILE" | cut -f1)), readable"

if [ -n "$BACKUP_S3_URI" ]; then
  aws s3 cp "$BACKUP_DIR/$FILE" "$BACKUP_S3_URI/$FILE"
  echo "$(date -u) copied to $BACKUP_S3_URI/$FILE"
fi

find "$BACKUP_DIR" -name 'db-*.dump' -mtime +"$KEEP_DAYS" -delete
