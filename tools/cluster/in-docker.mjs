#!/usr/bin/env node
// "npm run test:cluster:docker": builds a Kubernetes for the tests in Docker, runs the tests on a cluster there,
// and removes everything again, also after a failure and after Ctrl+C. It needs Docker, kubectl and helm, and
// about 3 GB of memory. Arguments go to vitest: node tools/cluster/in-docker.mjs -t "finish"
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadCommand, startCluster } from './docker-cluster.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const say = line => console.log(line);

const cluster = await startCluster(say);
let tests;
const stop = signal => {
    tests?.kill(signal);
    cluster.remove();
    process.exit(130);
};
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));

let code = 1;
try {
    code = await new Promise((resolve, reject) => {
        tests = spawn(process.execPath, [fileURLToPath(new URL('../../node_modules/vitest/vitest.mjs', import.meta.url)), 'run', '--config', 'tests/cluster/vitest.config.ts', ...process.argv.slice(2)], {
            cwd: root, stdio: 'inherit',
            // The temporary files of the run, such as the builds of the sample, go into the folder that is removed at the end.
            env: {
                ...process.env, KUBECONFIG: cluster.kubeconfig, MIGACE_CLUSTER_LOAD: loadCommand(cluster.container), MIGACE_CLUSTER_REGISTRY: '',
                TMPDIR: cluster.folder, TEMP: cluster.folder, TMP: cluster.folder,
            },
        });
        tests.on('error', reject);
        tests.on('close', resolve);
    });
} finally {
    cluster.remove();
}
process.exit(code ?? 1);
