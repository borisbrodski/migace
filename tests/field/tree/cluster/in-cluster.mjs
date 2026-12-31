// in-cluster.mjs — installations of the tree of T7 in a cluster, with the example chart of MIG-Ace (T7).
//
//   RELEASES=<tree>/releases RUNNER=<migace-runner> node in-cluster.mjs [installation…]
//
// Needs the cluster of tests/field/ground/cluster.sh and its environment (cluster.sh env). Three pods of the mock
// application make their own load; the chart brings the next release in one of its three ways; when the old pods are
// gone, finish runs as the page of the host says. For each move: no request failed, every value that a pod of either
// release wrote last is there, the schema is that of a fresh install, nothing is left behind, no pod was restarted.
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Server, catalog, leftovers, run as runFor, scriptOf } from '../../search/play.mjs';
import { compatible, difference, lostValues, modelFor, said } from '../checks.mjs';

const HERE = import.meta.dirname, REPO = path.join(HERE, '../../../..'), GROUND = path.join(HERE, '../../ground');
/** Helm and an image take longer than a run of a script. */
const run = (command, args, options) => runFor(command, args, { limit: 400_000, ...options });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const INSTALLATIONS = [
    { name: 'pods', postgresql: 18, way: 'init-container', path: ['1.0.0', '1.1.0', '2.0.0', '2.3.0'] },
    { name: 'job', postgresql: 17, way: 'job', path: ['1.2.0', '2.1.0', '3.1.0'] },
    { name: 'by-hand', postgresql: 16, way: 'manual', path: ['2.0.0', '2.3.0', '3.2.0'] },
    { name: 'to-the-end', postgresql: 15, way: 'init-container', path: ['3.0.0', '3.3.0', '3.4.0'] },
    { name: 'refused', postgresql: 18, way: 'job', path: ['1.3.0', '3.4.0', '2.2.0', '3.2.0'] },
];
const URL_ = 'jdbc:postgresql://postgresql:5432/bookshop', PASSWORD = 'a-password-of-the-tests';
const COMMAND = JSON.stringify(['java', '-cp', '/app/lib/*:/app/release', 'org.openbrod.migace.Main']);
const about = release => JSON.parse(fs.readFileSync(scriptOf(release).replace(/\.sql$/, '.json'), 'utf8'));
const image = release => `migace-field-tree:${release}`;
const must = async (command, args, options) => { const answer = await run(command, args, options); if (answer.code !== 0) { throw new Error(`${command} ${args.join(' ').slice(0, 200)}: ${answer.out.slice(-1500)}`); } return answer.out; };

/** The database of a namespace, asked through kubectl. */
class InCluster {
    constructor(namespace) { this.namespace = namespace; }
    async sql(database, sql) { return (await must('kubectl', ['-n', this.namespace, 'exec', '-i', 'deploy/postgresql', '--', 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'bookshop', '-d', database], { input: sql })).trim(); }
    async json(database, sql) { return JSON.parse(await this.sql(database, `select coalesce(json_agg(t), '[]') from (${sql}) t`)); }
}

async function build(release, reference, folder) {
    const context = path.join(folder, `image-${release}`), base = path.join(context, 'base'), packed = path.join(context, 'release/META-INF/migace');
    for (const each of [path.join(base, 'lib'), path.join(base, 'check'), path.join(base, 'node_modules'), packed]) { fs.mkdirSync(each, { recursive: true }); }
    const lib = path.join(path.dirname(process.env.RUNNER), '../lib');
    for (const each of fs.readdirSync(lib)) { fs.copyFileSync(path.join(lib, each), path.join(base, 'lib', each)); }
    await must(path.join(process.env.JAVA_HOME, 'bin/javac'), ['-cp', `${lib}/*`, '-d', path.join(base, 'check'), path.join(HERE, '../Starts.java')]);
    fs.copyFileSync(process.execPath, path.join(base, 'node')); fs.chmodSync(path.join(base, 'node'), 0o755);
    for (const each of ['start.sh', 'shop.mjs']) { fs.copyFileSync(path.join(HERE, each), path.join(base, each)); }
    fs.copyFileSync(path.join(HERE, '../client.mjs'), path.join(base, 'client.mjs'));
    for (const each of ['pg', 'pg-connection-string', 'pg-int8', 'pg-pool', 'pg-protocol', 'pg-types', 'pgpass', 'postgres-array', 'postgres-bytea', 'postgres-date', 'postgres-interval', 'split2', 'xtend']) {
        fs.cpSync(path.join(REPO, 'node_modules', each), path.join(base, 'node_modules', each), { recursive: true });
    }
    for (const each of ['sql', 'json']) { fs.copyFileSync(scriptOf(release).replace(/sql$/, each), path.join(packed, `migration-script-pg.${each}`)); }
    fs.writeFileSync(path.join(context, 'release/model.json'), JSON.stringify({ release, model: await modelFor(reference, release) }));
    fs.copyFileSync(path.join(HERE, 'Dockerfile'), path.join(context, 'Dockerfile'));
    await must('podman', ['build', '-q', '-t', image(release), context]);
    await must(path.join(GROUND, 'cluster.sh'), ['load', image(release)]);
}

async function play(installation, folder) {
    const { way } = installation, ns = `t7-${installation.name}-${Date.now().toString(36)}`, out = path.join(folder, ns), server = new InCluster(ns), marks = [];
    fs.mkdirSync(out, { recursive: true });
    const k = (...args) => must('kubectl', ['-n', ns, ...args]), log = (name, text) => fs.writeFileSync(path.join(out, name), text);
    const apply = (yaml, namespace = ns) => must('kubectl', ['-n', namespace, 'apply', '-f', '-'], { input: yaml });
    const chart = path.join(out, 'chart');
    const pods = async () => JSON.parse(await k('get', 'pods', '-l', 'app.kubernetes.io/name=bookshop', '-o', 'json')).items;
    const releaseOf = pod => pod.spec.containers[0].image.split(':').pop();
    const deploy = (release, ...more) => run('helm', ['-n', ns, 'upgrade', '--install', 'bookshop', chart, ...(way === 'manual' ? ['--values', path.join(chart, 'values-manual.yaml')] : []), '--set', `migace.start=${way}`,
        '--set', `image=${image(release)}`, '--set', `migace.image=${image(release)}`, '--set-string', `migace.fingerprint=${about(release).fingerprint}`, '--set-json', `migace.command=${COMMAND}`,
        ...(about(release).name ? [] : ['--set', 'migace.rolling=false']), ...more]);
    const ended = async (kind, name) => {
        for (let i = 0; i < 600; i++) {
            const { status } = JSON.parse(await k('get', kind, name, '-o', 'json')), over = kind === 'pod' ? /Succeeded|Failed/.test(status.phase ?? '') : status.succeeded || status.failed;
            if (over) { const words = await k('logs', `${kind}/${name}`); log(`${name}.log`, words); return { ok: status.phase === 'Succeeded' || status.succeeded === 1, words: said(words) }; }
            await wait(400);
        }
        throw new Error(`${name} did not end`);
    };
    let hands = 0;
    /** The runner by the hand of a host, in a pod. */
    const byHand = async (release, ...args) => {
        const name = `hand-${++hands}`;
        await apply(JSON.stringify({ apiVersion: 'v1', kind: 'Pod', metadata: { name, labels: { app: 'by-hand' } }, spec: { restartPolicy: 'Never', serviceAccountName: way === 'job' ? 'bookshop-migace-hook' : 'bookshop-migace',
            securityContext: { runAsNonRoot: true, seccompProfile: { type: 'RuntimeDefault' } }, volumes: [{ name: 'tmp', emptyDir: {} }], containers: [{ name: 'migace', image: image(release), imagePullPolicy: 'IfNotPresent',
                command: JSON.parse(COMMAND), args: ['--url', URL_, '--user', 'bookshop', '--schema', 'public', ...args, '--packed'], env: [{ name: 'MIGACE_PASSWORD', valueFrom: { secretKeyRef: { name: 'bookshop-database', key: 'password' } } }],
                securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ['ALL'] } }, volumeMounts: [{ name: 'tmp', mountPath: '/tmp' }] }] } }));
        return ended('pod', name);
    };
    const only = async release => { for (let i = 0; i < 180; i++) { const there = await pods(); if (there.length === 3 && there.every(each => releaseOf(each) === release && each.status.containerStatuses?.[0].ready)) { return; } await wait(1000); } throw new Error(`the pods of ${release} are not alone: ${(await k('get', 'pods')).slice(0, 900)}`); };
    const rollout = async release => {
        const helm = await deploy(release, ...(way === 'manual' ? [] : ['--wait', '--timeout', '4m']));
        log(`helm-${release}.log`, helm.out);
        return helm;
    };
    const judge = async (from, to) => {
        const wrong = [], requests = await server.json('results', `select c.release, count(*) as n, count(*) filter (where result is distinct from 'ok') as failed, round(max(duration)) as longest, round((percentile_cont(0.99) within group (order by duration))::numeric) as p99 from request r join client c on c.number = r.client where c.moves = ${marks.length} group by 1 order by 1`);
        for (const each of requests.filter(one => one.failed > 0)) { wrong.push(`${each.failed} requests of ${each.release} failed: ${await server.sql('results', `select string_agg(distinct kind || ' ' || what || ': ' || coalesce(result, 'no answer'), ' | ') from request r join client c on c.number = r.client where c.release = '${each.release}' and result is distinct from 'ok'`)}`.slice(0, 600)); }
        const reader = await modelFor(installation.reference, to);
        let compared = 0;
        for (const client of await server.json('results', 'select number, release, last from client where last is not null')) {
            const seen = await lostValues(server, 'bookshop', { last: client.last, base: 10_000_000 * client.number }, reader);
            compared += seen.compared; wrong.push(...seen.wrong.slice(0, 4).map(each => `written by ${client.release}: ${each}`));
        }
        wrong.push(...difference(await catalog(server, 'bookshop'), await installation.reference.reference(to)));
        wrong.push(...(await leftovers(server, 'bookshop')).filter(each => each.kind !== 'session').map(each => `left: ${each.kind} ${each.name}`));
        const restarts = (await pods()).reduce((sum, each) => sum + each.status.containerStatuses[0].restartCount, 0);
        if (restarts > 0) { wrong.push(`${restarts} restarts`); }
        if (requests.length < 2 && from) { wrong.push('requests of one release only'); }
        return { wrong, compared, requests };
    };
    const tell = (word, wrong, line) => { console.log(`${wrong.length === 0 ? 'ok    ' : 'BROKEN'} ${installation.name} pg${installation.postgresql} ${way} ${word}: ${line}`); wrong.slice(0, 8).forEach(each => console.log(`       ${each.slice(0, 700)}`)); return wrong.length; };
    let bad = 0;
    try {
        await must('kubectl', ['create', 'namespace', ns]);
        await must('kubectl', ['label', 'namespace', ns, 'pod-security.kubernetes.io/enforce=restricted', 'pod-security.kubernetes.io/enforce-version=latest']);
        fs.cpSync(path.join(REPO, 'clients/kubernetes/example/bookshop'), chart, { recursive: true });
        fs.cpSync(path.join(REPO, 'clients/kubernetes/chart/migace'), path.join(chart, 'charts/migace'), { recursive: true });
        await apply(fs.readFileSync(path.join(REPO, 'tests/cluster/postgresql.yaml'), 'utf8').replace('image: postgres:18', `image: postgres:${installation.postgresql}`));
        await k('rollout', 'status', 'deployment/postgresql', '--timeout=120s');
        await server.sql('postgres', 'create database results');
        await server.sql('results', `create table client (number serial primary key, pod text, release text, last jsonb, seen timestamptz, ended boolean, moves integer);
            create table request (client integer, start numeric, kind text, what text, result text, duration numeric);`);
        if (way === 'manual') {
            await server.sql('bookshop', `create role bookshop_app login password '${PASSWORD}'; create role bookshop_reader login password '${PASSWORD}';
                alter default privileges for role bookshop in schema public grant select, insert, update, delete on tables to bookshop_app; alter default privileges for role bookshop in schema public grant usage, select on sequences to bookshop_app`);
            await server.sql('results', 'grant all on client, request, client_number_seq to bookshop_app');
            for (const each of ['bookshop-app', 'bookshop-reader']) { await k('create', 'secret', 'generic', each, `--from-literal=password=${PASSWORD}`); }
        }
        let [at, ...rest] = installation.path;
        const first = await rollout(at);
        if (way === 'manual') {
            const hand = await byHand(at, '--install'); if (!hand.ok) { throw new Error(hand.words); }
            await server.sql('bookshop', 'grant select on mig_meta to bookshop_reader');
        } else if (first.code !== 0) { throw new Error(`helm install: ${first.out.slice(-800)} ${(await k('get', 'pods')).slice(0, 600)}`); }
        await only(at);
        for (const to of rest) {
            await wait(8000);
            marks.push(to);
            // Requests of the move before belong to it; the clients that serve now are asked anew.
            await server.sql('results', `delete from request; update client set moves = ${marks.length} where ended is not true`);
            await server.sql('results', `alter table client alter column moves set default ${marks.length}`);
            const begun = Date.now(), allowed = compatible(to).includes(at);
            if (!allowed) {
                const helm = await deploy(to, '--wait', '--timeout', '40s'), jobs = await run('kubectl', ['-n', ns, 'logs', '-l', 'app.kubernetes.io/name=migace', '--tail=-1']);
                log(`refused-${to}.log`, `${helm.out}\n${jobs.out}`);
                const wrong = helm.code === 0 ? [`${at} is not in the compatible list of ${to}, and helm upgrade went through`] : [];
                const there = await pods(), old = there.filter(each => releaseOf(each) === at && each.status.containerStatuses?.[0].ready).length;
                if (old < 3) { wrong.push(`only ${old} pods of ${at} serve after the refusal`); }
                await run('helm', ['-n', ns, 'rollback', 'bookshop', '--no-hooks', '--wait', '--timeout', '3m']);
                await only(at);
                if (process.env.TOO_OLD) {
                    // 2026-12-31-too-old-locks-out-the-version-that-serves.md: the full run that the refusal proposes, and then a pod of the version that serves is replaced.
                    const hand = await byHand(to), gone = (await pods())[0].metadata.name;
                    await k('delete', 'pod', gone, '--wait=false');
                    await wait(45_000);
                    console.log(`       full run of ${to}: ${/FAILED: .{0,120}/.exec(hand.words)?.[0]}\n${await k('get', 'pods', '-l', 'app.kubernetes.io/name=bookshop')}`);
                    const down = (await pods()).find(each => !each.status.containerStatuses?.[0].ready);
                    if (down) { console.log(`       ${down.metadata.name}: ${said((await run('kubectl', ['-n', ns, 'logs', down.metadata.name, '--all-containers', '--tail=6'])).out).slice(0, 700)}`); }
                    const again = await byHand(at); console.log(`       full run of ${at} with the runner: ${again.ok ? 'goes through' : again.words.split('\n').pop().slice(0, 200)}`);
                    // The runner sees the fingerprint and sends nothing; psql sends the script.
                    await must('kubectl', ['-n', ns, 'exec', '-i', 'deploy/postgresql', '--', 'psql', '-Xq', '-o', '/dev/null', '-v', 'ON_ERROR_STOP=1', '-U', 'bookshop', '-d', 'bookshop', '-f', '-'], { input: fs.readFileSync(scriptOf(at)) });
                    await k('delete', 'pods', '-l', 'app.kubernetes.io/name=bookshop', '--field-selector=status.phase!=Succeeded', '--wait=false'); await only(at); console.log('       after the same script with psql three new pods serve');
                }
                wrong.push(...difference(await catalog(server, 'bookshop'), await installation.reference.reference(at)));
                const failed = await server.sql('results', "select count(*) from request where result is distinct from 'ok'"), all = await server.sql('results', 'select count(*) from request');
                if (failed !== '0') { wrong.push(`${failed} requests failed`); }
                bad += tell(`${at} > ${to}`, wrong, `refused, ${all} requests, ${failed} failed; ${/FAILED: .{0,160}/.exec(jobs.out)?.[0] ?? helm.out.split('\n').slice(-3).join(' ').slice(0, 300)}`);
                continue;
            }
            const helm = await rollout(to);
            if (helm.code !== 0) { throw new Error(`helm upgrade to ${to}: ${helm.out.slice(-900)}\n${(await k('get', 'pods')).slice(0, 900)}`); }
            if (way === 'manual') { const hand = await byHand(to, '--phase', 'start'); if (!hand.ok) { throw new Error(`start of ${to}: ${hand.words.slice(-900)}`); } }
            await only(to);
            const rolled = Date.now();
            await wait(6000);
            let finish;
            if (way === 'manual') { finish = await byHand(to, '--phase', 'finish'); } else { const name = `finish-${marks.length}`; await k('create', 'job', name, '--from=cronjob/bookshop-migace-finish'); finish = await ended('job', name); }
            await wait(6000);
            // The values are read while nobody writes: the pods end and tell what they know.
            await k('scale', 'deployment/bookshop', '--replicas=0');
            for (let i = 0; i < 90 && (await pods()).length > 0; i++) { await wait(1000); }
            // The driver against itself: it has to find a lost value, a failed request and a foreign index.
            if (process.env.SPOIL) { await server.sql('bookshop', "update customer set name = 'spoiled' where id = (select max(id) from customer); create index spoiled on customer (name)"); await server.sql('results', "update request set result = 'spoiled' where ctid = (select min(ctid) from request)"); }
            const { wrong, compared, requests } = await judge(at, to);
            if (!finish.ok) { wrong.unshift(`finish: ${finish.words.slice(-500)}`); }
            bad += tell(`${at} > ${to}`, wrong, `${requests.map(each => `${each.release}: ${each.n}/${each.failed} p99 ${each.p99} max ${each.longest} ms`).join(', ')}, ${compared} values, rolled out in ${Math.round((rolled - begun) / 1000)} s`);
            await k('scale', 'deployment/bookshop', '--replicas=3'); await only(to);
            at = to;
        }
    } catch (error) { bad++; console.log(`BROKEN ${installation.name}: ${error.message.slice(0, 2500)}`); log('error.log', error.stack); } finally {
        log('pods.log', (await run('kubectl', ['-n', ns, 'logs', '-l', 'app.kubernetes.io/name=bookshop', '--all-containers', '--prefix', '--tail=200'])).out);
        log('cluster.log', (await run('kubectl', ['-n', ns, 'get', 'pods,jobs,events', '-o', 'wide'])).out);
        if (!process.env.KEEP) { await run('kubectl', ['delete', 'namespace', ns, '--wait=true', '--timeout=120s']); }
    }
    return bad;
}

const wanted = process.argv.slice(2), chosen = INSTALLATIONS.filter(each => wanted.length === 0 || wanted.includes(each.name));
const folder = path.join(process.env.C ?? os.tmpdir(), 'tree-in-cluster'); fs.mkdirSync(folder, { recursive: true });
let bad = 0;
const model = new Server(18, `tree-model-${process.pid}`);
await model.up();
try { for (const release of new Set(chosen.flatMap(each => each.path))) { await build(release, model, folder); console.log(`image ${release}`); } } finally { await model.down(); }
for (const installation of chosen) {
    installation.reference = new Server(installation.postgresql, `tree-ref-${process.pid}`);
    if (spawnSync('podman', ['exec', 'migace-control-plane', 'crictl', 'inspecti', '-q', `docker.io/library/postgres:${installation.postgresql}`]).status !== 0) { await must(path.join(GROUND, 'cluster.sh'), ['load', `docker.io/library/postgres:${installation.postgresql}`]); }
    await installation.reference.up();
    try { bad += await play(installation, folder); } finally { await installation.reference.down(); }
}
console.log(bad === 0 ? 'every installation holds' : `${bad} things are broken`);
process.exitCode = bad > 0 ? 1 : 0;
