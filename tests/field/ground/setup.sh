#!/usr/bin/env bash
# setup.sh — T1 item 1: checks what this computer has for the field tests, and says what is
# missing. It installs nothing by itself.
#
# Run from anywhere:  bash tests/field/ground/setup.sh
#
# What it checks (the tools the specs name):
#   - Node 22 or newer (the version of .tool-versions when there is one)
#   - npm, and the packages of the workspace installed (node_modules)
#   - a JDK 21 or newer (for the Gradle plugin and the runner)
#   - Gradle (only for the Gradle plugin; its wrapper is seeded by torhaus-gradle-seed)
#   - PostgreSQL 15 or newer, with its client tools psql, pg_dump, initdb, pg_ctl
#   - a PostgreSQL server answering on $PGHOST (default /workspace/pgrun, port 5432)
#   - Docker, kubectl, helm (only for the cluster tests, T3; missing is fine here)
#   - the staged artifacts of `npm run stage` under build/staging/
#
# Exit code: 0 when everything the field tests need is there; 1 when something is missing.
# The cluster tools are never a failure: this installation has no Docker and no Kubernetes.

set -u

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
PGHOST="${PGHOST:-/workspace/pgrun}"
PGPORT="${PGPORT:-5432}"

missing=0
note_missing() { printf 'MISSING  %s\n' "$1"; missing=1; }
note_extra()  { printf 'missing  %s (only needed for the cluster tests: fine here)\n' "$1"; }
ok()         { printf 'ok       %s\n' "$1"; }

echo "== setup.sh: what this computer has =="
echo "repo:    ${REPO_ROOT}"
echo "date:    $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo

# --- Node -------------------------------------------------------------------
want_node=""
if [ -f "${REPO_ROOT}/.tool-versions" ]; then
    want_node="$(awk '$1=="node"{print $2}' "${REPO_ROOT}/.tool-versions")"
fi
if command -v node >/dev/null 2>&1; then
    have="$(node -v 2>/dev/null)"
    major="${have#v}"; major="${major%%.*}"
    if [ -n "${want_node}" ]; then
        if [ "${have}" = "v${want_node}" ] || [ "${have#v}" = "${want_node}" ]; then
            ok "node ${have} (the version of .tool-versions)"
        else
            note_missing "node ${have}, but .tool-versions pins ${want_node}"
        fi
    elif [ "${major}" -ge 22 ] 2>/dev/null; then
        ok "node ${have}"
    else
        note_missing "node ${have}, but 22 or newer is needed"
    fi
    # npm
    if command -v npm >/dev/null 2>&1; then
        ok "npm $(npm -v 2>/dev/null)"
    else
        note_missing "npm"
    fi
    # the workspace installed
    if [ -d "${REPO_ROOT}/node_modules" ]; then
        ok "node_modules present (npm ci has run)"
    else
        note_missing "node_modules — run npm ci in ${REPO_ROOT}"
    fi
else
    note_missing "node"
fi

# --- Java --------------------------------------------------------------------
if command -v java >/dev/null 2>&1; then
    jver="$(java -version 2>&1 | head -1)"
    ok "java: ${jver}"
    jmajor="$(java -version 2>&1 | head -1 | sed -n 's/.*version "\([0-9]*\).*/\1/p')"
    if [ -n "${jmajor}" ] && [ "${jmajor}" -lt 21 ] 2>/dev/null; then
        note_missing "JDK 21 or newer is needed for the runner and the Gradle plugin (have ${jmajor})"
    fi
else
    note_missing "java (a JDK 21 or newer, for the runner and the Gradle plugin)"
fi

# --- Gradle --------------------------------------------------------------------
if command -v gradle >/dev/null 2>&1; then
    ok "gradle $(gradle --version 2>/dev/null | awk '/^Gradle/{print $2}')"
else
    note_missing "gradle (needed for the Gradle plugin tests; in this installation run /home/agent/bin/torhaus-gradle-seed in a project first)"
fi

# --- PostgreSQL ------------------------------------------------------------------
if command -v psql >/dev/null 2>&1; then
    ok "psql $(psql --version 2>/dev/null | awk '{print $NF}')"
else
    note_missing "psql (PostgreSQL 15 or newer)"
fi
for tool in pg_dump initdb pg_ctl createdb dropdb pg_isready; do
    if command -v "${tool}" >/dev/null 2>&1; then
        ok "${tool}"
    else
        note_missing "${tool} (PostgreSQL server packages)"
    fi
done

# --- the server answers -----------------------------------------------------------
if command -v pg_isready >/dev/null 2>&1; then
    if pg_isready -h "${PGHOST}" -p "${PGPORT}" >/dev/null 2>&1; then
        server_ver="$(psql -h "${PGHOST}" -p "${PGPORT}" -U postgres -Atc 'show server_version' 2>/dev/null)"
        if [ -n "${server_ver}" ]; then
            ok "PostgreSQL server ${server_ver} on ${PGHOST}:${PGPORT}"
        else
            ok "PostgreSQL server answers on ${PGHOST}:${PGPORT} (version not read; is the user postgres?)"
        fi
    else
        note_missing "a PostgreSQL server answering on ${PGHOST}:${PGPORT} — start one with:
             initdb -D /workspace/pgdata -U postgres --auth=trust
             pg_ctl -D /workspace/pgdata -l /workspace/logs/postgres.log -o \"-p ${PGPORT} -k ${PGHOST} -c listen_addresses=''\" start"
    fi
fi

# --- cluster tools (never a failure here) ------------------------------------------
for tool in docker kubectl helm; do
    if command -v "${tool}" >/dev/null 2>&1; then
        ok "${tool} $(command "${tool}" --version 2>/dev/null | head -1)"
    else
        note_extra "${tool}"
    fi
done

# --- the staged artifacts ---------------------------------------------------------------
if [ -d "${REPO_ROOT}/build/staging/npm" ] && [ -d "${REPO_ROOT}/build/staging/runner" ]; then
    ok "build/staging (npm run stage has run): $(ls "${REPO_ROOT}/build/staging/npm" | tr '\n' ' ')"
else
    note_missing "build/staging — run npm run build && npm run stage in ${REPO_ROOT}"
fi

echo
if [ "${missing}" -eq 0 ]; then
    echo "== everything the field tests need is here =="
    exit 0
else
    echo "== something is missing (see MISSING above) =="
    exit 1
fi