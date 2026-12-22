import { describe, expect, test } from 'vitest';
import { BUILT, imagesToRemove, K3S_IMAGE, kubeconfigFor, loadCommand, PULLED } from '../cluster/docker-cluster.mjs';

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
