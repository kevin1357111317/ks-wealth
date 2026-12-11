#!/usr/bin/env bash
# Apply supabase/migrations/ to a throwaway local Postgres and print the schema fingerprint.
# Compare it with production:  run schema_fingerprint.sql there (Supabase MCP execute_sql or SQL editor),
# then  diff <(LC_ALL=C sort prod.txt) <(LC_ALL=C sort local.txt)   — no output means identical.
#
# Needs Postgres server binaries (initdb/pg_ctl). Supabase-managed pieces (auth, roles, pg_cron,
# pg_net, http, vault, realtime publication) are replaced by local_stubs.sql.
# If the local server is older than 17, the PG17-only MAINTAIN privilege is dropped before applying;
# the fingerprint ignores MAINTAIN for the same reason.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
MIG="$HERE/../migrations"
BIN=${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}
WORK=$(mktemp -d)
PORT=${PG_PORT:-54331}
RUNAS=()
if [ "$(id -u)" = 0 ]; then id postgres >/dev/null 2>&1 || useradd -m postgres; chown postgres "$WORK"; RUNAS=(su postgres -c); fi
run() { if [ ${#RUNAS[@]} -gt 0 ]; then "${RUNAS[@]}" "$*"; else bash -c "$*"; fi; }
run "$BIN/initdb -D $WORK/data -U postgres --auth=trust -E UTF8 --locale=C.UTF-8" >/dev/null
run "$BIN/pg_ctl -D $WORK/data -o '-p $PORT -k $WORK' -l $WORK/log -w start" >/dev/null
trap 'run "$BIN/pg_ctl -D $WORK/data -m fast stop" >/dev/null; rm -rf "$WORK"' EXIT
P=(psql -h "$WORK" -p "$PORT" -U postgres -d postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -f "$HERE/local_stubs.sql" 2>&1 | grep -v -e wal_level -e HINT >&2 || true
MAJOR=$("$BIN/postgres" --version | grep -oE '[0-9]+' | head -1)
for f in "$MIG"/*.sql; do
  sed -E '/create extension if not exists (pg_cron|pg_net|http) /d' "$f" \
    | { if [ "$MAJOR" -lt 17 ]; then sed -E 's/, maintain,/,/g'; else cat; fi; } \
    | "${P[@]}" --single-transaction >/dev/null
done
"${P[@]}" -At -f "$HERE/schema_fingerprint.sql"
