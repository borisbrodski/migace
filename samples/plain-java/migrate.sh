#!/bin/sh
# Brings a database to the state of this sample, without a build tool:
# the command mig of the npm package writes the migration script, and the runner sends it.
# Usage: ./migrate.sh <jdbc url> <user> [--install]     The password is read from MIGACE_PASSWORD.
# --install allows the run to install the schema into an empty database. Without it a run on an empty database stops.
set -e
cd "$(dirname "$0")"

# 1. Compile the snippets and the schema into one script, with its fingerprint file next to it.
(cd migace && npx migace compile --output ../build/migace/migration-script-pg.sql)

# 2. Send the script. The runner asks the database first and sends nothing to one that is up to date.
url="$1"
user="$2"
shift 2
java -cp "lib/migace-runner.jar:lib/postgresql.jar" org.openbrod.migace.Main --url "$url" --user "$user" "$@" build/migace/migration-script-pg.sql
