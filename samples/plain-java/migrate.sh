#!/bin/sh
# Brings a database to the state of this sample, without a build tool:
# the command mig of the npm package writes the migration script, and the runner sends it.
# Usage: ./migrate.sh <jdbc url> <user>     The password is read from MIGACE_PASSWORD.
set -e
cd "$(dirname "$0")"

# 1. Compile the snippets and the schema into one script, with its fingerprint file next to it.
(cd migace && npx mig compile --output ../build/migace/migration-script-pg.sql)

# 2. Send the script. The runner asks the database first and sends nothing to one that is up to date.
java -cp "lib/migace-runner.jar:lib/postgresql.jar" org.openbrod.migace.Main --url "$1" --user "$2" build/migace/migration-script-pg.sql
