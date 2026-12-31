import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { first, FIRST_RELEASE, packed, second, third, THIRD } from '../samples/rolling.js';
import { applicationJar, gradle } from '../samples/support.js';
import { chart, CLIENT, eventually, image, MARKS_ENV, Namespace, type Said, workload } from './cluster.js';

/*
 * M7.14: the three ways to run the phase start, each through the same story: a first install, an upgrade that goes
 * well, a finish that is called too early, an old pod after finish, a start that fails in the middle, a finish that
 * fails in the middle, and the removal. Every command that a host would type is written into a transcript, with
 * what it printed: build/cluster-report/<way>.txt. The report for the owner in the journal is made from these files.
 */

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const REPORT = path.join(ROOT, 'build/cluster-report');
const RELEASE = 'bookshop';
const APPLICATION = 'app.kubernetes.io/name=bookshop';
const LAUNCHER = ['java', '-cp', '/app/bookshop.jar', '-Dloader.main=org.openbrod.migace.Main', 'org.springframework.boot.loader.launch.PropertiesLauncher'];
const URL_OF_THE_DATABASE = 'jdbc:postgresql://postgresql:5432/bookshop?autosave=conservative';

interface Built { image: string, fingerprint: string }
let releases: { first: Built, second: Built, third: Built };
let folder: string;

beforeAll(() => {
    const of = (state: string, tag: string): Built => ({ image: image(applicationJar(state), tag), fingerprint: packed(state).fingerprint });
    releases = { first: of(first(), 'first'), second: of(second(), 'second'), third: of(third(), 'third') };
    // The builds are done. Their Gradle daemons would keep memory that the pods of the cluster need.
    gradle(third(), '--stop');
    folder = chart();
    fs.mkdirSync(REPORT, { recursive: true });
});

/** What a host typed and what it printed, for the report. A fingerprint is long: it is written with its first digits. */
class Transcript {
    private readonly file: string;

    constructor(way: string, private readonly namespace: string) {
        this.file = path.join(REPORT, `${way}.txt`);
        fs.writeFileSync(this.file, `The way ${way}, on ${new Date().toISOString().slice(0, 10)}\n`);
    }

    scenario(title: string): void {
        fs.appendFileSync(this.file, `\n\n== ${title}\n`);
    }

    note(text: string): void {
        fs.appendFileSync(this.file, `\n# ${text}\n`);
    }

    typed(command: string, printed: string): void {
        const short = (text: string) => text.split(this.namespace).join('shop').replace(/s1:([0-9a-f]{8})[0-9a-f]{56}/g, 's1:$1…').replace(new RegExp(folder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), './bookshop');
        fs.appendFileSync(this.file, `\n$ ${short(command)}\n${short(printed).trimEnd()}\n`);
    }
}

const WAYS = [
    { way: 'init-container', set: 'values-automated.yaml' },
    { way: 'manual', set: 'values-manual.yaml' },
    { way: 'job', set: undefined },
] as const;

/**
 * The line of a log that says `words` with the least around it. A Spring application repeats the message of the start
 * check in every exception that wraps it: the innermost is the shortest.
 */
function cause(log: string, words: string): string {
    const lines = log.split('\n').filter(line => line.includes(words));
    return lines.sort((one, other) => one.length - other.length)[0] ?? '';
}

/** The runner as a pod that a host starts by hand: the manifest of the guide. It may change the schema; nothing of the chart may, in the way manual. */
const runnerPod = (name: string, release: Built, args: string[]): string => `apiVersion: v1
kind: Pod
metadata:
  name: ${name}
  labels: { app: by-hand }
spec:
  restartPolicy: Never
  serviceAccountName: ${RELEASE}-migace
  securityContext:
    runAsNonRoot: true
    seccompProfile: { type: RuntimeDefault }
  containers:
    - name: migace
      image: ${release.image}
      imagePullPolicy: IfNotPresent
      command: ${JSON.stringify(LAUNCHER)}
      args: ${JSON.stringify(['--url', URL_OF_THE_DATABASE, '--user', 'bookshop', '--schema', 'public', ...args, '--packed'])}
      env:
        - name: MIGACE_PASSWORD
          valueFrom: { secretKeyRef: { name: bookshop-database, key: password } }
      securityContext:
        allowPrivilegeEscalation: false
        readOnlyRootFilesystem: true
        capabilities: { drop: ["ALL"] }
      volumeMounts:
        - { name: tmp, mountPath: /tmp }
  volumes:
    - { name: tmp, emptyDir: {} }
`;

/** Starts the runner by hand, waits for its end, and returns whether it completed, with its log. */
async function startedByHand(namespace: Namespace, transcript: Transcript, name: string, release: Built, args: string[]): Promise<{ completed: boolean, log: string }> {
    namespace.apply(runnerPod(name, release, args));
    let phase = '';
    await eventually(`the pod ${name} has ended`, 900, () => {
        phase = namespace.kubectl('get', 'pod', name, '-o', 'jsonpath={.status.phase}');
        return phase === 'Succeeded' || phase === 'Failed' || phase;
    });
    const log = namespace.tried('logs', name).out;
    transcript.typed(`kubectl apply -f runner-pod.yaml   # ${name}: java … org.openbrod.migace.Main --url … --user bookshop --schema public ${args.join(' ')} --packed\n$ kubectl logs -f ${name}`, `${log}\n(the pod ended: ${phase})`);
    return { completed: phase === 'Succeeded', log };
}

const sqlIn = (namespace: Namespace, statement: string): string =>
    namespace.kubectl('exec', 'deploy/postgresql', '--', 'psql', '-U', 'bookshop', '-d', 'bookshop', '-v', 'ON_ERROR_STOP=1', '-At', '-c', statement);

/** The two users of the way by hand: one for the application, one that may only read the meta table. The owner of the database migrates. */
function usersOfTheWayByHand(namespace: Namespace): void {
    namespace.apply(['bookshop-app', 'bookshop-reader'].map(name => `apiVersion: v1\nkind: Secret\nmetadata:\n  name: ${name}\nstringData:\n  password: a-password-of-the-tests\n`).join('---\n'));
    sqlIn(namespace, "create role bookshop_app login password 'a-password-of-the-tests'; create role bookshop_reader login password 'a-password-of-the-tests'; "
        + 'alter default privileges for role bookshop in schema public grant select, insert, update, delete on tables to bookshop_app; '
        + 'alter default privileges for role bookshop in schema public grant usage, select on sequences to bookshop_app');
}

describe.each(WAYS)('The phase start run by: $way', ({ way, set }) => {
    const namespace = new Namespace(`-${way}`);
    let transcript: Transcript;
    const manual = way === 'manual';

    /** A command of kubectl that a host types: it goes into the transcript. */
    const kubectl = (...args: string[]): Said => {
        const said = namespace.tried(...args);
        transcript.typed(`kubectl ${args.join(' ')}`, `${said.out}${said.err}`);
        return said;
    };
    const sql = (statement: string): string => sqlIn(namespace, statement);
    const typedSql = (statement: string): void => transcript.typed(`psql -c "${statement}"`, sql(statement));

    /** The values of the chart for a release of the sample. */
    const values = (release: Built): string[] => [
        ...(set ? ['--values', path.join(folder, set)] : ['--set', `migace.start=${way}`]),
        '--set', `image=${release.image}`, '--set', `migace.image=${release.image}`, '--set-string', `migace.fingerprint=${release.fingerprint}`,
        '--set-json', `migace.command=${JSON.stringify(LAUNCHER)}`,
    ];
    /** helm upgrade --install, as a host types it. */
    const deploy = (release: Built, ...more: string[]): Said => {
        const said = namespace.helm('upgrade', '--install', RELEASE, folder, ...values(release), ...more);
        transcript.typed(`helm upgrade --install ${RELEASE} ./bookshop ${set ? `--values ${set}` : `--set migace.start=${way}`} --set image=${release.image} --set migace.image=${release.image} `
            + `--set-string migace.fingerprint=${release.fingerprint} ${more.join(' ')}`.trimEnd(), `${said.out}${said.err}`);
        return said;
    };

    /** The pods of the application that carry the fingerprint of a release, with whether each is ready. */
    const podsOf = (release: Built): Array<{ name: string, ready: boolean }> => namespace
        .kubectl('get', 'pods', '-l', APPLICATION, '-o', 'jsonpath={range .items[*]}{.metadata.name} {.metadata.annotations.migace\\.openbrod\\.org/fingerprint} {.status.containerStatuses[0].ready} {.metadata.deletionTimestamp}{"\\n"}{end}')
        .split('\n').filter(line => line.length > 0).map(line => line.split(' '))
        .filter(([, fingerprint, , deleted]) => fingerprint === release.fingerprint && !deleted).map(([name, , ready]) => ({ name, ready: ready === 'true' }));
    const ready = (release: Built) => podsOf(release).filter(pod => pod.ready).length;
    /** How long each pod of a release took from its creation to the end of its init container and to ready, as the cluster recorded it. */
    const waits = (release: Built): string => {
        type Pod = { metadata: { name: string, creationTimestamp: string, annotations?: Record<string, string> },
            status: { initContainerStatuses?: Array<{ state: { terminated?: { finishedAt: string } } }>, conditions?: Array<{ type: string, status: string, lastTransitionTime: string }> } };
        const pods = (JSON.parse(namespace.kubectl('get', 'pods', '-l', APPLICATION, '-o', 'json')) as { items: Pod[] }).items
            .filter(pod => pod.metadata.annotations?.['migace.openbrod.org/fingerprint'] === release.fingerprint);
        const seconds = (pod: Pod, until: string | undefined) => until === undefined ? 'not yet' : `${Math.round((Date.parse(until) - Date.parse(pod.metadata.creationTimestamp)) / 1000)} s`;
        return pods.sort((one, other) => one.metadata.creationTimestamp.localeCompare(other.metadata.creationTimestamp)).map(pod => {
            const init = pod.status.initContainerStatuses?.[0];
            const becameReady = pod.status.conditions?.find(condition => condition.type === 'Ready' && condition.status === 'True')?.lastTransitionTime;
            return `${pod.metadata.name}: ${init ? `init container ended after ${seconds(pod, init.state.terminated?.finishedAt)}, ` : ''}ready after ${seconds(pod, becameReady)}`;
        }).join('\n# ');
    };
    const rolledOut = (): Said => namespace.tried('rollout', 'status', `deployment/${RELEASE}`, '--timeout=900s');

    const byHand = (name: string, release: Built, ...args: string[]) => startedByHand(namespace, transcript, name, release, args);
    /** The phase finish, as a host starts it in this way. */
    async function finish(name: string, release: Built): Promise<{ completed: boolean, log: string }> {
        if (manual) {
            return byHand(name, release, '--phase', 'finish');
        }
        kubectl('create', 'job', name, `--from=cronjob/${RELEASE}-migace-finish`);
        let completed = false;
        await eventually(`the Job ${name} has ended`, 900, () => {
            const status = namespace.kubectl('get', 'job', name, '-o', 'jsonpath={.status.succeeded}/{.status.failed}');
            completed = status.startsWith('1');
            return completed || status.endsWith('/1') || status;
        });
        const log = namespace.logs(`job-name=${name}`);
        transcript.typed(`kubectl logs job/${name}`, log);
        return { completed, log };
    }
    /** The log of the init containers and the Jobs that migrate or wait, of every pod that is there. */
    const migrationLogs = (): string => [namespace.tried('logs', '-l', APPLICATION, '-c', manual ? 'migace-wait' : 'migace-start', '--tail=-1', '--prefix').out,
        namespace.logs('app.kubernetes.io/name=migace'), namespace.logs('app=by-hand')].join('\n');
    /** What the init container that waits has said, in one pod of a release. */
    const waitingLog = (release: Built): string => namespace.tried('logs', podsOf(release)[0].name, '-c', 'migace-wait', '--tail=-1').out;
    const seen = () => [namespace.tried('get', 'pods', '-o', 'wide').out, migrationLogs().slice(-6000), namespace.tried('get', 'events', '--sort-by=.lastTimestamp').out.split('\n').slice(-15).join('\n')].join('\n');
    /** A client that reads and writes all the time, and what it counted when it was stopped. */
    async function withClient<T>(work: () => Promise<T>): Promise<{ result: T, old: number, new: number, errors: number, complaints: string[] }> {
        namespace.tried('delete', 'pod', 'client', '--ignore-not-found', '--wait=true');
        namespace.apply(CLIENT);
        await eventually('the client runs', 180, () => namespace.kubectl('get', 'pod', 'client', '-o', 'jsonpath={.status.phase}') === 'Running');
        const result = await work();
        await new Promise(resolve => setTimeout(resolve, 8000));
        namespace.kubectl('exec', 'client', '--', 'touch', '/tmp/stop');
        await eventually('the client has ended', 120, () => namespace.kubectl('get', 'pod', 'client', '-o', 'jsonpath={.status.phase}') === 'Succeeded');
        const log = namespace.kubectl('logs', 'client');
        const counted = /answers: old=(\d+) new=(\d+) errors=(\d+)/.exec(log);
        expect(counted, log).not.toBeNull();
        transcript.note(`A client read and wrote all the time: ${counted![0]}`);
        return { result, old: Number(counted![1]), new: Number(counted![2]), errors: Number(counted![3]), complaints: log.split('\n').filter(line => line.startsWith('no ')).slice(0, 5) };
    }

    beforeAll(async () => {
        transcript = new Transcript(way, namespace.name);
        namespace.create();
        namespace.apply(fs.readFileSync(fileURLToPath(new URL('./postgresql.yaml', import.meta.url)), 'utf8'));
        expect(namespace.tried('rollout', 'status', 'deployment/postgresql', '--timeout=600s').code).toBe(0);
        if (manual) {
            usersOfTheWayByHand(namespace);
        }
    });

    afterAll(() => {
        namespace.remove();
    });

    // M7.14-AC-05, M7.14-AC-12, M7.14-AC-14, and the scenario "a first install"
    test('a first install: the empty database is installed because the install says so, and three pods serve', async () => {
        transcript.scenario('A first install');
        if (manual) {
            expect(deploy(releases.first).code, seen()).toBe(0);
            // No object of the chart may change the schema: the pods wait, and say what they wait for.
            await eventually('a pod waits and says that the database is empty', 300, () => migrationLogs().includes('is empty: it has no ledger of MIG-Ace and no table') || migrationLogs().slice(-2000));
            const installed = await byHand('install', releases.first, '--install');
            expect(installed.completed, installed.log).toBe(true);
            await eventually('a pod says that it may not read the meta table yet', 120, () => migrationLogs().includes('no select on the table mig_meta') || migrationLogs().slice(-2000));
            typedSql('grant select on mig_meta to bookshop_reader');
        } else {
            const installed = deploy(releases.first, '--wait', '--timeout', '15m');
            expect(installed.code, `${installed.err}\n${seen()}`).toBe(0);
        }
        expect(rolledOut().code, seen()).toBe(0);
        transcript.typed('kubectl get pods', namespace.tried('get', 'pods').out);
        transcript.note(`From the creation of a pod, by the clock of the cluster:\n# ${waits(releases.first)}`);
        transcript.typed(manual ? 'kubectl logs <a pod of the application> -c migace-wait' : way === 'job' ? `kubectl logs job/${RELEASE}-migace-start` : 'kubectl logs <a pod of the application> -c migace-start',
            manual ? waitingLog(releases.first) : migrationLogs().trim());

        expect(ready(releases.first)).toBe(3);
        expect(migrationLogs()).toContain('Installed. Every snippet is recorded as included.');
        // M7.14-AC-08: in a pod of the application the check of the setup finds its own workload; the Job runs before there is one.
        if (way === 'init-container') {
            expect(migrationLogs()).not.toContain('the phase finish would stop for this');
        } else if (way === 'job') {
            expect(migrationLogs()).toContain('On a first install there is none yet.');
        }
    });

    // M7.14-AC-05, M7.14-AC-14
    test('an upgrade that goes well: three replicas, a client that reads and writes through all of it sees no error, and start is done once', async () => {
        transcript.scenario('An upgrade that goes well');
        const client = await withClient(async () => {
            if (manual) {
                expect(deploy(releases.second).code, seen()).toBe(0);
                await eventually('a pod of the new release waits', 300, () => migrationLogs().includes(`this build has ${releases.second.fingerprint}`) || migrationLogs().slice(-2000));
                transcript.typed('kubectl logs <a pod of the new release> -c migace-wait', waitingLog(releases.second));
                const started = await byHand('start-second', releases.second, '--phase', 'start');
                expect(started.completed, started.log).toBe(true);
            } else {
                const upgraded = deploy(releases.second, '--wait', '--timeout', '15m');
                expect(upgraded.code, `${upgraded.err}\n${seen()}`).toBe(0);
            }
            expect(rolledOut().code, seen()).toBe(0);
        });

        expect(client.errors, client.complaints.join('\n')).toBe(0);
        expect(client.old).toBeGreaterThan(0);
        expect(client.new).toBeGreaterThan(0);
        expect(ready(releases.second)).toBe(3);
        // The part ran once, whoever ran it: the first of three init containers, the Job, or the host.
        expect(migrationLogs().match(/part book-add-column-language: done/g) ?? []).toHaveLength(1);
        transcript.typed('kubectl get pods', namespace.tried('get', 'pods').out);
        transcript.note(`From the creation of a pod of the new release, by the clock of the cluster:\n# ${waits(releases.second)}`);
    });

    // M7.31-AC-04: the release before is meant to run on a database that the new release has started
    test('a rollback before finish: the pods of the release before come back and serve, and the run of their script finds a database that has been further, changes nothing and ends well', async () => {
        transcript.scenario('A rollback before finish');
        const state = "select string_agg(key || '=' || value, ', ' order by key) from mig_meta where key in ('fingerprint', 'phase', 'release')";
        const before = sql(state);
        const runs = sql('select count(*) from mig_run');
        expect(before).toContain(`phase=started ${releases.second.fingerprint}`);

        const client = await withClient(async () => {
            const back = deploy(releases.first, ...(manual ? [] : ['--wait', '--timeout', '15m']));
            expect(back.code, `${back.err}\n${seen()}`).toBe(0);
            expect(rolledOut().code, seen()).toBe(0);
        });

        expect(client.errors, client.complaints.join('\n')).toBe(0);
        expect(ready(releases.first)).toBe(3);
        const didNotRun = 'The migration script of this build did not run, and the schema suits this build as it is.';
        const started = `An upgrade to a later release has started on it: ${releases.second.fingerprint}.`;
        if (way === 'init-container') {
            // Every pod of the release before runs the phase start of its own script in its init container.
            const pods = podsOf(releases.first).map(pod => pod.name);
            const said = migrationLogs().split('\n').filter(line => pods.some(pod => line.includes(pod))).join('\n');
            transcript.typed('kubectl logs <a pod of the release before> -c migace-start', namespace.tried('logs', pods[0], '-c', 'migace-start', '--tail=-1').out);
            expect(said).toContain(didNotRun);
            expect(said).toContain(started);
        } else if (way === 'job') {
            // Helm ran the Job of the release before, and it ended well: otherwise the upgrade to that release had stopped.
            const said = namespace.logs(`job-name=${RELEASE}-migace-start`);
            transcript.typed(`kubectl logs job/${RELEASE}-migace-start`, said);
            expect(said).toContain(didNotRun);
            expect(said).toContain(started);
        } else {
            // Nobody runs anything: the pods wait for a database that suits them, and it does.
            transcript.typed('kubectl logs <a pod of the release before> -c migace-wait', waitingLog(releases.first));
            expect(waitingLog(releases.first)).toContain(`is up to date: ${releases.first.fingerprint}.`);
        }
        // The database is where it was: started at the new release, with no run more.
        expect(sql(state)).toBe(before);
        expect(sql('select count(*) from mig_run')).toBe(runs);
        transcript.typed('kubectl get pods', namespace.tried('get', 'pods', '-l', APPLICATION).out);

        // Forward again: the phase start of the new release has run already.
        const forward = deploy(releases.second, ...(manual ? [] : ['--wait', '--timeout', '15m']));
        expect(forward.code, `${forward.err}\n${seen()}`).toBe(0);
        expect(rolledOut().code, seen()).toBe(0);
        expect(ready(releases.second)).toBe(3);
        expect(sql(state)).toBe(before);
    });

    // The scenario "finish is called too early and is refused"
    test('finish is refused while a pod of the release before is left, and runs when it is gone', async () => {
        transcript.scenario('Finish is called too early and is refused');
        namespace.apply(workload('straggler', { setup: 'bookshop', fingerprint: releases.first.fingerprint }, { image: releases.first.image, env: MARKS_ENV }));
        expect(namespace.tried('rollout', 'status', 'deployment/straggler', '--timeout=600s').code).toBe(0);

        const refused = await finish('finish-too-early', releases.second);

        expect(refused.completed).toBe(false);
        expect(refused.log).toContain('The phase finish does not go on, and its mark is taken back');
        // M7.17-AC-01: the pod of the first release is listed by the name of its release, with its fingerprint. The second
        // build stands between two releases, so the head of the list names its fingerprint alone.
        expect(refused.log).toContain(`  ${FIRST_RELEASE} (${releases.first.fingerprint})  running`);
        expect(refused.log).toContain(`do not run the migration script of this run, ${releases.second.fingerprint}:`);

        transcript.scenario('Finish');
        kubectl('delete', 'deployment', 'straggler');
        await eventually('the pod of the release before is gone', 180, () => namespace.pods('app=straggler').length === 0);
        const finished = await finish('finish-second', releases.second);
        expect(finished.completed, finished.log).toBe(true);
    });

    // The scenario "an old pod starts after finish"
    test('after finish, a pod of the release before does not become ready, and says why', async () => {
        transcript.scenario('An old pod starts after finish');
        namespace.apply(workload('late', { setup: 'bookshop', fingerprint: releases.first.fingerprint }, { image: releases.first.image, env: MARKS_ENV }));
        let log = '';
        await eventually('the pod of the release before has said why it does not start', 300, () => {
            log = namespace.logs('app=late');
            return log.includes(releases.second.fingerprint) && log.includes(releases.first.fingerprint) || log.slice(-2000);
        });
        transcript.typed('kubectl logs <the pod of the release before>   # the line of the cause', cause(log, 'This database is at'));

        expect(log).toContain(`This database is at a build after release ${FIRST_RELEASE} (${releases.second.fingerprint})`);
        expect(log).toContain(`This build is release ${FIRST_RELEASE} (${releases.first.fingerprint}), which is older.`);
        namespace.kubectl('delete', 'deployment', 'late');
        await eventually('the pod of the release before is gone', 180, () => namespace.pods('app=late').length === 0);
    });

    // M7.14-AC-06
    test('start fails in a part in the middle: the pods of the release before go on serving and can be replaced, the new release says where it stopped, and start goes on there', async () => {
        transcript.scenario('Start fails in the middle');
        // A customer that stands in the way of the second part of the phase start.
        typedSql(`insert into customer (id, name, created_at, loyalty_level) values (${THIRD.start.id}, 'in the way', current_timestamp, 'BRONZE')`);
        const failure = `part ${THIRD.start.part}: ${THIRD.failure}`;

        const client = await withClient(async () => {
            if (manual) {
                expect(deploy(releases.third).code, seen()).toBe(0);
                const started = await byHand('start-third', releases.third, '--phase', 'start');
                expect(started.completed).toBe(false);
                expect(started.log).toContain(failure);
                // A pod of the new release waits, and its log names the snippet and the part.
                await eventually('a waiting pod names the part', 300, () => migrationLogs().includes(`failed: ${THIRD.snippet}, part ${THIRD.start.part}`) || migrationLogs().slice(-2000));
                transcript.typed('kubectl logs <a pod of the new release> -c migace-wait', waitingLog(releases.third));
            } else if (way === 'job') {
                const upgraded = deploy(releases.third, '--wait', '--timeout', '15m');
                expect(upgraded.code).not.toBe(0);
                transcript.typed(`kubectl logs job/${RELEASE}-migace-start`, namespace.logs(`job-name=${RELEASE}-migace-start`));
                expect(namespace.logs(`job-name=${RELEASE}-migace-start`)).toContain(failure);
            } else {
                expect(deploy(releases.third).code, seen()).toBe(0);
                await eventually('the init container of a pod of the new release has failed at the part', 600, () => migrationLogs().includes(failure) || migrationLogs().slice(-2000));
                transcript.typed('kubectl get pods', namespace.tried('get', 'pods', '-l', APPLICATION).out);
                // Kubernetes starts the init container again and again. Between two tries its log is empty, and the try before has the failure.
                const pod = podsOf(releases.third)[0].name;
                const now = namespace.tried('logs', pod, '-c', 'migace-start', '--tail=-1').out;
                const said = now.includes(failure) ? now : namespace.tried('logs', pod, '-c', 'migace-start', '--tail=-1', '--previous').out;
                transcript.typed(`kubectl logs <the pod of the new release> -c migace-start${said === now ? '' : ' --previous'}`, said);
                expect(said).toContain(failure);
            }
            // The release before serves, with all its pods; one of them is deleted, and its replacement becomes ready.
            expect(ready(releases.second)).toBe(3);
            expect(ready(releases.third)).toBe(0);
            const [victim] = podsOf(releases.second);
            kubectl('delete', 'pod', victim.name);
            await eventually('the replacement of the deleted pod is ready', 600, () => ready(releases.second) === 3 && !podsOf(releases.second).some(pod => pod.name === victim.name) || seen());
            transcript.typed('kubectl get pods', namespace.tried('get', 'pods', '-l', APPLICATION).out);

            // The cause is removed. Start goes on at the part that failed, and the rollout ends.
            typedSql(`delete from customer where id = ${THIRD.start.id}`);
            if (manual) {
                const again = await byHand('start-third-again', releases.third, '--phase', 'start');
                expect(again.completed, again.log).toBe(true);
                expect(again.log).toContain('part by-language: already done');
                expect(again.log).toContain(`part ${THIRD.start.part}: done`);
            } else if (way === 'job') {
                const again = deploy(releases.third, '--wait', '--timeout', '15m');
                expect(again.code, `${again.err}\n${seen()}`).toBe(0);
                transcript.typed(`kubectl logs job/${RELEASE}-migace-start`, namespace.logs(`job-name=${RELEASE}-migace-start`));
                expect(namespace.logs(`job-name=${RELEASE}-migace-start`)).toContain(`part ${THIRD.start.part}: done`);
            }
            // In the way init-container nobody has to do anything: Kubernetes starts the init container again by itself, after a
            // pause that grows with every try. The test waits for that. A host who does not want to wait deletes the pod; the test
            // does not, because the pause can end in the same moment, and the log of the run that went on would go with the pod.
            expect(rolledOut().code, seen()).toBe(0);
            if (way === 'init-container') {
                const pods = podsOf(releases.third).map(pod => pod.name);
                const went = migrationLogs().split('\n').filter(line => pods.some(pod => line.includes(pod))).join('\n');
                transcript.typed('kubectl logs <the pods of the new release> -c migace-start', went);
                expect(went).toContain('part by-language: already done');
                expect(went).toContain(`part ${THIRD.start.part}: done`);
            }
        });

        expect(client.errors, client.complaints.join('\n')).toBe(0);
        expect(ready(releases.third)).toBe(3);
        transcript.note(`From the creation of a pod of the new release, by the clock of the cluster:\n# ${waits(releases.third)}`);
        expect(sql("select string_agg(part || ' ' || state, ', ' order by id) from mig_part_run where snippet_name = '" + THIRD.snippet + "' and part = '" + THIRD.start.part + "'").trim())
            .toMatch(/^shop-customer failed(, shop-customer failed)*, shop-customer done$/);
        transcript.typed('kubectl get pods', namespace.tried('get', 'pods', '-l', APPLICATION).out);
    });

    // M7.14-AC-09
    test('finish fails in a part in the middle: the pods of the new release go on serving and can be replaced, a pod of the release before is refused, and finish goes on there', async () => {
        transcript.scenario('Finish fails in the middle');
        typedSql(`insert into customer (id, name, created_at, loyalty_level) values (${THIRD.finish.id}, 'in the way', current_timestamp, 'BRONZE')`);

        const client = await withClient(async () => {
            const failed = await finish('finish-third', releases.third);
            expect(failed.completed).toBe(false);
            expect(failed.log).toContain('part by-price: done');
            expect(failed.log).toContain(`part ${THIRD.finish.part}: ${THIRD.failure}`);

            // The new release serves; one of its pods is deleted, and its replacement becomes ready.
            expect(ready(releases.third)).toBe(3);
            const [victim] = podsOf(releases.third);
            kubectl('delete', 'pod', victim.name);
            await eventually('the replacement of the deleted pod is ready', 600, () => ready(releases.third) === 3 && !podsOf(releases.third).some(pod => pod.name === victim.name) || seen());
            transcript.typed('kubectl get pods', namespace.tried('get', 'pods', '-l', APPLICATION).out);

            // A pod of the release before stays refused from the mark of the phase finish on.
            namespace.apply(workload('late', { setup: 'bookshop', fingerprint: releases.second.fingerprint }, { image: releases.second.image, env: MARKS_ENV }));
            let log = '';
            await eventually('the pod of the release before has said why it does not start', 300, () => {
                log = namespace.logs('app=late');
                return log.includes('is being finished at') || log.slice(-2000);
            });
            transcript.typed('kubectl logs <a pod of the release before>   # the line of the cause', cause(log, 'is being finished at'));
            expect(log).toContain(`is being finished at ${releases.third.fingerprint}: the phase finish of that migration script has begun, and it failed: ${THIRD.snippet}, part ${THIRD.finish.part}.`);
            namespace.kubectl('delete', 'deployment', 'late');
            await eventually('the pod of the release before is gone', 180, () => namespace.pods('app=late').length === 0);

            // The cause is removed, and finish goes on at the part that failed.
            typedSql(`delete from customer where id = ${THIRD.finish.id}`);
            const finished = await finish('finish-third-again', releases.third);
            expect(finished.completed, finished.log).toBe(true);
            expect(finished.log).toContain('part by-price: already done');
            expect(finished.log).toContain(`part ${THIRD.finish.part}: done`);
        });

        expect(client.errors, client.complaints.join('\n')).toBe(0);
        expect(sql("select value from mig_meta where key = 'phase'").trim()).toBe(`finished ${releases.third.fingerprint}`);
    });

    // The scenario "the application is removed again and what is left in the namespace"
    test('the removal: helm uninstall takes the application away, and what it leaves is named with the command that removes it', async () => {
        transcript.scenario('The application is removed again');
        const uninstalled = namespace.helm('uninstall', RELEASE, '--wait');
        transcript.typed(`helm uninstall ${RELEASE} --wait`, `${uninstalled.out}${uninstalled.err}`);
        expect(uninstalled.code, uninstalled.err).toBe(0);
        // A pod that goes waits a moment before it stops, so that it loses no request: it is not left, it is leaving.
        await eventually('the pods of the application are gone', 300, () => namespace.pods(APPLICATION).length === 0);

        const left = () => namespace.kubectl('get', 'deployments,cronjobs,jobs,pods,serviceaccounts,roles,rolebindings', '-o', 'name').split('\n')
            .filter(name => name.length > 0 && !/postgresql|\/default$|client$|kube-root-ca/.test(name)).sort();
        const after = left();
        transcript.typed('kubectl get deployments,cronjobs,jobs,pods,serviceaccounts,roles,rolebindings -o name', after.join('\n'));

        // M7.17-AC-03: what is left of the chart, in each way.
        const rights = [`role.rbac.authorization.k8s.io/${RELEASE}-migace-hook`, `rolebinding.rbac.authorization.k8s.io/${RELEASE}-migace-hook`, `serviceaccount/${RELEASE}-migace-hook`];
        expect(after.filter(name => name.startsWith('deployment') || name.startsWith('cronjob'))).toEqual([]);
        if (way === 'init-container') {
            // The rights are ordinary objects of the release, and the Jobs of finish belonged to its CronJob: nothing is left.
            expect(after).toEqual([]);
        } else if (way === 'manual') {
            // Nothing of the chart; only the pods that the host started, which no release knows.
            expect(after.filter(name => !name.startsWith('pod/'))).toEqual([]);
            expect(after.length).toBeGreaterThan(0);
            kubectl('delete', 'pods', '-l', 'app=by-hand');
        } else {
            // The Job of start runs before the release and needs its rights then: they are hooks, and Helm does not take hooks away.
            expect(after.filter(name => !/^(job\.batch|pod)\//.test(name))).toEqual(rights);
            expect(after).toContain(`job.batch/${RELEASE}-migace-start`);
            kubectl('delete', 'serviceaccount,role,rolebinding', `${RELEASE}-migace-hook`);
            kubectl('delete', 'jobs,pods', '-l', 'app.kubernetes.io/name=migace');
        }
        expect(left()).toEqual([]);
    });
});

// M7.17-AC-02, and the point (c) of question 118: the check of the setup on a first install
describe('The strict check of the setup on a first install', () => {
    const cases = [
        // The Job runs before the release, when no workload carries the label yet: the chart leaves the strict check out there.
        { way: 'job', strict: 'true', passes: true },
        // A value forces it, and then the first install fails, as it must.
        { way: 'job', strict: 'always', passes: false },
        { way: 'init-container', strict: 'true', passes: true },
        { way: 'manual', strict: 'true', passes: true },
    ] as const;

    test.each(cases)('with the way $way and migace.strictSetup: $strict', async ({ way, strict, passes }) => {
        const namespace = new Namespace(`-strict-${way}-${strict}`);
        const transcript = new Transcript(`strict-setup-${way}-${strict}`, namespace.name);
        namespace.create();
        try {
            namespace.apply(fs.readFileSync(fileURLToPath(new URL('./postgresql.yaml', import.meta.url)), 'utf8'));
            expect(namespace.tried('rollout', 'status', 'deployment/postgresql', '--timeout=600s').code).toBe(0);
            transcript.scenario(`A first install with migace.strictSetup: ${strict}, the way ${way}`);
            const manual = way === 'manual';
            if (manual) {
                usersOfTheWayByHand(namespace);
            }
            const set = manual ? ['--values', path.join(folder, 'values-manual.yaml')] : ['--set', `migace.start=${way}`];

            const installed = namespace.helm('upgrade', '--install', RELEASE, folder, ...set, '--set', `migace.strictSetup=${strict}`,
                '--set', `image=${releases.first.image}`, '--set', `migace.image=${releases.first.image}`, '--set-string', `migace.fingerprint=${releases.first.fingerprint}`,
                '--set-json', `migace.command=${JSON.stringify(LAUNCHER)}`, ...(manual ? [] : ['--wait', '--timeout', '5m']));
            transcript.typed(`helm upgrade --install ${RELEASE} ./bookshop ${manual ? '--values values-manual.yaml' : `--set migace.start=${way}`} --set migace.strictSetup=${strict} --set image=…${manual ? '' : ' --wait --timeout 5m'}`,
                `${installed.out}${installed.err}`);
            let log: string;
            if (manual) {
                // The host installs, with the strict check: the workload is there, its pods wait.
                expect(installed.code, installed.err).toBe(0);
                const byHand = await startedByHand(namespace, transcript, 'install', releases.first, ['--phase', 'start', '--strict-setup', '--install']);
                log = byHand.log;
                expect(byHand.completed, log).toBe(true);
            } else {
                log = way === 'job' ? namespace.logs(`job-name=${RELEASE}-migace-start`) : namespace.tried('logs', '-l', APPLICATION, '-c', 'migace-start', '--tail=-1', '--prefix').out;
                transcript.typed(way === 'job' ? `kubectl logs job/${RELEASE}-migace-start` : 'kubectl logs <a pod of the application> -c migace-start', log);
                expect(installed.code === 0, `${installed.err}\n${log}`).toBe(passes);
            }

            if (!passes) {
                // The Job runs before the release: no workload carries the label yet.
                expect(log).toContain('The setup is not ready for the phase finish: No deployment and no stateful set');
                expect(log).toContain('On a first install there is none yet.');
                return;
            }
            expect(log).not.toContain('The setup is not ready for the phase finish');
            expect(log).toContain('Installed. Every snippet is recorded as included.');
            if (way === 'job') {
                // Without the strict check the Job says what the phase finish would refuse, and installs.
                expect(log).toContain('warning: the phase finish would stop for this: No deployment and no stateful set');
            } else {
                // In a pod of the application, and next to the pods that wait, the runner finds the workload: there is nothing to warn about.
                expect(log).not.toContain('the phase finish would stop for this');
            }
        } finally {
            namespace.remove();
        }
    });
});
