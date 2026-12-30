import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { first, FIRST_RELEASE, packed, second } from '../samples/rolling.js';
import { applicationJar, gradle } from '../samples/support.js';
import { chart, CLIENT, eventually, image, MARKS_ENV, Namespace, workload } from './cluster.js';

/*
 * These tests were written on 22 December 2026 without a cluster at hand, and were not run on one then. What they
 * build on was proven without a cluster: the two releases of the sample and their rolling upgrade on a real
 * PostgreSQL (tests/samples/rolling.test.ts), the reading of the cluster with recorded answers (clients/java), and
 * the chart as Helm renders it (tools/kubernetes). The first run on a cluster will find what this file gets wrong.
 */

const namespace = new Namespace();
const RELEASE = 'bookshop';
const APPLICATION = 'app.kubernetes.io/name=bookshop';
let folder: string;
let old: { image: string, fingerprint: string };
let next: { image: string, fingerprint: string };

/** The values of the chart for a release of the sample: its image and the fingerprint of its script. */
function values(release: { image: string, fingerprint: string }): string[] {
    return [
        // M7.14-AC-04: the way of M7.10, a Job that Helm runs before the release.
        '--set', 'migace.start=job',
        '--set', `image=${release.image}`, '--set', `migace.image=${release.image}`, '--set-string', `migace.fingerprint=${release.fingerprint}`,
        '--set-json', 'migace.command=["java","-cp","/app/bookshop.jar","-Dloader.main=org.openbrod.migace.Main","org.springframework.boot.loader.launch.PropertiesLauncher"]',
    ];
}

/** What the namespace shows when a step fails: the pods, and the logs of the Jobs of the chart. The namespace is gone after the run. */
const seen = () => [
    namespace.tried('get', 'pods', '-o', 'wide').out,
    namespace.logs('app.kubernetes.io/name=migace'),
    namespace.tried('get', 'events', '--sort-by=.lastTimestamp').out.split('\n').slice(-15).join('\n'),
].join('\n');

const rolledOut = (deployment: string) => namespace.tried('rollout', 'status', `deployment/${deployment}`, '--timeout=600s');

/** Starts the phase finish as an operator does, and waits for the end of its Job. Returns whether it completed, and its log. */
async function finish(name: string): Promise<{ completed: boolean, log: string }> {
    namespace.kubectl('create', 'job', name, `--from=cronjob/${RELEASE}-migace-finish`);
    let completed = false;
    await eventually(`the Job ${name} has ended`, 600, () => {
        const status = namespace.kubectl('get', 'job', name, '-o', 'jsonpath={.status.succeeded}/{.status.failed}');
        completed = status.startsWith('1');
        return completed || status.endsWith('/1') || status;
    });
    return { completed, log: namespace.logs(`job-name=${name}`) };
}

beforeAll(async () => {
    old = { image: image(applicationJar(first()), 'first'), fingerprint: packed(first()).fingerprint };
    next = { image: image(applicationJar(second()), 'second'), fingerprint: packed(second()).fingerprint };
    // The builds are done. Their Gradle daemons would keep memory that the pods of the cluster need.
    gradle(second(), '--stop');
    folder = chart();
    namespace.create();
    namespace.apply(fs.readFileSync(fileURLToPath(new URL('./postgresql.yaml', import.meta.url)), 'utf8'));
    expect(rolledOut('postgresql').code).toBe(0);
    // The first release: its Job of start installs the empty database, then three pods start.
    const installed = namespace.helm('install', RELEASE, folder, ...values(old), '--wait', '--timeout', '15m');
    expect(installed.code, `${installed.err}\n${seen()}`).toBe(0);
});

afterAll(() => {
    namespace.remove();
});

describe('A rolling upgrade of the sample in a cluster', () => {
    // M7.10-AC-10, M7.10-AC-12
    test('runs in a namespace of its own that enforces the level restricted of pod security, with the official image of PostgreSQL', () => {
        expect(namespace.kubectl('get', 'namespace', namespace.name, '-o', 'jsonpath={.metadata.labels.pod-security\\.kubernetes\\.io/enforce}')).toBe('restricted');
        expect(namespace.kubectl('get', 'deployment', 'postgresql', '-o', 'jsonpath={.spec.template.spec.containers[0].image}')).toBe('postgres:18');
        expect(namespace.pods(APPLICATION)).toHaveLength(3);
    });

    // M7.10-AC-13
    test('from one release to the next with three replicas: start runs once, old and new pods serve at the same time, and a client that reads and writes all the time sees no error', async () => {
        namespace.apply(CLIENT);
        await eventually('the client runs', 180, () => namespace.kubectl('get', 'pod', 'client', '-o', 'jsonpath={.status.phase}') === 'Running');

        // The pods of the first release go during the rollout, and their logs with them: what they write is kept.
        const before = namespace.follow(APPLICATION);
        const upgraded = namespace.helm('upgrade', RELEASE, folder, ...values(next), '--wait', '--timeout', '15m');
        expect(upgraded.code, `${upgraded.err}\n${seen()}`).toBe(0);
        expect(rolledOut(RELEASE).code).toBe(0);
        // A few more requests to the new pods alone, then the client ends and counts.
        await new Promise(resolve => setTimeout(resolve, 10_000));
        namespace.kubectl('exec', 'client', '--', 'touch', '/tmp/stop');
        await eventually('the client has ended', 120, () => namespace.kubectl('get', 'pod', 'client', '-o', 'jsonpath={.status.phase}') === 'Succeeded');

        const counted = /answers: old=(\d+) new=(\d+) errors=(\d+)/.exec(namespace.kubectl('logs', 'client'));
        expect(counted, namespace.kubectl('logs', 'client')).not.toBeNull();
        before.stop();
        // With an error, the client says what it saw, and the pods of both releases say what went wrong in them.
        const failures = (log: string) => log.split('\n').filter(line => /ERROR|Exception|Caused by/.test(line)).slice(0, 12).map(line => line.slice(0, 400));
        expect(Number(counted![3]), [
            ...namespace.kubectl('logs', 'client').split('\n').filter(line => line.startsWith('no ')).slice(0, 5),
            'the pods of the first release:', ...failures(before.text()), 'the pods of the second release:', ...failures(namespace.logs(APPLICATION)),
        ].join('\n')).toBe(0);
        expect(Number(counted![1])).toBeGreaterThan(0);
        expect(Number(counted![2])).toBeGreaterThan(0);
        // The Job of start ran once, and its part ran once.
        const start = namespace.logs(`job-name=${RELEASE}-migace-start`);
        expect(start.match(/part book-add-column-language: done/g) ?? []).toHaveLength(1);
        expect(namespace.pods(APPLICATION)).toHaveLength(3);
    });

    // M7.10-AC-14, M7.10-AC-16
    test('finish is refused while a pod of the first release is left, and while a pod of the setup has no fingerprint; a pod of another setup does not count', async () => {
        namespace.apply(workload('straggler', { setup: 'bookshop', fingerprint: old.fingerprint }, { image: old.image, env: MARKS_ENV }));
        namespace.apply(workload('unmarked', { setup: 'bookshop' }));
        namespace.apply(workload('reports', { setup: 'reports', fingerprint: old.fingerprint }));
        for (const each of ['straggler', 'unmarked', 'reports']) {
            expect(rolledOut(each).code, each).toBe(0);
        }
        const [straggler] = namespace.pods('app=straggler');

        const refused = await finish('finish-with-old-pods');

        expect(refused.completed).toBe(false);
        expect(refused.log).toContain('The phase finish does not go on, and its mark is taken back');
        // M7.17-AC-01: the release with its fingerprint, where the fingerprint file of the run names the release.
        expect(refused.log).toContain(`${namespace.name}/${straggler}  ${FIRST_RELEASE} (${old.fingerprint})  running`);
        expect(refused.log).toContain(`${namespace.name}/${namespace.pods('app=unmarked')[0]}  no annotation migace.openbrod.org/fingerprint`);
        expect(refused.log).toContain('The pod template of the deployment');
        expect(refused.log).not.toContain(namespace.pods('app=reports')[0]);
        // The mark was taken back: a pod of the first release that starts now still passes its check.
        namespace.kubectl('delete', 'pod', straggler);
        expect(rolledOut('straggler').code).toBe(0);

        namespace.kubectl('delete', 'deployment', 'unmarked');
        await eventually('the pod without a mark is gone', 120, () => namespace.pods('app=unmarked').length === 0);
        const again = await finish('finish-with-one-old-pod');
        expect(again.completed).toBe(false);
        expect(again.log).toContain(`${namespace.name}/${namespace.pods('app=straggler')[0]}  ${FIRST_RELEASE} (${old.fingerprint})`);
        expect(again.log).not.toContain('no annotation');
    });

    // M7.10-AC-17
    test('the Job of finish without its Role fails with the message that shows the Role', async () => {
        namespace.kubectl('delete', 'deployment', 'straggler');
        await eventually('the pod of the first release is gone', 120, () => namespace.pods('app=straggler').length === 0);
        const binding = namespace.kubectl('get', 'rolebinding', `${RELEASE}-migace-hook`, '-o', 'yaml');
        namespace.kubectl('delete', 'rolebinding', `${RELEASE}-migace-hook`);

        const refused = await finish('finish-without-its-role');

        expect(refused.completed).toBe(false);
        expect(refused.log).toContain(`may not read the deployments of the namespace ${namespace.name} (HTTP 403). A Role with these rules grants what the run reads:`);
        expect(refused.log).toContain('resources: ["deployments", "statefulsets"]');
        namespace.apply(binding.replace(/^ {2}(resourceVersion|uid|creationTimestamp):.*\n/gm, ''));
    });

    // M7.10-AC-14, M7.10-AC-16
    test('finish runs after the rollout, with the pod of another setup still there', async () => {
        const finished = await finish('finish-after-the-rollout');

        expect(finished.completed, finished.log).toBe(true);
        expect(namespace.pods('app=reports')).toHaveLength(1);
    });

    // M7.16-AC-05: a pod of the release before was listed as "Error" just after a rollout. Looked into: a cluster stops a
    // container with the signal TERM to its first process, and lists it by the code with which that process ends.
    test('a container of the application that gets the signal of the cluster ends with the code 0, and is listed as completed, not as an error', async () => {
        const [pod] = namespace.pods(APPLICATION);
        const state = () => namespace.tried('get', 'pod', pod, '-o', 'jsonpath={.status.containerStatuses[0].lastState.terminated}').out;
        expect(state()).toBe('');

        // The signal as the cluster sends it when a rollout takes the pod away. Here the pod stays, so its list keeps how the container ended.
        namespace.kubectl('exec', pod, '--', 'sh', '-c', 'kill -TERM 1');
        await eventually('the container has ended, and the pod lists how', 180, () => state() !== '' || namespace.tried('get', 'pod', pod).out);

        const ended = JSON.parse(state()) as { exitCode: number, reason: string, signal?: number };
        process.stdout.write(`MEASURED a container of the sample on the signal TERM in the cluster: exit code ${ended.exitCode}, reason ${ended.reason}${ended.signal === undefined ? '' : `, signal ${ended.signal}`}\n`);
        expect(ended).toMatchObject({ exitCode: 0, reason: 'Completed' });
        // The cluster starts the container again, and the three pods serve as before.
        await eventually('the pod is ready again', 300, () => namespace.kubectl('get', 'pod', pod, '-o', 'jsonpath={.status.containerStatuses[0].ready}') === 'true' || namespace.tried('get', 'pod', pod).out);
    });

    // M7.10-AC-15
    test('after finish, a pod of the first release that is started does not become ready, and its log names the two fingerprints', async () => {
        namespace.apply(workload('late', { setup: 'bookshop', fingerprint: old.fingerprint }, { image: old.image, env: MARKS_ENV }));
        let log = '';

        await eventually('the pod of the first release has said why it does not start', 300, () => {
            log = namespace.logs('app=late');
            return log.includes(next.fingerprint) && log.includes(old.fingerprint) || log.slice(-2000);
        });

        expect(log).toContain(`This database is at a build after release ${FIRST_RELEASE} (${next.fingerprint})`);
        expect(log).toContain(`This build is release ${FIRST_RELEASE} (${old.fingerprint}), which is older.`);
        expect(namespace.kubectl('get', 'deployment', 'late', '-o', 'jsonpath={.status.readyReplicas}')).toBe('');
        namespace.kubectl('delete', 'deployment', 'late');
    });

    // M7.10-AC-18
    test('a pod of the application without the two variables does not start', async () => {
        namespace.apply(workload('unproven', { setup: 'bookshop', fingerprint: next.fingerprint }, { image: next.image }));
        let log = '';

        await eventually('the pod without the variables has said why it does not start', 300, () => {
            log = namespace.logs('app=unproven');
            return log.includes('MIGACE_SETUP') || log.slice(-2000);
        });

        expect(log).toContain('The variable MIGACE_SETUP is not set: the pod does not say which setup it belongs to.');
        expect(namespace.kubectl('get', 'deployment', 'unproven', '-o', 'jsonpath={.status.readyReplicas}')).toBe('');
    });
});
