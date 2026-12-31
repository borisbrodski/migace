// decided-once.mjs — "A condition is decided once", with every program and every way to ask (M7.28, AC-08 to AC-10).
//
//   RELEASES=<folder of build.sh>/plain RUNNER=<migace-runner> node decided-once.mjs     the same with .../ha: in two phases
//
// 9.0.0 has three parts with conditions: raise (a stock below zero), tell (raise ran) and close (a price of zero; in
// "ha" of the phase finish). Each play: the shop is at the release before, the conditions are false, 9.0.0 runs and
// leaves the parts out; then the rows change, so that the conditions are true. SHOW=1 prints what the programs said.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Server, leftovers, migrate, run, scriptOf } from '../search/play.mjs';
import { said, startCheck } from '../tree/checks.mjs';

const { RUNNER, RELEASES, JAVA_HOME } = process.env, HA = fs.existsSync(path.join(RELEASES, '8.0.0')), BEFORE = HA ? '8.0.0' : '1.2.1';
const server = new Server(Number(process.env.POSTGRESQL ?? 18), `decided-${process.pid}`);
const env = () => ({ MIGACE_PASSWORD: server.password, JAVA_TOOL_OPTIONS: '-Xmx128m' });
const words = answer => said(answer.out).split('\n').filter(line => !/will change the database|would change the database/.test(line)).join('\n');

const runner = (database, command, ...more) => run(RUNNER, [command, ...more, '--url', server.url(database), '--user', 'postgres', scriptOf('9.0.0')], { env: env() });
/** The programs, each as somebody would type it. */
const PROGRAMS = {
    runner: (database, phase, again) => runner(database, phase === 'all' ? 'migrate' : phase, '--yes', ...(again ? ['--decide-again'] : [])),
    psql: (database, phase, again) => migrate(server, database, { upgrade: '9.0.0', phase, by: 'psql', params: again ? { decide_again: 'yes' } : {} }),
    library: (database, phase, again) => run(path.join(JAVA_HOME, 'bin/java'), ['-cp', path.join(path.dirname(RUNNER), '../lib/*'), path.join(import.meta.dirname, '../search/Library.java'), server.url(database), 'postgres', scriptOf('9.0.0'), again && phase === 'all' ? 'again' : phase], { env: env() }),
};
/** The three ways to ask what a run would do; each gives the parts that would run. */
const ASKS = {
    'status': database => runner(database, 'status'),
    'dry run of the runner': (database, phase, again) => runner(database, phase === 'all' ? 'migrate' : phase, '--dry-run', ...(again ? ['--decide-again'] : [])),
    'dry run with psql': (database, phase, again) => migrate(server, database, { upgrade: '9.0.0', phase, by: 'psql', dry: true, params: again ? { decide_again: 'yes' } : {} }),
};
const wouldRun = out => [...new Set([...out.matchAll(/late-repair, part (\w+): would (?:run|be tried)/g)].map(each => each[1]))].sort();
const rows = async database => (await server.sql(database, "select (select count(*) from book where stock < 0)||' below, '||(select count(*) from book where author = 'repaired')||' told, '||(select count(*) from book where price_cents = 0)||' free'"));
const parts = async database => Object.fromEntries((await server.json(database, "select distinct on (part) part, state from mig_part_run where snippet_name like '%late-repair' order by part, id desc")).map(each => [each.part, each.state]));

let number = 0, bad = 0;
async function shop() {
    const database = `d${++number}`;
    await server.sql('postgres', `create database ${database}`);
    const ok = async answer => { const { code, out } = await answer; if (code !== 0) { throw new Error(out.slice(-900)); } };
    await ok(migrate(server, database, { upgrade: BEFORE, install: true }));
    await server.sql(database, "insert into book (id, title, author, price_cents, stock) select g, 'Book ' || g, 'Author ' || g, 100, 5 from generate_series(1, 20) g");
    for (const phase of HA ? ['start', 'finish'] : ['all']) { await ok(migrate(server, database, { upgrade: '9.0.0', phase })); }
    return database;
}
const becomeTrue = database => server.sql(database, 'update book set stock = -1 where id in (3, 4); update book set price_cents = 0 where id = 5');
async function play(name, act) {
    const wrong = [], expect = (what, is, wanted) => { if (JSON.stringify(is) !== JSON.stringify(wanted)) { wrong.push(`${what}: ${JSON.stringify(is)}, expected ${JSON.stringify(wanted)}`); } };
    try { await act(await shop(), expect); } catch (error) { wrong.push(`the play stopped: ${error.message.slice(0, 700)}`); }
    if (wrong.length > 0) { bad++; }
    console.log(`${wrong.length === 0 ? 'ok    ' : 'BROKEN'} ${name}`); wrong.forEach(each => console.log(`       ${each.slice(0, 900)}`));
}
const show = answer => { if (process.env.SHOW) { console.log(words(answer).replace(/^/gm, '          ')); } };
const starts = async (database, expect, when) => { const answer = await startCheck(server, database, '9.0.0'); expect(`the application starts ${when}`, answer.ok ? 'yes' : answer.words, 'yes'); };
const LEFT = { close: 'skipped', raise: 'skipped', tell: 'skipped' }, DIRTY = '2 below, 0 told, 1 free';
/** What a run with the word does in each phase: the parts of the other one stay as they are. */
const phases = HA ? ['all', 'start', 'finish'] : ['all'];
const DUE = { all: ['close', 'raise'], start: ['raise'], finish: ['close'] };
const DONE = {
    all: ['0 below, 1 told, 0 free', { close: 'done', raise: 'done', tell: 'done' }], start: ['0 below, 1 told, 1 free', { close: 'skipped', raise: 'done', tell: 'done' }], finish: ['2 below, 0 told, 0 free', { close: 'done', raise: 'skipped', tell: 'skipped' }],
};

await server.up();
try {
    for (const phase of phases) {
        for (const [by, program] of Object.entries(PROGRAMS)) {
            await play(`${phase} by ${by}, the same script again: nothing is asked`, async (database, expect) => {
                await becomeTrue(database);
                for (const [ask, question] of Object.entries(ASKS)) { const answer = await question(database, phase, false); show(answer); expect(`${ask}, the code`, answer.code, 0); expect(`${ask}, would run`, wouldRun(answer.out), []); if (ask !== 'dry run of the runner' || phase === 'all') { const name = phase === 'finish' ? 'close' : 'raise'; expect(`${ask} names ${name} with the day`, new RegExp(`${name}.*decided on \\d{4}-\\d\\d-\\d\\d`).test(answer.out), true); } }
                const answer = await program(database, phase, false); show(answer);
                expect('the code', answer.code, 0); expect('the rows', await rows(database), DIRTY); expect('the parts', await parts(database), LEFT);
                await starts(database, expect, 'afterwards');
            });
            if (by === 'library' && phase !== 'all') { continue; }   // the library has the word for a whole run only
            await play(`${phase} by ${by}, with the word: what has become true runs, and a dry run says it before`, async (database, expect) => {
                await becomeTrue(database);
                for (const ask of ['dry run of the runner', 'dry run with psql']) { const answer = await ASKS[ask](database, phase, true); show(answer); expect(`${ask}, would run`, wouldRun(answer.out).filter(each => each !== 'tell'), DUE[phase]); }
                expect('after the dry runs', await rows(database), DIRTY);
                const answer = await program(database, phase, true); show(answer);
                expect('the code', answer.code, 0); expect('the rows', await rows(database), DONE[phase][0]); expect('the parts', await parts(database), DONE[phase][1]);
                await starts(database, expect, 'afterwards');
                expect('left behind', (await leftovers(server, database)).filter(each => each.kind !== 'session'), []);
                await becomeTrue(database); const dirty = await rows(database);
                await program(database, phase, true); expect('a part that ran is done for good', await rows(database), phase === 'all' ? dirty : dirty);
            });
            await play(`${phase} by ${by}, with the word, and nothing has become true`, async (database, expect) => {
                const answer = await program(database, phase, true); show(answer);
                expect('the code', answer.code, 0); expect('the parts', await parts(database), LEFT); await starts(database, expect, 'afterwards');
            });
            await play(`${phase} by ${by}, with the word, and the part fails: repaired, the same script brings it to its end`, async (database, expect) => {
                await becomeTrue(database);
                await server.sql(database, "alter table book add constraint own_rule check (stock <> 0 and price_cents <> 1) not valid");
                const answer = await program(database, phase, true); show(answer);
                expect('the run fails', answer.code !== 0, true); expect('the rows', await rows(database), DIRTY);
                console.log(`          after the failure the application says: ${(await startCheck(server, database, '9.0.0')).words.slice(0, 260) || 'it starts'}`);
                await server.sql(database, 'alter table book drop constraint own_rule');
                const again = await program(database, phase, false); show(again);
                expect('the same script without the word goes on', again.code === 0 ? 0 : words(again).slice(-500), 0);
                const { raise, close } = await parts(database); expect('the part that failed ran', phase === 'finish' ? close : raise, 'done');
                await starts(database, expect, 'after the repair');
            });
        }
    }
    await play('the next release decides again', async (database, expect) => {
        await becomeTrue(database);
        for (const phase of HA ? ['start', 'finish'] : ['all']) { const answer = await migrate(server, database, { upgrade: '9.1.0', phase }); show(answer); expect(`the code of ${phase}`, answer.code, 0); }
        expect('the rows', await rows(database), DONE.all[0]); expect('the parts', await parts(database), DONE.all[1]);
    });
    await play('another value than yes and no stops the run', async (database, expect) => {
        const answer = await migrate(server, database, { upgrade: '9.0.0', by: 'psql', params: { decide_again: 'maybe' } });
        expect('the code', answer.code !== 0, true); expect('the words', /decide_again is "maybe"/.test(answer.out), true);
        await starts(database, expect, 'afterwards');
    });
} finally { await server.down(); }
console.log(`PostgreSQL ${server.version}, ${HA ? 'with phases' : 'plain'}: ${bad} of ${number} broken`);
process.exitCode = bad > 0 ? 1 : 0;
