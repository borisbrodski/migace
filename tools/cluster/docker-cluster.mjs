// A Kubernetes for the tests on a cluster, in Docker: k3s as one container. Nothing is installed for it, and
// everything it brings goes again: the container with its volumes, the images of the tests, the kubeconfig, and
// every image that Docker did not have before.
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

/** The Kubernetes of the tests. Its version is pinned, so that a run is the same tomorrow. */
export const K3S_IMAGE = 'rancher/k3s:v1.34.1-k3s1';
/** The images that a run pulls into Docker. Those that were not there before are removed at the end. */
export const PULLED = [K3S_IMAGE, 'eclipse-temurin:21-jre'];
/** The images that the tests build, one for each release of the sample. */
export const BUILT = ['migace-test-bookshop:first', 'migace-test-bookshop:second', 'migace-test-bookshop:third'];

/**
 * Kubernetes counts free disk in percent, and below 10 % it starts no pod. The disk of a developer is often fuller
 * than that with many gigabytes free: on a disk of 1.5 TB even one percent is 15 GB. The cluster of the tests shares
 * that disk, so its limit is a number of gigabytes: it stops only when the disk is nearly full.
 */
export const KUBELET = [
    '--kubelet-arg=eviction-hard=imagefs.available<2Gi,nodefs.available<2Gi',
    '--kubelet-arg=eviction-minimum-reclaim=imagefs.available=500Mi,nodefs.available=500Mi',
    '--kubelet-arg=image-gc-high-threshold=100',
];

/** The kubeconfig of k3s for this computer: the address of its API is the port that Docker published. */
export function kubeconfigFor(text, port) {
    return text.replace(/^(\s*server:\s*)https:\/\/[^\s]+$/m, `$1https://127.0.0.1:${port}`);
}

/** The command with which the tests bring an image into the cluster: from Docker into the containerd of k3s. */
export function loadCommand(container) {
    return `docker save {image} | docker exec -i ${container} ctr images import -`;
}

/** The images to remove at the end: those that the tests built, and those that were pulled and were not there before. */
export function imagesToRemove(thereBefore) {
    return [...BUILT, ...PULLED.filter(image => !thereBefore.includes(image))];
}

function docker(args, input) {
    const result = spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
    return { code: result.status, out: (result.stdout ?? '').trim(), err: (result.stderr ?? '').trim() };
}

function must(args) {
    const said = docker(args);
    if (said.code !== 0) {
        throw new Error(`docker ${args.join(' ')} failed:\n${said.out}\n${said.err}`);
    }
    return said.out;
}

/** The images of a list that Docker has. */
export function present(images) {
    return images.filter(image => docker(['image', 'inspect', image]).code === 0);
}

/**
 * Starts the cluster and returns what a run needs: the name of the container, the file of the kubeconfig, and the
 * function that removes everything. `say` gets one line per step.
 */
export async function startCluster(say) {
    const thereBefore = present(PULLED);
    const container = `migace-test-k3s-${process.pid}`;
    // Everything that the run writes to a temporary folder goes here: the kubeconfig, the copies of the sample, the folders of the images.
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'migace-cluster-'));
    let removed = false;
    const remove = () => {
        if (removed) {
            return;
        }
        removed = true;
        docker(['rm', '-f', '-v', container]);
        for (const image of imagesToRemove(thereBefore)) {
            docker(['image', 'rm', '-f', image]);
        }
        fs.rmSync(folder, { recursive: true, force: true });
        say(`Removed: the container ${container} with its volumes, the images ${imagesToRemove(thereBefore).join(', ')}, and the temporary folder with the kubeconfig and the builds.`);
    };
    try {
        say(`Starting Kubernetes in Docker: ${K3S_IMAGE} as the container ${container}.`);
        must(['run', '-d', '--name', container, '--privileged', '--tmpfs', '/run', '--tmpfs', '/var/run', '-p', '127.0.0.1::6443', K3S_IMAGE,
            'server', '--disable=traefik', '--disable=metrics-server', '--disable=servicelb', '--tls-san=127.0.0.1', ...KUBELET]);
        const until = Date.now() + 240_000;
        const ready = () => / Ready /.test(docker(['exec', container, 'kubectl', 'get', 'nodes']).out)
            && docker(['exec', container, 'kubectl', '-n', 'kube-system', 'rollout', 'status', 'deployment/coredns', '--timeout=5s']).code === 0
            && docker(['exec', container, 'kubectl', '-n', 'default', 'get', 'serviceaccount', 'default']).code === 0;
        while (!ready()) {
            if (Date.now() > until) {
                throw new Error(`Kubernetes in the container ${container} did not get ready in four minutes:\n${docker(['logs', '--tail', '30', container]).err}`);
            }
            await wait(3000);
        }
        const port = must(['port', container, '6443']).split('\n')[0].split(':').pop();
        const kubeconfig = path.join(folder, 'kubeconfig');
        fs.writeFileSync(kubeconfig, kubeconfigFor(must(['exec', container, 'cat', '/etc/rancher/k3s/k3s.yaml']), port), { mode: 0o600 });
        say(`Kubernetes is ready: ${must(['exec', container, 'k3s', '--version']).split('\n')[0]}.`);
        return { container, kubeconfig, folder, remove };
    } catch (error) {
        remove();
        throw error;
    }
}
