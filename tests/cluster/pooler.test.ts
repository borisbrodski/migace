import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { first, packed, second } from '../samples/rolling.js';
import { applicationJar, gradle } from '../samples/support.js';
import { chart, CLIENT, eventually, image, Namespace } from './cluster.js';

/*
 * M7.30-AC-07: an application behind PgBouncer in transaction mode. The pods of the application connect through the
 * pooler; their init container, which migrates, connects to PostgreSQL itself. The values are those of the example,
 * values-pooler.yaml, with the name that the service of PostgreSQL has in these tests.
 */

const namespace = new Namespace('-pooler');
const RELEASE = 'bookshop';
const APPLICATION = 'app.kubernetes.io/name=bookshop';
const DIRECT = 'jdbc:postgresql://postgresql:5432/bookshop';
const THROUGH_THE_POOLER = 'jdbc:postgresql://pgbouncer:6432/bookshop?autosave=conservative';
const PASSWORD = 'a-password-of-the-tests';
let folder: string;
let old: { image: string, fingerprint: string };
let next: { image: string, fingerprint: string };

/** The values of the chart for a release of the sample behind the pooler, with the address that its migration takes. */
function values(release: { image: string, fingerprint: string }, migration: string): string[] {
    return [
        '--values', path.join(folder, 'values-pooler.yaml'), '--set', `migace.database.url=${migration}`,
        '--set', `image=${release.image}`, '--set', `migace.image=${release.image}`, '--set-string', `migace.fingerprint=${release.fingerprint}`,
        '--set-json', 'migace.command=["java","-cp","/app/bookshop.jar","-Dloader.main=org.openbrod.migace.Main","org.springframework.boot.loader.launch.PropertiesLauncher"]',
    ];
}

const seen = () => [
    namespace.tried('get', 'pods', '-o', 'wide').out,
    namespace.logs(APPLICATION).split('\n').slice(-60).join('\n'),
    namespace.logs('app=pgbouncer').split('\n').slice(-20).join('\n'),
    namespace.tried('get', 'events', '--sort-by=.lastTimestamp').out.split('\n').slice(-15).join('\n'),
].join('\n');

const rolledOut = (deployment: string) => namespace.tried('rollout', 'status', `deployment/${deployment}`, '--timeout=600s');
/** A question to a server, asked with the psql of the pod of PostgreSQL. */
const asked = (...args: string[]) => namespace.kubectl('exec', 'deploy/postgresql', '--', 'env', `PGPASSWORD=${PASSWORD}`, 'psql', '-X', '-U', 'bookshop', '-At', ...args).trim();
const addressesOf = (selector: string) => namespace.kubectl('get', 'pods', '-l', selector, '-o', 'jsonpath={range .items[*]}{.status.podIP}{"\\n"}{end}').split('\n').filter(address => address !== '');
const imageOfThePods = () => namespace.kubectl('get', 'deployment', RELEASE, '-o', 'jsonpath={.spec.template.spec.containers[0].image}');
/** What the init containers that migrate wrote, of the pods that exist now. */
const saidByStart = () => namespace.logs(APPLICATION).split('\n').filter(line => line.includes('/migace-start]'));

beforeAll(() => {
    old = { image: image(applicationJar(first()), 'first'), fingerprint: packed(first()).fingerprint };
    next = { image: image(applicationJar(second()), 'second'), fingerprint: packed(second()).fingerprint };
    // The builds are done. Their Gradle daemons would keep memory that the pods of the cluster need.
    gradle(second(), '--stop');
    folder = chart();
    namespace.create();
    for (const file of ['./postgresql.yaml', './pgbouncer.yaml']) {
        namespace.apply(fs.readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8'));
    }
    expect(rolledOut('postgresql').code).toBe(0);
    expect(rolledOut('pgbouncer').code, seen()).toBe(0);
    const installed = namespace.helm('install', RELEASE, folder, ...values(old, DIRECT), '--wait', '--timeout', '15m');
    expect(installed.code, `${installed.err}\n${seen()}`).toBe(0);
});

afterAll(() => {
    namespace.remove();
});

describe('The sample behind PgBouncer in transaction mode, in a cluster', () => {
    test('the pooler is in transaction mode, every pod of the application is a client of it, and no pod of the application has a session on PostgreSQL itself', () => {
        const pods = addressesOf(APPLICATION);
        expect(pods).toHaveLength(3);

        expect(asked('-h', 'pgbouncer', '-p', '6432', '-d', 'pgbouncer', '-c', 'show config').split('\n').find(line => line.startsWith('pool_mode|'))).toMatch(/^pool_mode\|transaction\|/);
        const clients = asked('-h', 'pgbouncer', '-p', '6432', '-d', 'pgbouncer', '-c', 'show clients');
        for (const pod of pods) {
            expect(clients, `the pod at ${pod}`).toContain(`|${pod}|`);
        }
        const sessions = asked('-d', 'bookshop', '-c', "select distinct host(client_addr) from pg_stat_activity where datname = 'bookshop' and client_addr is not null").split('\n').filter(address => address !== '');
        expect(sessions).toEqual(addressesOf('app=pgbouncer'));
    });

    test('the first install went past the pooler: the init container of a pod installed the schema on the address of PostgreSQL itself', () => {
        const started = namespace.kubectl('get', 'deployment', RELEASE, '-o', 'jsonpath={.spec.template.spec.initContainers[0].args}');

        expect(started).toContain(DIRECT);
        expect(started).not.toContain('pgbouncer');
        expect(namespace.kubectl('get', 'deployment', RELEASE, '-o', 'jsonpath={.spec.template.spec.containers[0].env[?(@.name=="BOOKSHOP_DB_URL")].value}')).toBe(THROUGH_THE_POOLER);
        expect(asked('-d', 'bookshop', '-c', "select value from mig_meta where key = 'fingerprint'")).toBe(old.fingerprint);
    });

    // M7.30-AC-05, on a cluster: the chart knows of the pooler, and Helm refuses before anything of the release changes.
    test('an upgrade whose migration would take the address of the pooler is refused by the chart, and the pods of the old release keep serving', () => {
        const before = namespace.pods(APPLICATION);

        const refused = namespace.helm('upgrade', RELEASE, folder, ...values(next, THROUGH_THE_POOLER), '--wait', '--timeout', '5m');

        expect(refused.code).not.toBe(0);
        expect(refused.err).toContain('database.pooler says that the application connects through a pooler, and migace.database.url leads to the same address (pgbouncer:6432). '
            + 'A migration does not go through a pooler: it needs one session of its own on the server. Set migace.database.url to the address of PostgreSQL itself.');
        expect(imageOfThePods()).toBe(old.image);
        expect(namespace.pods(APPLICATION)).toEqual(before);
        expect(namespace.kubectl('get', 'deployment', RELEASE, '-o', 'jsonpath={.status.readyReplicas}')).toBe('3');
        expect(asked('-d', 'bookshop', '-c', "select value from mig_meta where key = 'fingerprint'")).toBe(old.fingerprint);
    });

    // The runner does not find a pooler by itself: M7.30-AC-03 is not built (question 173).
    test.todo('an upgrade whose init container takes the address of the pooler, in a chart that does not know of the pooler, is refused by the runner');

    test('with the init container on the address of PostgreSQL itself the upgrade goes through without a word, while a client reads and writes through the pooler', async () => {
        namespace.apply(CLIENT);
        await eventually('the client runs', 180, () => namespace.kubectl('get', 'pod', 'client', '-o', 'jsonpath={.status.phase}') === 'Running');

        const upgraded = namespace.helm('upgrade', RELEASE, folder, ...values(next, DIRECT), '--wait', '--timeout', '15m');
        expect(upgraded.code, `${upgraded.err}\n${seen()}`).toBe(0);
        expect(rolledOut(RELEASE).code).toBe(0);
        await new Promise(resolve => setTimeout(resolve, 10_000));
        namespace.kubectl('exec', 'client', '--', 'touch', '/tmp/stop');
        await eventually('the client has ended', 120, () => namespace.kubectl('get', 'pod', 'client', '-o', 'jsonpath={.status.phase}') === 'Succeeded');

        const said = saidByStart();
        expect(said.filter(line => line.includes('part book-add-column-language: done')), said.join('\n')).toHaveLength(1);
        expect(said.filter(line => /another session|pooler|proxy|ERROR|Stopped/.test(line))).toEqual([]);
        expect(imageOfThePods()).toBe(next.image);
        expect(namespace.pods(APPLICATION)).toHaveLength(3);
        // The phase start of a rolling upgrade: the database is started at the new release, and finish is a call of its own.
        expect(asked('-d', 'bookshop', '-c', "select value from mig_meta where key = 'phase'")).toBe(`started ${next.fingerprint}`);
        const counted = /answers: old=(\d+) new=(\d+) errors=(\d+)/.exec(namespace.kubectl('logs', 'client'));
        expect(counted, namespace.kubectl('logs', 'client')).not.toBeNull();
        process.stdout.write(`MEASURED a client through PgBouncer in transaction mode during the upgrade: ${counted![0]}\n`);
        expect(Number(counted![3]), namespace.kubectl('logs', 'client').split('\n').filter(line => line.startsWith('no ')).slice(0, 5).join('\n')).toBe(0);
        expect(Number(counted![2])).toBeGreaterThan(0);
    });
});
