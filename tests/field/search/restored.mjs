// restored.mjs — "The ledger travels with the database. A backup that you restore elsewhere still knows its own history."
//
//   RELEASES=<tree>/releases RUNNER=<migace-runner> node restored.mjs [case…]      FROM_PG=15 TO_PG=18
//
// A database in one of several states, also awkward ones, is dumped with pg_dump and restored on another server of a later
// PostgreSQL, under another name and for another owner, who is no superuser. There the start checks have to answer as
// at home, and the upgrade goes on where it stood: at its end the schema is that of a fresh install, the rows are
// those of the database at home that went on in the same way, and the ledger still has the runs from before.
import { Server, catalog, checksums, ledger, leftovers, migrate, run, scriptOf } from './play.mjs';
import { difference, said } from '../tree/checks.mjs';

const only = process.argv.slice(2), ENGINE = process.env.ENGINE ?? 'podman';
const [home, away] = [new Server(Number(process.env.FROM_PG ?? 15), `home-${process.pid}`), new Server(Number(process.env.TO_PG ?? 18), `away-${process.pid}`)];
/** Rows for the columns that the release at home has. */
async function fill(database) {
    const has = async (table, column) => await home.sql(database, `select count(*) from information_schema.columns where table_schema = 'public' and table_name = '${table}' and column_name = '${column}'`) === '1';
    const author = await has('book', 'author') ? 'author' : 'written_by', day = await has('orders', 'ship_by');
    await home.sql(database, `insert into customer (id, name, email, created_at, loyalty_level) select g, 'Customer ' || g, case when g % 3 > 0 then g || '@example.org' end, timestamp '2026-01-01', 'GOLD' from generate_series(1, 300) g;
        insert into book (id, title, ${author}, price_cents, stock) select g, 'Book ' || g, 'Author ' || g, g, g from generate_series(1, 200) g;
        insert into orders (id, customer_id, status, created_at, total_cents, status_id${day ? ', ship_by' : ''}) select g, 1 + g % 300, 'OPEN', timestamp '2026-02-01', 0, 1${day ? ", case when g % 2 = 0 then date '2026-03-01' end" : ''} from generate_series(1, 400) g`);
}
/** at: installed; steps: what happened at home; then: how it goes on; serving: the releases that may start between. */
const CASES = {
    'finished': { at: '1.1.0', steps: [], then: [['2.0.0', 'start'], ['2.0.0', 'finish']], serving: ['1.1.0'] },
    'finished, one full run': { at: '1.0.0', steps: [], then: [['2.3.0', 'all']], serving: ['1.0.0'] },
    'between the phases': { at: '1.1.0', steps: [['2.0.0', 'start']], then: [['2.0.0', 'finish']], serving: ['1.1.0', '2.0.0'] },
    'between the phases, twice renamed': { at: '2.1.0', steps: [['3.0.0', 'start']], then: [['3.0.0', 'finish'], ['3.1.0', 'start'], ['3.1.0', 'finish']], serving: ['2.1.0', '3.0.0'] },
    'a part failed in start': { at: '1.1.0', before: 'alter table orders add column currency integer', steps: [['2.0.0', 'start', 'fails']], repair: 'alter table orders drop column currency', then: [['2.0.0', 'all']], serving: ['1.1.0'] },
    'a run cut in start': { at: '1.1.0', steps: [['2.0.0', 'start', 'cut']], then: [['2.0.0', 'start'], ['2.0.0', 'finish']], serving: ['1.1.0'] },
    'a run cut in finish': { at: '1.1.0', steps: [['2.0.0', 'start'], ['2.0.0', 'finish', 'cut']], then: [['2.0.0', 'finish']], serving: ['2.0.0'] },
    'several upgrades behind it': { at: '1.0.0', steps: [['1.1.0', 'start'], ['1.1.0', 'finish'], ['2.0.0', 'all'], ['2.2.0', 'start'], ['2.2.0', 'finish']], then: [['2.3.0', 'start'], ['2.3.0', 'finish'], ['3.2.0', 'all']], serving: ['2.2.0'] },
};
/** An end in the middle that is the same every time: a lock on a table at which the run waits, and there its session is ended. */
async function cut(server, database, release, phase) {
    const table = phase === 'start' ? 'orders' : 'book';
    const holder = server.psql(database, `begin; lock table ${table} in access share mode; select pg_sleep(30)`);
    for (let i = 0; i < 100 && await server.sql(database, `select count(*) from pg_locks where relation = '${table}'::regclass and mode = 'AccessShareLock' and granted`) === '0'; i++) { await new Promise(resolve => setTimeout(resolve, 50)); }
    const going = migrate(server, database, { upgrade: release, phase });
    let waits = '0';
    for (let i = 0; i < 200 && waits === '0'; i++) { await new Promise(resolve => setTimeout(resolve, 50)); waits = await server.sql(database, "select count(*) from pg_stat_activity where application_name like 'migace-%' and wait_event_type = 'Lock' and datname = current_database()"); }
    await server.sql(database, "select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()");
    const answer = await going; await holder;
    if (waits === '0') { throw new Error(`the run of ${release} did not wait at ${table}`); }
    return answer;
}
/** The start check, asked by the user who owns the database. */
const starts = async (server, database, release, user) => (await run(process.env.RUNNER, ['check', '--url', server.url(database), '--user', user, scriptOf(release)], { env: { MIGACE_PASSWORD: server.password } })).code === 0;
const RELEASES = ['1.0.0', '1.1.0', '1.2.0', '2.0.0', '2.1.0', '2.2.0', '3.0.0'];

let bad = 0, number = 0;
await Promise.all([home.up(), away.up()]);
try {
    await away.sql('postgres', `create role shop_owner login password '${away.password}' nosuperuser`);
    for (const [name, one] of Object.entries(CASES).filter(([name]) => only.length === 0 || only.includes(name))) {
        const database = `r${number++}`, elsewhere = `elsewhere_${number}`, wrong = [];
        await home.sql('postgres', `create database ${database}`);
        const install = await migrate(home, database, { upgrade: one.at, install: true });
        if (install.code !== 0) { throw new Error(install.out); }
        await fill(database);
        if (one.before) { await home.sql(database, one.before); }
        for (const [release, phase, how] of one.steps) {
            const answer = how === 'cut' ? await cut(home, database, release, phase) : await migrate(home, database, { upgrade: release, phase });
            if ((answer.code !== 0) !== Boolean(how)) { throw new Error(`${name}: ${phase} ${release} ended with ${answer.code}: ${answer.out.slice(-600)}`); }
        }
        // The backup, and its way to the other server.
        const before = await ledger(home, database);
        await away.sql('postgres', `create database ${elsewhere} owner shop_owner`);
        const moved = await run('bash', ['-c', `set -o pipefail; ${ENGINE} exec ${home.box} pg_dump -U postgres -Fc ${database} | ${ENGINE} exec -i ${away.box} pg_restore -U postgres --no-owner --role=shop_owner --exit-on-error -d ${elsewhere}`]);
        if (moved.code !== 0) { throw new Error(`${name}: the backup cannot be restored: ${moved.out.slice(-800)}`); }
        const sides = [[home, database, 'postgres'], [away, elsewhere, 'shop_owner']];
        for (const release of RELEASES) {
            const [here, there] = [await starts(home, database, release, 'postgres'), await starts(away, elsewhere, release, 'shop_owner')];
            if (here !== there || here !== one.serving.includes(release)) { wrong.push(`${release} may start at home: ${here}, restored: ${there}, by the manual: ${one.serving.includes(release)}`); }
        }
        const said_ = await Promise.all(sides.map(async ([server, where, user]) => said((await migrate(server, where, { upgrade: one.then[0][0], phase: one.then[0][1], dry: true, user })).out).split('\n').slice(1).join('\n')));
        if (said_[0] !== said_[1]) { wrong.push(`the dry run says something else: ${difference(said_[1].split('\n'), said_[0].split('\n')).slice(0, 4).join(' | ')}`); }
        // Both go on in the same way.
        for (const [server, where, user] of sides) {
            if (one.repair) { await server.sql(where, one.repair); }
            for (const [release, phase] of one.then) {
                const answer = await migrate(server, where, { upgrade: release, phase, user });
                if (answer.code !== 0) { wrong.push(`${user}: ${phase} ${release} ended with ${answer.code}: ${said(answer.out).split('\n').slice(-3).join(' / ').slice(0, 500)}`); break; }
            }
        }
        const last = one.then.at(-1)[0], after = await ledger(away, elsewhere);
        wrong.push(...difference(await catalog(away, elsewhere), await away.reference(last)).map(line => `the schema: ${line}`));
        if (JSON.stringify(await checksums(home, database)) !== JSON.stringify(await checksums(away, elsewhere))) { wrong.push('the rows are others than at home'); }
        if (JSON.stringify(after.runs.slice(0, before.runs.length - (one.steps.some(each => each[2] === 'cut') ? 1 : 0))) !== JSON.stringify(before.runs.slice(0, before.runs.length - (one.steps.some(each => each[2] === 'cut') ? 1 : 0)))) { wrong.push('the runs from before are not there as they were'); }
        const strange = await away.sql(elsewhere, "select string_agg(c.relname, ', ') from pg_class c join pg_roles r on r.oid = c.relowner where c.relnamespace = 'public'::regnamespace and r.rolname <> 'shop_owner'");
        if (strange) { wrong.push(`not of the owner: ${strange}`); }
        wrong.push(...(await leftovers(away, elsewhere)).filter(each => each.kind !== 'session').map(each => `left: ${each.kind} ${each.name}`));
        if (wrong.length > 0) { bad++; }
        console.log(`${wrong.length === 0 ? 'ok    ' : 'BROKEN'} ${name}: ${before.runs.length} runs came along, ${after.runs.length} at the end, now at ${after.meta.release}`);
        wrong.slice(0, 8).forEach(line => console.log(`       ${line.slice(0, 600)}`));
    }
} finally { await home.down(); await away.down(); }
console.log(`PostgreSQL ${home.version} to ${away.version}: ${bad} of ${number} broken`);
process.exitCode = bad > 0 ? 1 : 0;
