#!/usr/bin/env bash
# memory-guard.sh — keeps the field tests from taking the last memory of a computer that others use too.
#
#   memory-guard.sh start            starts the guard as a service of the user; it outlives the shell
#   memory-guard.sh status           whether it runs, and what it saw last
#   memory-guard.sh stop             ends it
#   memory-guard.sh run <cmd...>     runs a command under a limit of memory, without swap, and as the first that the
#                                    kernel ends; refuses when less than START_MB is available
#   memory-guard.sh watch            the loop itself
#
# When less than FLOOR_MB is available, or everything stood still for memory for more than STALL % of the last ten
# seconds, the guard kills what the field tests started: the commands of "run", the cluster of cluster.sh, and the
# containers whose names start with migace-. It touches nothing else.
set -uo pipefail
SELF="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"
FLOOR_MB="${FLOOR_MB:-3000}"; START_MB="${START_MB:-5500}"; STALL="${STALL:-20}"; RUN_MB="${RUN_MB:-2500}"
NAMES="${NAMES:-^migace-}"; UNIT=migace-memory-guard; SLICE="${SLICE:-migacefield.slice}"   # another one must be a child, such as migacefield-search.slice: the guard ends migacefield.slice with all below it
LOG="${XDG_CACHE_HOME:-$HOME/.cache}/migace-field/memory-guard.log"; mkdir -p "$(dirname "$LOG")"

available() { awk '/^MemAvailable/ { print int($2 / 1024) }' /proc/meminfo; }
stalled() { awk '/^full/ { sub("avg10=", "", $2); print int($2) }' /proc/pressure/memory; }

case "${1:-}" in
start)
    systemctl --user is-active -q "$UNIT" && { echo "the guard runs already"; exit 0; }
    systemd-run --user -q --collect --unit "$UNIT" -p Restart=always -E "PATH=$PATH" -E "FLOOR_MB=$FLOOR_MB" -E "STALL=$STALL" "$SELF" watch
    sleep 1; exec "$SELF" status ;;
stop)   systemctl --user stop "$UNIT" ;;
status) echo "guard: $(systemctl --user is-active "$UNIT"); available $(available) MB, floor $FLOOR_MB MB, stalled $(stalled) %"; tail -3 "$LOG" 2>/dev/null ;;
run)
    shift; have="$(available)"
    [ "$have" -ge "$START_MB" ] || { echo "memory-guard.sh: $have MB available, $START_MB MB are needed to start" >&2; exit 75; }
    systemctl --user is-active -q "$UNIT" || { echo "memory-guard.sh: the guard does not run; start it first" >&2; exit 75; }
    exec systemd-run --user --scope -q --slice "$SLICE" -p "MemoryMax=${RUN_MB}M" -p MemorySwapMax=0 -- \
        bash -c 'echo 1000 > /proc/self/oom_score_adj; exec "$@"' _ "$@" ;;
watch)
    echo "$(date '+%F %T') watching: floor $FLOOR_MB MB, stall $STALL %" >> "$LOG"
    while sleep 1; do
        have="$(available)"; stall="$(stalled)"
        if [ "$have" -lt "$FLOOR_MB" ] || [ "$stall" -gt "$STALL" ]; then
            echo "$(date '+%F %T') STOPPED the field tests: available $have MB, stalled $stall %" >> "$LOG"
            systemctl --user kill -s KILL "$SLICE" 2>/dev/null
            # The test runner of tests/cluster, when it was not started with "run".
            pkill -KILL -u "$(id -u)" -f 'tests/cluster/vitest.config.ts' 2>/dev/null
            names="$(podman ps --format '{{.Names}}' | grep -E "$NAMES")" && podman kill $names >> "$LOG" 2>&1
            [ -z "${ONCE:-}" ] || exit 0
            sleep 10
        fi
    done ;;
*) sed -n '2,15p' "$SELF"; exit 2 ;;
esac
