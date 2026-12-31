#!/usr/bin/env bash
# upgrade-under-load.sh — one rolling upgrade 1.3.0 -> 1.4.0 with three replicas, while the load of T1 goes on.
#
#   upgrade-under-load.sh <init-container|manual|job> <small|grown> <requests per second>
#
# The load runs in the cluster and goes through the Service of the application. The times of the steps are written
# down, and measure.mjs reads the record for each window. At the end the schema is compared with a fresh install,
# and the same script runs once more. Needs cluster.sh up and build-releases.sh. BEFORE and AFTER are the seconds of
# load before the upgrade and after finish (default 40 and 40); KEEP=1 leaves the namespace.
# POOLER=transaction (or session) puts PgBouncer between the application and the database; the migration keeps the
# address of the database itself, as values-pooler.yaml of the example does.
# TIGHT=1 makes the rules of the namespace tight, as the pages of the rights and of OpenShift describe them: the application
# has a user of the database that only reads and writes rows; every pod gets a user id that no image names (OpenShift
# gives such a one, but a longer number than a cluster without root has; here Helm writes it in, which does not reach the hooks of "job"), and limits; and a network policy
# keeps the pods from everything but the namespace and the names, so also from the API of the cluster. The question
# to the cluster is then switched off, as the page says; ASK=1 leaves it on, to see what finish says.
# EVENT is what happens around the upgrade (EVENT_S: for how many seconds, default 45):
#   report       a transaction has read the table book and stays open, from before start on
#   open-write   a transaction has changed a row of book and stays open, from before start on
#   database     the process of PostgreSQL is killed two seconds after start began, and comes back
#   old-pod      a pod of the old version is deleted two seconds after start began
#   scale-up     the deployment is scaled to five two seconds after start began
#   early-finish finish is called while old pods run
#   migrator     a report holds "book" for 25 s, so that start waits; the pod whose run waits there is killed
#   network      a report holds "book" for 20 s, so that start waits; four seconds after start began, the database is cut
#                off from everybody for 30 s (CUT_S): nothing is closed, the packets are lost
#   node         a report holds "book" for 20 s; the node, the only one, is restarted while start waits. helm loses the
#                cluster and is called again. The requests of that time are lost with the node
#   finish-killed  the pod of finish is killed as soon as it is there
#   finish-twice   two Jobs of finish at the same moment
#   rollback       after start the deployment goes back to 1.3.0, and then again to 1.4.0
#   rollback-late  after finish the deployment goes back to 1.3.0 for 40 s, and then again to 1.4.0
# Exit code 0: the play went through; the numbers are to be read, not judged here.
set -euo pipefail
WAY="${1:?way}"; VARIANT="${2:?small or grown}"; RATE="${3:?rate}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; REPO="$(cd "$HERE/../../.." && pwd)"
eval "$("$HERE/../ground/cluster.sh" env)"
T3="${T3:-${XDG_CACHE_HOME:-$HOME/.cache}/migace-field/t3}"
NS="t3-$(date +%H%M%S)-$WAY${POOLER:+-pooler}${TIGHT:+-tight}${ASK:+-ask}${EVENT:+-$EVENT}"; OUT="$T3/runs/$NS-$VARIANT-$RATE"; mkdir -p "$OUT/bin"
case "$VARIANT" in
    small) IDS=books=500,customers=1000,orders=2500,order-items=10000,reviews=2000 ;;
    grown) IDS=books=50000,customers=100000,orders=250000,order-items=1000000,reviews=200000 ;;
    *) echo "small or grown, not $VARIANT" >&2; exit 2 ;;
esac
CLUSTER_NODE="${CLUSTER:-migace}-control-plane"
LAUNCHER='["java","-cp","/app/bookshop.jar","-Dloader.main=org.openbrod.migace.Main","org.springframework.boot.loader.launch.PropertiesLauncher"]'
URL='jdbc:postgresql://postgresql:5432/bookshop'

k() { kubectl -n "$NS" "$@"; }
now() { date +%s%3N; }
mark() { printf '%s=%s\n' "$1" "$(now)" >> "$OUT/marks"; echo "$(date +%T) $1"; }
of() { sed -n "s/^$1=//p" "$OUT/marks"; }
db() { k exec -i deploy/postgresql -- psql -U bookshop -d "${DB:-bookshop}" -v ON_ERROR_STOP=1 "$@"; }
fingerprint() { jq -r .fingerprint "$T3/$1.json"; }
cleanup() {
    local code=$?
    { k get pods -o wide; k get events --sort-by=.lastTimestamp; } > "$OUT/cluster.log" 2>&1 || true
    [ "${KEEP:-}" = 1 ] || kubectl delete namespace "$NS" --wait=false >/dev/null 2>&1 || true
    exit "$code"
}
trap cleanup EXIT

deploy() { # release, more arguments of helm
    local release="$1"; shift
    helm -n "$NS" upgrade --install bookshop "$OUT/chart" $([ "$WAY" = manual ] && echo "--values $OUT/chart/values-manual.yaml") --set "migace.start=$WAY" \
        --set "image=migace-field-bookshop:$release" --set "migace.image=migace-field-bookshop:$release" \
        ${POOLER:+--set database.url=jdbc:postgresql://pgbouncer:6432/bookshop?autosave=conservative} \
        ${TIGHT:+--set database.user=bookshop_app --set database.passwordSecret.name=bookshop-app --post-renderer "$OUT/bin/foreign-user"} \
        $([ -z "${TIGHT:-}" ] || [ -n "${ASK:-}" ] || echo "--set migace.clusterCheck=false") \
        --set-string "migace.fingerprint=$(fingerprint "$release")" --set-json "migace.command=$LAUNCHER" "$@" >> "$OUT/helm.log" 2>&1
}
runner() { # name, release, arguments: the runner by hand, as a pod
    local name="$1" release="$2"; shift 2
    local args; args="$(jq -cn '$ARGS.positional' --args -- --url "${TO:-$URL}" --user bookshop --schema public "$@" --packed)"
    k apply -f - >/dev/null <<Y
apiVersion: v1
kind: Pod
metadata: { name: $name, labels: { app: by-hand } }
spec:
  restartPolicy: Never
  serviceAccountName: ${ACCOUNT:-bookshop-migace}
  securityContext: { runAsNonRoot: true, seccompProfile: { type: RuntimeDefault } }
  containers:
    - name: migace
      image: migace-field-bookshop:$release
      imagePullPolicy: IfNotPresent
      command: $LAUNCHER
      args: $args
      env: [ { name: MIGACE_PASSWORD, valueFrom: { secretKeyRef: { name: bookshop-database, key: password } } } ]
      securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ["ALL"] } }
      volumeMounts: [ { name: tmp, mountPath: /tmp } ]
  volumes: [ { name: tmp, emptyDir: {} } ]
Y
    ended pod "$name"
}
ended() { # pod or job, name: waits for its end, keeps its log, fails when it failed
    local kind="$1" name="$2" state
    for _ in $(seq 1 600); do
        if [ "$kind" = pod ]; then state="$(k get pod "$name" -o 'jsonpath={.status.phase}')"
        else state="$(k get job "$name" -o 'jsonpath={.status.succeeded}/{.status.failed}')"; fi
        case "$state" in Succeeded|1/*) k logs "$kind/$name" > "$OUT/$name.log"; return 0 ;; Failed|*/1) k logs "$kind/$name" > "$OUT/$name.log"; echo "$name failed:"; tail -5 "$OUT/$name.log"; return 1 ;; esac
        sleep 0.5
    done
    echo "$name did not end"; return 1
}

event_before() { # what is there before start begins
    local do
    case "${EVENT:-}" in
        report|migrator|network|node) do='select count(*) from book' ;;
        open-write) do='update book set title = title where id = 1' ;;
        *) return 0 ;;
    esac
    case "$EVENT" in migrator) EVENT_S="${EVENT_S:-25}" ;; network|node) EVENT_S="${EVENT_S:-20}" ;; esac
    db -c '\timing on' -c "begin" -c "$do" -c "select pg_sleep(${EVENT_S:-45})" -c commit > "$OUT/event.log" 2>&1 &
    sleep 2; mark event
}
event_during() {
    case "${EVENT:-}" in database|old-pod|scale-up|early-finish|migrator|network|node) ;; *) return 0 ;; esac
    (   sleep 2; mark event
        case "$EVENT" in
            database) k exec deploy/postgresql -- sh -c 'kill -QUIT 1' ;;
            old-pod) k delete pod --wait=false "$(k get pods -l app.kubernetes.io/name=bookshop -o json | jq -r '[.items[] | select(.spec.containers[0].image | endswith(":1.3.0"))][0].metadata.name')" ;;
            migrator)
                # Only a run that is at work counts: it holds the lock of a run, and its address names the pod.
                for _ in $(seq 1 150); do
                    ip="$(db -Atc "select host(a.client_addr) from pg_locks l join pg_stat_activity a using (pid) where l.locktype = 'advisory' and l.granted and a.wait_event_type = 'Lock' limit 1")"
                    [ -n "$ip" ] && break; sleep 0.1
                done
                echo "$(date +%T) the run that waits for the table has the address ${ip:-none}"
                k get pods -o json | jq -r '.items[] | select(.status.podIP == $ip) | .metadata.name' --arg ip "${ip:-none}" | while read -r pod; do
                    echo "killed: $pod"; k logs "$pod" --all-containers --tail=5 </dev/null 2>&1 | cut -c1-400 || true; k delete pod "$pod" --force --grace-period=0 </dev/null; done ;;
            network|node)
                for _ in $(seq 1 100); do [ "$(db -Atc "select count(*) from pg_locks l join pg_stat_activity a using (pid) where l.locktype = 'advisory' and l.granted and a.wait_event_type = 'Lock'")" = 1 ] && break; sleep 0.1; done
                echo "$(date +%T.%N) start waits for the table; what it did: $(db -Atc "select string_agg(part || ' ' || state, ', ') from mig_part_run where run_id = (select max(id) from mig_run)")"
                if [ "$EVENT" = network ]; then
                    link="$(podman exec "$CLUSTER_NODE" ip route get "$(k get pod -l app=postgresql -o 'jsonpath={.items[0].status.podIP}')" | grep -oE 'dev [^ ]+' | cut -d' ' -f2)"
                    podman exec "$CLUSTER_NODE" tc qdisc add dev "$link" root netem loss 100% && echo "$(date +%T.%N) cut: $link"; mark cut
                    sleep "${CUT_S:-30}"; podman exec "$CLUSTER_NODE" tc qdisc del dev "$link" root && echo "$(date +%T.%N) back"; mark cut_over
                else mark cut; podman restart -t 1 "$CLUSTER_NODE"; podman update --memory "${CLUSTER_MEMORY:-4g}" --memory-swap "${CLUSTER_MEMORY:-4g}" "$CLUSTER_NODE" >/dev/null   # a restart takes the limit away
                    echo "$(date +%T.%N) the node runs again"; mark cut_over; fi ;;
            scale-up) k scale deployment/bookshop --replicas=5 ;;
            early-finish) k create job finish-early --from=cronjob/bookshop-migace-finish; ended job finish-early ;;
        esac ) > "$OUT/event-during.log" 2>&1 &
}
# Every second: who waits for a lock, and for how long. The first column is the time.
watch_locks() {
    db -At > "$OUT/locks.txt" 2>&1 <<'Q' &
select 1 \g /dev/null
select clock_timestamp()::time(0), application_name, state, wait_event_type, round(extract(epoch from now() - query_start)::numeric, 1), left(regexp_replace(query, '\s+', ' ', 'g'), 90) from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' \watch 1
Q
    WATCHER=$!
}

echo "== $NS: $WAY, $VARIANT, $RATE/s; everything it writes is in $OUT"
kubectl create namespace "$NS" >/dev/null
kubectl label namespace "$NS" pod-security.kubernetes.io/enforce=restricted pod-security.kubernetes.io/enforce-version=latest >/dev/null
cp -r "$REPO/clients/kubernetes/example/bookshop" "$OUT/chart"; mkdir -p "$OUT/chart/charts"; cp -r "$REPO/clients/kubernetes/chart/migace" "$OUT/chart/charts/"
k apply -f "$REPO/tests/cluster/postgresql.yaml" >/dev/null
k rollout status deployment/postgresql --timeout=120s >/dev/null
if [ -n "${POOLER:-}" ]; then
    k apply -f - >/dev/null <<Y
apiVersion: v1
kind: Service
metadata: { name: pgbouncer }
spec: { selector: { app: pgbouncer }, ports: [ { port: 6432 } ] }
---
apiVersion: apps/v1
kind: Deployment
metadata: { name: pgbouncer }
spec:
  replicas: 1
  selector: { matchLabels: { app: pgbouncer } }
  template:
    metadata: { labels: { app: pgbouncer } }
    spec:
      enableServiceLinks: false
      securityContext: { runAsNonRoot: true, runAsUser: 70, seccompProfile: { type: RuntimeDefault } }
      containers:
        - name: pgbouncer
          image: docker.io/edoburu/pgbouncer:v1.26.2-p0
          imagePullPolicy: IfNotPresent
          command: ["sh", "-c"]
          args:
            - |
              umask 077
              printf '%s\n' '[databases]' "bookshop = host=postgresql dbname=bookshop pool_mode=$POOLER" '[pgbouncer]' 'listen_addr = 0.0.0.0' 'listen_port = 6432' \
                'auth_type = scram-sha-256' 'auth_file = /tmp/users' 'max_client_conn = 200' 'default_pool_size = 10' 'ignore_startup_parameters = extra_float_digits' > /tmp/b.ini
              printf '"bookshop" "%s"\n' "\$PASSWORD" > /tmp/users
              exec pgbouncer /tmp/b.ini
          env: [ { name: PASSWORD, valueFrom: { secretKeyRef: { name: bookshop-database, key: password } } } ]
          readinessProbe: { tcpSocket: { port: 6432 } }
          securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ["ALL"] } }
          volumeMounts: [ { name: tmp, mountPath: /tmp } ]
      volumes: [ { name: tmp, emptyDir: {} } ]
Y
    k rollout status deployment/pgbouncer --timeout=90s >/dev/null
fi
if [ -n "${TIGHT:-}" ]; then
    printf '#!/usr/bin/env bash\nexec sed -E "s/^( *)runAsNonRoot: true/&\\n\\1runAsUser: 54321/"\n' > "$OUT/bin/foreign-user"; chmod +x "$OUT/bin/foreign-user"
    k apply -f - >/dev/null <<Y
apiVersion: v1
kind: LimitRange
metadata: { name: limits }
spec: { limits: [ { type: Container, default: { memory: 512Mi, cpu: "2" }, defaultRequest: { memory: 64Mi, cpu: 10m } } ] }
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: { name: only-this-namespace }
spec:
  podSelector: { matchExpressions: [ { key: app, operator: NotIn, values: [postgresql] } ] }
  policyTypes: [Egress]
  egress:
    - to: [ { podSelector: {} } ]
    - to: [ { namespaceSelector: { matchLabels: { kubernetes.io/metadata.name: kube-system } } } ]
      ports: [ { port: 53, protocol: UDP }, { port: 53, protocol: TCP } ]
Y
    if [ "$WAY" != manual ]; then # that way makes its users itself, below
        db -qc "create role bookshop_app login password 'a-password-of-the-tests'; alter default privileges for role bookshop in schema public grant select, insert, update, delete on tables to bookshop_app;
            alter default privileges for role bookshop in schema public grant usage, select on sequences to bookshop_app"
        k create secret generic bookshop-app --from-literal=password=a-password-of-the-tests >/dev/null
    fi
fi
if [ "$WAY" = manual ]; then
    # Nobody in the cluster migrates: the pods wait until a host has run start. The application and the pods that wait
    # have users of their own, as values-manual.yaml says; their password is that of the throwaway database.
    db -qc "create role bookshop_app login password 'a-password-of-the-tests'; create role bookshop_reader login password 'a-password-of-the-tests';
        alter default privileges for role bookshop in schema public grant select, insert, update, delete on tables to bookshop_app;
        alter default privileges for role bookshop in schema public grant usage, select on sequences to bookshop_app"
    for each in bookshop-app bookshop-reader; do k create secret generic "$each" --from-literal=password=a-password-of-the-tests >/dev/null; done
    deploy 1.3.0; runner install-by-hand 1.3.0 --install
    db -qc "grant select on mig_meta to bookshop_reader"   # the step of the page after the first install
    k rollout status deployment/bookshop --timeout=300s >/dev/null
else deploy 1.3.0 --wait --timeout 5m; fi
# The seed sets the sequence back, so no instance may hold a block of its keys: no pods while it runs.
k scale deployment/bookshop --replicas=0 >/dev/null; k wait --for=delete pod -l app.kubernetes.io/name=bookshop --timeout=90s >/dev/null
printf '#!/usr/bin/env bash\nwhile [ $# -gt 0 ]; do case "$1" in -h|-p|-U|-d) shift 2 ;; *) break ;; esac; done\nexec kubectl -n %q exec -i deploy/postgresql -- env PGOPTIONS="${PGOPTIONS:-}" psql -U bookshop -d bookshop "$@"\n' "$NS" > "$OUT/bin/psql"; chmod +x "$OUT/bin/psql"
PATH="$OUT/bin:$PATH" node "$REPO/tests/field/ground/seed.mjs" bookshop "$VARIANT" 42 > "$OUT/seed.log" 2>&1 || { tail -5 "$OUT/seed.log"; exit 1; }
db -qc 'vacuum analyze'
k scale deployment/bookshop --replicas=3 >/dev/null; k rollout status deployment/bookshop --timeout=300s >/dev/null

k create configmap load --from-file="$REPO/tests/field/ground/load.mjs" >/dev/null
k apply -f - >/dev/null <<Y
apiVersion: v1
kind: Pod
metadata: { name: load }
spec:
  restartPolicy: OnFailure
  securityContext: { runAsNonRoot: true, runAsUser: 1000, seccompProfile: { type: RuntimeDefault } }
  containers:
    - name: load
      image: docker.io/library/node:22-alpine
      imagePullPolicy: IfNotPresent
      securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ["ALL"] } }
      command: ["sh", "-c"]
      args:
        - |
          node /load/load.mjs --url http://bookshop --rate $RATE --seconds 7200 --record /tmp/record-\$(date +%s) --seed 200 --ids $IDS > /tmp/said 2>&1 &
          p=\$!
          while [ ! -f /tmp/stop ] && kill -0 \$p; do sleep 0.5; done
          kill -TERM \$p; wait \$p; touch /tmp/done; sleep 900
      volumeMounts: [ { name: tmp, mountPath: /tmp }, { name: load, mountPath: /load } ]
  volumes: [ { name: tmp, emptyDir: {} }, { name: load, configMap: { name: load } } ]
Y
k wait --for=condition=Ready pod/load --timeout=120s >/dev/null
sleep 20   # the warm-up does not count
# Who is connected to the database: with a pooler, its address and no pod of the application.
db -Atc "select client_addr, application_name, count(*) from pg_stat_activity where client_addr is not null group by 1, 2" > "$OUT/clients.txt"
k get pods -l app=pgbouncer -o 'jsonpath={.items[*].status.podIP}' > "$OUT/pooler-ip.txt"
mark before; sleep "${BEFORE:-40}"

event_before; watch_locks
mark upgrade; event_during
if [ "$WAY" = manual ]; then
    deploy 1.4.0; runner start-by-hand 1.4.0 --phase start; mark started
    k rollout status deployment/bookshop --timeout=600s >/dev/null
elif [ "$WAY-${EVENT:-}" = job-migrator ]; then
    # The Job is not started again by itself: the page says to run helm upgrade again.
    if deploy 1.4.0 --wait --timeout 10m; then echo "helm upgrade went through at once"; else echo "helm: $(tail -3 "$OUT/helm.log" | tr '\n' ' ')"; deploy 1.4.0 --wait --timeout 10m; echo "the second helm upgrade went through"; fi
elif [ "${EVENT:-}" = node ]; then
    deploy 1.4.0 --wait --timeout 10m && echo "helm upgrade went through at once" || echo "helm: $(tail -2 "$OUT/helm.log" | tr '\n' ' ' | cut -c1-300)"
    for _ in $(seq 1 240); do kubectl get --raw /readyz >/dev/null 2>&1 && k get pods >/dev/null 2>&1 && break; sleep 1; done; mark node_back
    for n in 1 2 3 4 5 6; do deploy 1.4.0 --wait --timeout 3m && echo "helm upgrade number $((n + 1)) went through" && break || { echo "helm again: $(tail -1 "$OUT/helm.log" | cut -c1-300)"; sleep 10; }; done
else deploy 1.4.0 --wait --timeout 10m; fi
mark rolled_out
# helm says done when the new pods are ready; an old one still waits in its preStop.
for _ in $(seq 1 120); do
    [ "$(k get pods -l app.kubernetes.io/name=bookshop --no-headers | wc -l)" = 3 ] && break; sleep 1
done
mark old_gone; kill "$WATCHER" 2>/dev/null || true
k logs -l app.kubernetes.io/name=bookshop --all-containers --prefix --tail=-1 > "$OUT/pods.log" 2>&1 || true
k logs -l app.kubernetes.io/name=migace --all-containers --prefix --tail=-1 > "$OUT/jobs.log" 2>&1 || true
if [ "${EVENT:-}" = rollback ]; then
    mark back; deploy 1.3.0 --wait --timeout 5m; mark back_done; sleep 10; deploy 1.4.0 --wait --timeout 5m; mark forth_done
    for _ in $(seq 1 120); do [ "$(k get pods -l app.kubernetes.io/name=bookshop --no-headers | wc -l)" = 3 ] && break; sleep 1; done
fi
sleep 15; mark finish
if [ "${EVENT:-}" = finish-killed ]; then
    k create job finish-1 --from=cronjob/bookshop-migace-finish >/dev/null
    for _ in $(seq 1 200); do first="$(k get pods -l job-name=finish-1 --field-selector=status.phase=Running -o name | head -1)"; [ -n "$first" ] && break; sleep 0.05; done
    echo "killed: $first"; k delete "$first" --force --grace-period=0 2>/dev/null; ended job finish-1 || { k get job finish-1; k create job finish-2 --from=cronjob/bookshop-migace-finish >/dev/null; ended job finish-2; }
elif [ "${EVENT:-}" = finish-twice ]; then
    k create job finish-1 --from=cronjob/bookshop-migace-finish >/dev/null & k create job finish-2 --from=cronjob/bookshop-migace-finish >/dev/null; wait $!
    ended job finish-1; ended job finish-2; tail -n 2 "$OUT/finish-1.log" "$OUT/finish-2.log"
elif [ "$WAY" = manual ]; then runner finish-by-hand 1.4.0 --phase finish $([ -z "${TIGHT:-}" ] || [ -n "${ASK:-}" ] || echo --no-cluster-check)
elif [ -n "${TIGHT:-}" ]; then
    # The network of kind takes up to a second until a policy holds for a new pod, and a run could ask the cluster before.
    k create job finish-1 --from=cronjob/bookshop-migace-finish --dry-run=client -o json | jq '.spec.template.spec.containers[0].command |= ["sh", "-c", "sleep 5; exec \"$@\"", "--"] + .' | k apply -f - >/dev/null; ended job finish-1
else k create job finish-1 --from=cronjob/bookshop-migace-finish >/dev/null; ended job finish-1; fi
mark finished
if [ "${EVENT:-}" = rollback-late ]; then
    mark late; deploy 1.3.0; sleep 40; k get pods -l app.kubernetes.io/name=bookshop
    k get pods -l app.kubernetes.io/name=bookshop -o json | jq -r '.items[] | select(.spec.containers[0].image | endswith(":1.3.0")) | .metadata.name' | while read -r pod; do echo "-- $pod"; k logs "$pod" --all-containers --tail=6 </dev/null 2>&1 | cut -c1-500 || true; done
    deploy 1.4.0 --wait --timeout 5m; mark late_done
fi
sleep "${AFTER:-40}"; mark end

k exec load -- touch /tmp/stop
for _ in $(seq 1 80); do k exec load -- test -f /tmp/done 2>/dev/null && break; sleep 0.5; done
k exec load -- sh -c 'cat /tmp/record-*' > "$OUT/record.jsonl"; k exec load -- cat /tmp/said > "$OUT/load.log"

{
    echo "restarts: $(k get pods -l app.kubernetes.io/name=bookshop -o 'jsonpath={.items[*].status.containerStatuses[0].restartCount}')"
    for window in "before before upgrade" "start+rollout upgrade old_gone" "between old_gone finish" "finish finish finished" "after finished end"; do
        read -r name from to <<< "$window"
        echo "-- $name"; node "$REPO/tests/field/ground/measure.mjs" "$OUT/record.jsonl" --from "$(of "$from")" --to "$(of "$to")" || true
    done
    for window in "cut cut cut_over" "after-the-cut cut_over old_gone" "rolled-back back back_done" "forward-again back_done forth_done" "late-rollback late late_done"; do
        read -r name from to <<< "$window"; [ -n "$(of "$from")" ] || continue
        echo "-- $name"; node "$REPO/tests/field/ground/measure.mjs" "$OUT/record.jsonl" --from "$(of "$from")" --to "$(of "$to")" || true
    done
    echo "-- the load said"; cat "$OUT/load.log"
} | tee "$OUT/numbers.txt"

# The rule of T2: the same schema as a fresh install, and nothing left to do.
db -qc 'create database fresh'
ACCOUNT=default   # nothing here asks the cluster, and with "job" the account of the chart is there for its Jobs alone
TO="$URL"; TO="${TO%/*}/fresh" runner install-fresh 1.4.0 --install
for each in bookshop fresh; do k exec deploy/postgresql -- pg_dump -U bookshop --schema-only --no-owner --no-privileges "$each" | grep -v '^\\\(un\)\?restrict' > "$OUT/$each.schema.sql"; done
# A column added later stands last in its table: only the order of the lines may differ, and that is said.
sorted() { sed 's/,$//' "$1" | sort; }
if diff "$OUT/fresh.schema.sql" "$OUT/bookshop.schema.sql" > "$OUT/schema.diff"; then echo "schema: the same as a fresh install"
elif diff <(sorted "$OUT/fresh.schema.sql") <(sorted "$OUT/bookshop.schema.sql") >> "$OUT/schema.diff"; then echo "schema: the same as a fresh install, except for the order of columns"
else echo "schema: DIFFERS from a fresh install:"; head -40 "$OUT/schema.diff"; fi
runner again 1.4.0; echo "once more: $(tail -1 "$OUT/again.log")"
