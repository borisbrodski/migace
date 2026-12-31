// the-connection.mjs — "The connection goes back to your pool as it came: with its own search path and settings, and
// without a lock. This holds after a failed run too." (Running migrations). Library.java looks before and after.
//
//   RELEASES=<tree>/releases RUNNER=<migace-runner> node the-connection.mjs [case…]
//
// Each case is played with a plain connection and with one that has unusual settings ("odd"), as an application may
// have; after a case that ends well, the schema, the rows and the ledger's state must not depend on those settings.
import { Server, catalog, checksums, migrate, ledger } from './play.mjs';
import { difference, said } from '../tree/checks.mjs';

const only = process.argv.slice(2), server = new Server(Number(process.env.POSTGRESQL ?? 18), `connection-${process.pid}`);
const CASES = [
    { name: 'install', from: null, to: '2.0.0', options: ['install'] },
    { name: 'install, not allowed', from: null, to: '2.0.0', fails: true },
    { name: 'full run', from: '1.1.0', to: '2.0.0' },
    { name: 'full run, long', from: '1.0.0', to: '2.3.0' },
    { name: 'full run, archive', from: '3.2.0', to: '3.4.0' },
    { name: 'start', from: '1.1.0', to: '2.0.0', phase: 'start' },
    { name: 'finish', from: '1.1.0', started: '2.0.0', to: '2.0.0', phase: 'finish' },
    { name: 'finish, vetoed', from: '1.1.0', started: '2.0.0', to: '2.0.0', phase: 'finish', options: ['veto'], fails: true },
    { name: 'nothing to do', from: '2.0.0', to: '2.0.0' },
    { name: 'older script', from: '2.0.0', to: '1.1.0', fails: true },
    { name: 'older script, still allowed', from: '1.1.0', started: '2.0.0', to: '1.1.0' },
    { name: 'a part fails', from: '2.1.0', to: '2.2.0', before: "insert into book (id, title, author, price_cents, stock) values (1, '', 'x', 1, 1)", fails: true },
    { name: 'a part fails in start', from: '1.1.0', to: '2.0.0', phase: 'start', before: 'alter table orders add column currency integer', fails: true },
    { name: 'a lock that is not given', from: '1.1.0', to: '2.0.0', phase: 'start', hold: 'lock table book in access share mode', options: [], params: true, fails: true, limit: true },
    { name: 'another run goes on', from: '1.1.0', to: '2.0.0', options: ['patience=2'], hold: "select pg_advisory_lock(l.key) from (select 1 as key) l", fails: true, runLock: true },
];
let bad = 0;
await server.up();
try {
    for (const one of CASES.filter(each => only.length === 0 || only.includes(each.name))) {
        const left = {};
        for (const mode of ['plain', 'odd']) {
            const database = `c${CASES.indexOf(one)}_${mode}`, wrong = [];
            await server.sql('postgres', `create database ${database}`); await server.sql(database, 'create schema elsewhere; create table elsewhere.book (id int)');
            if (one.from) { const install = await migrate(server, database, { upgrade: one.from, install: true }); if (install.code !== 0) { throw new Error(install.out); } }
            if (one.started) { const start = await migrate(server, database, { upgrade: one.started, phase: 'start' }); if (start.code !== 0) { throw new Error(start.out); } }
            if (one.before) { await server.sql(database, one.before.replace('author', await server.sql(database, "select case when exists (select 1 from information_schema.columns where table_name = 'book' and column_name = 'author' and table_schema = 'public') then 'author' else 'written_by' end"))); }
            // Something that stands in the way for the whole call: a report, or a run that holds the lock of a run.
            let holder;
            if (one.runLock) { holder = server.psql(database, `begin; lock table mig_run in access exclusive mode; select pg_sleep(12);`); setTimeout(() => undefined, 0); await new Promise(resolve => setTimeout(resolve, 700)); }
            const other = one.runLock ? migrate(server, database, { upgrade: one.to, params: { lock_timeout: '30s' } }) : undefined;
            if (one.runLock) { await new Promise(resolve => setTimeout(resolve, 2500)); }
            if (one.limit) { holder = server.psql(database, `begin; ${one.hold}; select pg_sleep(9);`); await new Promise(resolve => setTimeout(resolve, 700)); }
            const run = await migrate(server, database, { upgrade: one.to, by: 'library', phase: one.phase ?? 'all', options: ['keep', ...(mode === 'odd' ? ['odd'] : []), ...(one.limit ? ['attempts=2'] : []), ...one.options ?? []] });
            await holder; await other;
            const changed = run.out.split('\n').filter(line => line.startsWith('CHANGED')), thrown = run.out.split('\n').find(line => line.startsWith('THROWN')) ?? '';
            if (!/LOOKED at \d{2,}/.test(run.out)) { wrong.push(`it was not looked at: ${said(run.out).slice(-500)}`); }
            if ((run.code !== 0) !== (one.fails ?? false)) { wrong.push(`the call ${run.code === 0 ? 'ended well' : 'failed'}: ${thrown.slice(0, 400)}`); }
            wrong.push(...changed);
            left[mode] = { schema: await catalog(server, database), rows: JSON.stringify(await checksums(server, database)), parts: one.from || run.code === 0 ? (await ledger(server, database)).parts.map(each => `${each.snippet_name} ${each.part} ${each.step} ${each.state} ${each.rows_changed} ${each.error_code}`).sort() : [] };
            if (mode === 'odd') {
                wrong.push(...difference(left.odd.schema, left.plain.schema), ...difference(left.odd.parts, left.plain.parts).map(line => `ledger: ${line}`));
                if (left.odd.rows !== left.plain.rows) { wrong.push('the rows are others than with the plain connection'); }
            }
            if (wrong.length > 0) { bad++; }
            console.log(`${wrong.length === 0 ? 'ok    ' : 'BROKEN'} ${one.name}, ${mode}${thrown ? `: ${thrown.slice(7, 150)}` : ''}`);
            wrong.slice(0, 10).forEach(line => console.log(`       ${line.slice(0, 300)}`));
        }
    }
} finally { await server.down(); }
console.log(`${bad} of the plays broken`);
process.exitCode = bad > 0 ? 1 : 0;
