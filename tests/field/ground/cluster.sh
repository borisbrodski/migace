#!/usr/bin/env bash
# cluster.sh — a Kubernetes for the field tests with Podman, without root and without a Docker server.
#
#   cluster.sh up            makes the cluster (kind, one node), writes its kubeconfig, brings the images of the tests in
#   cluster.sh load <image>  brings an image from Podman into the cluster
#   cluster.sh env           prints the variables for a shell: eval "$(cluster.sh env)"
#   cluster.sh test [args]   runs the tests of tests/cluster/ on it; the arguments go to vitest
#   cluster.sh down          removes the cluster and the folder with the kubeconfig
#
# It needs podman, kind, kubectl and helm. k3s, which "npm run test:cluster:docker" uses, does not start here: it asks
# for the cgroup controller cpuset, which systemd does not give to a user unless root allows it. kind does not ask.
# CLUSTER is the name (default migace), CLUSTER_MEMORY the limit of its memory (default 4g, no swap), NODE_IMAGE the Kubernetes.
set -euo pipefail

SELF="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"
REPO="$(cd "$(dirname "$SELF")/../../.." && pwd)"
CLUSTER="${CLUSTER:-migace}"
NODE_IMAGE="${NODE_IMAGE:-docker.io/kindest/node:v1.34.11@sha256:44e222ee2132dab25ff87301682f89eb82c7880ea3a1bf543bfe9708fd08d67d}"
STATE="${XDG_CACHE_HOME:-$HOME/.cache}/migace-field/$CLUSTER"
IMAGES=(docker.io/library/postgres:18 docker.io/curlimages/curl:8.11.1 registry.k8s.io/pause:3.10)
export KIND_EXPERIMENTAL_PROVIDER=podman

load() {
    # Podman calls an image that it built localhost/<name>; Kubernetes looks for docker.io/library/<name>.
    local name="$1"
    case "$name" in
        */*) ;;
        *) name="docker.io/library/$1"; podman tag "$1" "$name" ;;
    esac
    podman save "$name" | podman exec -i "$CLUSTER-control-plane" ctr -n k8s.io images import - >/dev/null
}

# Podman 4.9 forgets this limit when the node is restarted, and "podman inspect" never shows it: the truth is in
# memory.max of its cgroup. So it is set again whenever somebody asks for the cluster.
limit() { podman update --memory "${CLUSTER_MEMORY:-4g}" --memory-swap "${CLUSTER_MEMORY:-4g}" "$CLUSTER-control-plane" >/dev/null; }

case "${1:-}" in
up)
    for tool in podman kind kubectl helm; do command -v "$tool" >/dev/null || { echo "cluster.sh: $tool is missing" >&2; exit 1; }; done
    mkdir -p "$STATE/bin"
    # The tests call "docker" to build an image; Podman takes the same arguments.
    printf '#!/bin/sh\nexec podman "$@"\n' > "$STATE/bin/docker"; chmod +x "$STATE/bin/docker"
    if ! kind get clusters 2>/dev/null | grep -qx "$CLUSTER"; then
        kind create cluster --name "$CLUSTER" --image "$NODE_IMAGE" --kubeconfig "$STATE/kubeconfig" --wait 90s
        limit
    else
        (umask 077; kind get kubeconfig --name "$CLUSTER" > "$STATE/kubeconfig"); limit
    fi
    for image in "${IMAGES[@]}"; do podman image exists "$image" || podman pull -q "$image" >/dev/null; load "$image"; done
    kubectl --kubeconfig "$STATE/kubeconfig" -n kube-system rollout status deployment/coredns --timeout=60s
    ;;
load) load "$2" ;;
env)
    limit 2>/dev/null || true
    printf 'export KUBECONFIG=%q PATH=%q:$PATH MIGACE_CLUSTER_REGISTRY= CLUSTER=%q MIGACE_CLUSTER_LOAD=%q\n' \
        "$STATE/kubeconfig" "$STATE/bin" "$CLUSTER" "$SELF load {image}"
    ;;
test) shift; eval "$("$SELF" env)"; cd "$REPO"; exec npx vitest run --config tests/cluster/vitest.config.ts "$@" ;;
down) kind delete cluster --name "$CLUSTER" --kubeconfig "$STATE/kubeconfig"; rm -rf "$STATE" ;;
*)    sed -n '2,13p' "$SELF"; exit 2 ;;
esac
