#!/usr/bin/env bash
# handed-on.sh — does a pooler hand the settings of one client to the next one? No MIG-Ace in it.
#
#   handed-on.sh <entry>      needs scaled.sh up (NAME) with POOL=1, so that both clients meet the same session
#
# One client sets three settings that a migration script sets too, and leaves. Another one looks, and writes a row.
set -uo pipefail
S="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/scaled.sh"; P="$("$S" password)"; read -r H PO D < <("$S" at "$1"); B="migace-${NAME:-scaled}-primary"
q() { podman exec -i -e PGPASSWORD=$P $B psql -h $H -p $PO -U bookshop -d $D -XAtq "$@" 2>&1; }
podman exec -i $B psql -U bookshop -d bookshop -qc 'create schema if not exists shop; create table if not exists shop.x (i int)' 2>/dev/null
q -c "select pg_backend_pid() || ' sets' from (select set_config('default_transaction_read_only','on',false), set_config('search_path','elsewhere',false), set_config('lock_timeout','5s',false)) x"
q -c "select pg_backend_pid() || ' has read_only=' || current_setting('default_transaction_read_only') || ' search_path=' || current_setting('search_path') || ' lock_timeout=' || current_setting('lock_timeout')"
q -c 'insert into shop.x values (1)' | head -1
