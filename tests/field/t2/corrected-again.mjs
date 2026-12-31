// corrected-again.mjs — findings of T2 and T6 that are corrected, each played from its scenario on the product of today.
//
//   RELEASES=<folder of conditions/build.sh>/plain RUNNER=<migace-runner> node corrected-again.mjs     POSTGRESQL=18
//
//   older     t2-older-script-takes-a-newer-database-back.md
//   replica   t6-check-does-not-name-the-replica.md
//   view      t2-admin-view-dropped-not-warned.md
//   index     t2-lock-timeout-error-does-not-name-holder.md
import * as fs from 'node:fs';
import * as path from 'node:path';
import { catalog, checksums, migrate, run, scriptOf } from '../search/play.mjs';
import { TwoServers } from '../tree/two-servers.mjs';
import { said, startCheck } from '../tree/checks.mjs';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms)), REPO = path.resolve(import.meta.dirname, '../../..');
const server = new TwoServers(Number(process.env.POSTGRESQL ?? 18), `again-${process.pid}`);
let bad = 0;
const tell = (name, checks) => { const wrong = Object.entries(checks).filter(([, right]) => !right).map(([what]) => what); if (wrong.length > 0) { bad++; } console.log(`${wrong.length === 0 ? 'ok    ' : 'BROKEN'} ${name}${wrong.length > 0 ? `: not so: ${wrong.join('; ')}` : `: ${Object.keys(checks).join('; ')}`}`); };
const show = answer => { if (process.env.SHOW) { console.log(said(answer.out).split('\n').slice(-8).map(line => `        ${line.slice(0, 400)}`).join('\n')); } return answer; };
const runner = async (command, database, release, ...more) => show(await run(process.env.RUNNER, [command, ...more, '--url', server.url(database), '--user', 'postgres', scriptOf(release)], { env: { MIGACE_PASSWORD: server.password } }));
const fresh = async (database, release) => { await server.sql('postgres', `create database ${database}`); const { code, out } = await migrate(server, database, { upgrade: release, install: true }); if (code !== 0) { throw new Error(out); } };

await server.up();
try {
    await fresh('older', '9.1.0');
    const state = async () => JSON.stringify([await catalog(server, 'older'), await checksums(server, 'older'), await server.sql('older', "select string_agg(key||value, ',' order by key) from mig_meta")]);
    const was = await state(), older = [await runner('migrate', 'older', '9.0.0', '--yes'), await runner('migrate', 'older', '9.0.0', '--dry-run'), show(await migrate(server, 'older', { upgrade: '9.0.0', by: 'psql' }))], status = await runner('status', 'older', '9.0.0');
    tell('older', { 'the older script is refused by the runner, in a dry run and by psql': older.every(each => each.code !== 0), 'and says that the database has been further': older.every(each => /newer|further|later one/.test(each.out)), 'status says it too': /newer|further|later one/.test(status.out), 'nothing has changed': was === await state(), 'the newer application starts': (await startCheck(server, 'older', '9.1.0')).ok });

    await fresh('behind', '1.2.1');
    await server.together();
    const replica = { box: server.replica, port: (await run('podman', ['port', server.replica, '5432'])).out.trim().split(':').pop() };
    const there = Object.create(server, { url: { value: name => `jdbc:postgresql://127.0.0.1:${replica.port}/${name}` } });
    await run('podman', ['exec', replica.box, 'psql', '-U', 'postgres', '-c', 'select pg_wal_replay_pause()']); await wait(300);
    const up = await runner('migrate', 'behind', '9.0.0', '--yes'), behind = await startCheck(there, 'behind', '9.0.0');
    if (process.env.SHOW) { console.log(`        ${behind.words.slice(0, 700)}`); }
    await run('podman', ['exec', replica.box, 'psql', '-U', 'postgres', '-c', 'select pg_wal_replay_resume()']);
    let caught; for (let i = 0; i < 40; i++) { caught = await startCheck(there, 'behind', '9.0.0'); if (caught.ok) { break; } await wait(250); }
    tell('replica', { 'the upgrade ran on the primary': up.code === 0, 'the check on the replica that is behind refuses and names a replica': !behind.ok && /replica/.test(behind.words), 'and passes when it has caught up': caught.ok });

    await server.sql('postgres', 'create database view'); await server.psql('view', fs.readFileSync(path.join(REPO, 'examples/bookshop/baselines/1.0.0/1.0.0.sql'), 'utf8'));
    await server.sql('view', "create view v_admin as select id, total_cents from orders; comment on view v_admin is 'do not drop'");
    const [ask, dry] = [await runner('status', 'view', '1.2.1'), await runner('migrate', 'view', '1.2.1', '--dry-run')], done = await runner('migrate', 'view', '1.2.1', '--yes');
    tell('view', { 'status names the view before': /v_admin/.test(ask.out), 'the dry run too': /v_admin/.test(dry.out), 'the run takes it away and says so at its end': done.code === 0 && /v_admin/.test(said(done.out).split('\n').slice(-3).join(' ')) });

    // An index that is built outside a transaction, while somebody has an old transaction open.
    await server.sql('postgres', 'create database index'); await server.psql('index', fs.readFileSync(path.join(REPO, 'examples/bookshop/baselines/1.0.0/1.0.0.sql'), 'utf8'));
    const file = process.env.INDEX_SCRIPT;
    if (file) {
        const holder = server.psql('index', "set application_name = 'the report'; begin isolation level repeatable read; select count(*) from book; select pg_sleep(20); commit"); await wait(700);
        const begun = Date.now(), built = show(await run(process.env.RUNNER, ['migrate', '--yes', '--url', server.url('index'), '--user', 'postgres', file], { env: { MIGACE_PASSWORD: server.password } }));
        await holder;
        tell(`index, ${Math.round((Date.now() - begun) / 1000)} s`, { 'the run waits longer than the five seconds of lock_timeout and goes through': built.code === 0 && built.ms > 12_000, 'it names who holds it up': /the report/.test(built.out), 'the index is valid': await server.sql('index', "select indisvalid from pg_index where indexrelid = to_regclass('ix_again')") === 't' });
    }
} finally { await server.down(); }
console.log(`${bad} broken`); process.exitCode = bad > 0 ? 1 : 0;
