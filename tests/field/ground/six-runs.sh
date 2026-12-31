#!/usr/bin/env bash
# Six load runs for T1: stop app, seed, (vacuum analyze on grown), start app, warm up, measure.
# Rates: 10, 50, 200, then 200, 50, 10. Each: 20 s warm-up at the same rate, then 60 s run.
#
#   six-runs.sh <small|grown> [database]
#
# small: database load_small, records in /workspace/scratch/load2/.
# grown: database load_grown, records in /workspace/scratch/load-grown/.
# The script ends every java process before it seeds.
set -euo pipefail

VARIANT=${1:?usage: six-runs.sh <small|grown> [database]}
case "$VARIANT" in
    small) DB=${2:-load_small};  OUT=/workspace/scratch/load2;      IDS=books=500,customers=1000,orders=2500,order-items=10000,reviews=2000 ;;
    grown) DB=${2:-load_grown};  OUT=/workspace/scratch/load-grown; IDS=books=50000,customers=100000,orders=250000,order-items=1000000,reviews=200000 ;;
    *) echo "variant must be small or grown, not \"$VARIANT\"" >&2; exit 2 ;;
esac

REPO=/workspace/migace
JAR=$REPO/samples/spring-boot-bookshop/build/libs/spring-boot-bookshop-1.3.0.jar
LOG=/workspace/logs
mkdir -p "$OUT" "$LOG"

export PGHOST=/workspace/pgrun
export PGUSER=postgres
PORT=18100
URL="http://127.0.0.1:$PORT"
RATES=(10 50 200 200 50 10)

# --- helpers -------------------------------------------------------------------

stop_app() {
    local pids
    pids=$(pgrep -x java 2>/dev/null || true)
    if [ -n "$pids" ]; then
        for pid in $pids; do
            kill "$pid" 2>/dev/null || true
        done
        for i in $(seq 1 15); do
            pids=$(pgrep -x java 2>/dev/null || true)
            [ -z "$pids" ] && break
            sleep 1
        done
        pids=$(pgrep -x java 2>/dev/null || true)
        if [ -n "$pids" ]; then
            for pid in $pids; do kill -9 "$pid" 2>/dev/null || true; done
            sleep 1
        fi
    fi
}

start_app() {
    echo "  starting application..."
    java -jar "$JAR" \
        --bookshop.database=check \
        --server.port=$PORT \
        --spring.datasource.url=jdbc:postgresql://127.0.0.1:5432/$DB \
        --spring.datasource.username=postgres \
        > "$LOG/bookshop-load-$VARIANT.log" 2>&1 &
    echo "  app pid $!, waiting for it to answer..."
    for i in $(seq 1 90); do
        local code
        code=$(curl -s -o /dev/null -w '%{http_code}' "$URL/books/1" 2>/dev/null || echo 000)
        if [ "$code" = "200" ]; then
            echo "  app is answering (after ${i}s)"
            return 0
        fi
        sleep 1
    done
    echo "  ERROR: app did not answer in 90 s" >&2
    tail -30 "$LOG/bookshop-load-$VARIANT.log" >&2
    exit 1
}

seed_db() {
    echo "  seeding..."
    node "$REPO/tests/field/ground/seed.mjs" "$DB" "$VARIANT" 42
    if [ "$VARIANT" = "grown" ]; then
        echo "  vacuum analyze (the first minutes would otherwise measure the housekeeping)"
        psql -q -c "vacuum analyze" "$DB"
    fi
}

warm_up() {
    local rate=$1
    echo "  warm-up: 20s at ${rate}/s..."
    node "$REPO/tests/field/ground/load.mjs" \
        --url "$URL" \
        --rate "$rate" \
        --seconds 20 \
        --record "$OUT/warm-${rate}.jsonl" \
        --ids "$IDS" \
        --seed 100
    echo "  warm-up done"
}

run_and_measure() {
    local rate=$1
    local label=$2
    echo "  run: ${rate}/s for 60s..."
    node "$REPO/tests/field/ground/load.mjs" \
        --url "$URL" \
        --rate "$rate" \
        --seconds 60 \
        --record "$OUT/${label}.jsonl" \
        --ids "$IDS" \
        --seed 200
    echo "  measuring..."
    node "$REPO/tests/field/ground/measure.mjs" "$OUT/${label}.jsonl"
}

check_2xx() {
    local file=$1
    local total fails
    total=$(wc -l < "$file")
    fails=$(python3 -c "
import json, sys
recs = [json.loads(l) for l in open('$file')]
bad = [r for r in recs if isinstance(r['result'], str) or (isinstance(r['result'], int) and r['result'] >= 400)]
print(len(bad))
")
    echo "  $file: $total lines, $fails non-2xx"
    if [ "$fails" -gt 0 ]; then
        echo "  WARNING: non-2xx answers found"
        python3 -c "
import json
recs = [json.loads(l) for l in open('$file')]
bad = [r for r in recs if isinstance(r['result'], str) or (isinstance(r['result'], int) and r['result'] >= 400)]
for r in bad[:5]: print(' ', r)
"
    fi
}

# --- main ----------------------------------------------------------------------

echo "=== T1 six runs ($VARIANT, database $DB) ==="
echo "Start: $(date -Iseconds)"

for i in "${!RATES[@]}"; do
    rate=${RATES[$i]}
    label="r$((i+1))-${rate}"
    echo ""
    echo "--- Run $((i+1)): rate ${rate}/s ---"

    stop_app
    sleep 1

    seed_db

    start_app

    warm_up "$rate"

    run_and_measure "$rate" "$label"

    check_2xx "$OUT/${label}.jsonl"

    stop_app
    sleep 1
done

echo ""
echo "=== All six runs done ==="
echo "Records:"
ls -la "$OUT"/r*.jsonl
echo "End: $(date -Iseconds)"
