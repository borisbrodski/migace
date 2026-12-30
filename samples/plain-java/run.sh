#!/bin/sh
# Compiles and starts the application. It refuses to work on a database that is not at the state of the script.
# Usage: ./run.sh <jdbc url> <user>     The password is read from BOOKSTALL_DB_PASSWORD.
set -e
cd "$(dirname "$0")"

mkdir -p build/classes
javac -cp lib/migace-check.jar -d build/classes src/shop/Main.java
java -cp "build/classes:lib/migace-check.jar:lib/postgresql.jar" shop.Main "$1" "$2" build/migace/migration-script-pg.json
