#!/usr/bin/env bash
# build-releases.sh — two releases of the Spring sample with rolling upgrades, as images in the cluster.
#
#   1.3.0  the sample as it is, the first release that a rolling upgrade can start at
#   1.4.0  the next state of the sample: the column book.language
#
# A copy of the sample outside the repository is built with Gradle against build/staging, as a user of MIG-Ace has it.
# Needs: "npm run stage", a JDK 21, and the cluster of tests/field/ground/cluster.sh.
# Result: the images migace-field-bookshop:<release>, and <release>.json (the fingerprint) in $T3.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; REPO="$(cd "$HERE/../../.." && pwd)"
T3="${T3:-${XDG_CACHE_HOME:-$HOME/.cache}/migace-field/t3}"
SAMPLE="$REPO/samples/spring-boot-bookshop"; IN=src/main/migace
SETTINGS=$'dialects: [postgresql]\nname: bookshop\nha:\n  enabled: true\n'
VERSION="$(sed 's/-dev$/-SNAPSHOT/' "$REPO/version.txt" | tr -d '[:space:]')"
rm -rf "$T3/build"; mkdir -p "$T3/build"

gradle() { (cd "$1"; shift; ./gradlew --console=plain -q "-PmigaceVersion=$VERSION" "-PmigaceStaging=$REPO/build/staging" "$@"); }
copy() { cp -r "$SAMPLE" "$1"; rm -rf "$1/build" "$1/.gradle" "$1/next-state"; }
keep() { # folder, release
    local jar context="$T3/build/image-$2"
    jar="$(ls "$1"/build/libs/*.jar | grep -v -- '-plain.jar' | head -1)"
    cp "$1/build/resources/main/META-INF/migace/migration-script-pg.json" "$T3/$2.json"
    cp "$1/build/resources/main/META-INF/migace/migration-script-pg.sql" "$T3/$2.sql" 2>/dev/null || true
    mkdir -p "$context"; cp "$jar" "$context/bookshop.jar"; cp "$REPO/tests/cluster/Dockerfile" "$context/"
    podman build -q -t "migace-field-bookshop:$2" "$context" >/dev/null
    "$HERE/../ground/cluster.sh" load "migace-field-bookshop:$2"
    echo "$2: $(jq -r .fingerprint "$T3/$2.json")"
}

A="$T3/build/a"; copy "$A"
gradle "$A" --stop   # a daemon of before would run outside the limit of memory-guard.sh
# The releases of before are releases of which no instance runs any more.
sed -i -E 's/^(fingerprint: .*)$/\1\nha-relevant: false/' "$A/$IN/releases/"*
printf '%s' "$SETTINGS" > "$A/$IN/migace.yaml"
gradle "$A" migRelease '--args=1.3.0 --ha-relevant'
printf '%s  baseline: 1.3.0\n' "$SETTINGS" > "$A/$IN/migace.yaml"
gradle "$A" build
keep "$A" 1.3.0

B="$T3/build/b"; copy "$B"; cp -r "$SAMPLE/next-state/src" "$B/"
cp "$A/$IN/migace.yaml" "$B/$IN/"; cp "$A/$IN/releases/"* "$B/$IN/releases/"
gradle "$B" migRelease '--args=1.4.0 --ha-relevant'
gradle "$B" build
keep "$B" 1.4.0
gradle "$B" --stop
