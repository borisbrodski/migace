import { describe, expect, test } from 'vitest';
import { BUILT, imagesToRemove, K3S_IMAGE, KUBELET, kubeconfigFor, loadCommand, PULLED } from '../cluster/docker-cluster.mjs';

// The owner's answer to question 116: the cluster of the tests is built in Docker, and everything goes again.
describe('The Kubernetes of the tests in Docker', () => {
    test('has a kubeconfig whose address is the port that Docker published on this computer; the rest of the file stays', () => {
        const ofK3s = 'apiVersion: v1\nclusters:\n- cluster:\n    certificate-authority-data: AAAA\n    server: https://127.0.0.1:6443\n  name: default\nusers:\n- name: default\n';

        expect(kubeconfigFor(ofK3s, '32768')).toBe(ofK3s.replace('https://127.0.0.1:6443', 'https://127.0.0.1:32768'));
    });

    test('gets an image of the tests from Docker into its own containerd', () => {
        expect(loadCommand('migace-test-k3s-1')).toBe('docker save {image} | docker exec -i migace-test-k3s-1 ctr images import -');
    });

    test('removes at its end the images that the tests built and those that it pulled, and leaves an image that was there before', () => {
        expect(imagesToRemove([])).toEqual([...BUILT, ...PULLED]);
        expect(imagesToRemove(['eclipse-temurin:21-jre'])).toEqual([...BUILT, K3S_IMAGE]);
        expect(imagesToRemove(PULLED)).toEqual(BUILT);
    });

    test('is one pinned version of k3s', () => {
        expect(K3S_IMAGE).toMatch(/^rancher\/k3s:v\d+\.\d+\.\d+-k3s\d+$/);
    });
});

// Found on 25 December 2026: with 15 GB free on a disk of 1.5 TB, less than one percent, no pod of the tests was started.
describe('The limit at which the cluster of the tests stops for a full disk', () => {
    test('is a number of gigabytes, not a share of the disk: one percent of a large disk is many gigabytes', () => {
        expect(KUBELET).toContain('--kubelet-arg=eviction-hard=imagefs.available<2Gi,nodefs.available<2Gi');
        expect(KUBELET).toContain('--kubelet-arg=eviction-minimum-reclaim=imagefs.available=500Mi,nodefs.available=500Mi');
        expect(KUBELET.join(' ')).not.toContain('%');
        // No image is taken away to make room while the tests run: the disk is not the cluster's alone.
        expect(KUBELET).toContain('--kubelet-arg=image-gc-high-threshold=100');
    });
});
