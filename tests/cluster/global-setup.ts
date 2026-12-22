import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';

/** What the tests on a cluster need on this computer, each with the reason. */
const PROGRAMS: Array<[program: string, args: string[], why: string]> = [
    ['kubectl', ['version', '--client'], 'the tests create and read the objects of the cluster with it'],
    ['helm', ['version', '--short'], 'the tests install the chart of MIG-Ace with it'],
    ['docker', ['version', '--format', '{{.Client.Version}}'], 'the tests build the images of the two releases of the sample with it'],
];

/**
 * Stops the stage before any test when there is no cluster to test on. The cluster is the one of the file that the
 * variable KUBECONFIG names: a developer places it. Nothing of the file is printed.
 */
export default function setup(): void {
    const file = process.env.KUBECONFIG;
    if (file === undefined || file === '') {
        throw new Error('npm run test:cluster needs a cluster. Set KUBECONFIG to the kubeconfig of a cluster for tests, such as one of kind or k3s; '
            + 'the tests work in a namespace of their own, which they create and remove. clients/kubernetes/README.md says how.');
    }
    const missing = file.split(process.platform === 'win32' ? ';' : ':').find(each => !fs.existsSync(each));
    if (missing !== undefined) {
        throw new Error(`KUBECONFIG names ${missing}, and there is no such file.`);
    }
    for (const [program, args, why] of PROGRAMS) {
        if (spawnSync(program, args).status !== 0) {
            throw new Error(`npm run test:cluster needs ${program}: ${why}.`);
        }
    }
    const reached = spawnSync('kubectl', ['version', '--request-timeout=20s'], { encoding: 'utf8' });
    if (reached.status !== 0) {
        throw new Error(`The cluster of KUBECONFIG does not answer: ${reached.stderr.trim().split('\n').pop() ?? ''}`);
    }
    process.stdout.write(`\nThe cluster of the tests: ${/Server Version: (\S+)/.exec(reached.stdout)?.[1] ?? 'a version that kubectl does not name'}\n\n`);
}
