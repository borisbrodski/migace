// hung-on-a-renamed-column.mjs — what an administrator has hung on a column, before a release renames it in two phases.
//
//   RELEASES=<tree>/releases node hung-on-a-renamed-column.mjs
//
// 2.0.0 renames book.author to written_by. Each case hangs one thing on book.author, runs start and finish, and asks
// whether the thing is there on the new column. The last column says what "alter table … rename column" of PostgreSQL does.
import { Server, migrate } from '../search/play.mjs';
import { said } from '../tree/checks.mjs';

const CASES = [
    { name: 'a right on the column', sql: 'grant select (id, author) on book to reporting', there: "select has_column_privilege('reporting', 'book', attname, 'select') from pg_attribute where attrelid = 'book'::regclass and attname in ('author', 'written_by') order by attname desc limit 1" },
    { name: 'a right to change the column', sql: 'grant update (author) on book to reporting', there: "select has_column_privilege('reporting', 'book', attname, 'update') from pg_attribute where attrelid = 'book'::regclass and attname in ('author', 'written_by') order by attname desc limit 1" },
    { name: 'an index', sql: 'create index own_author on book (author)', there: "select to_regclass('own_author') is not null" },
    { name: 'an index with a condition', sql: "create index own_partial on book (id) where author <> ''", there: "select to_regclass('own_partial') is not null" },
    { name: 'extended statistics', sql: 'create statistics own_stat on author, title from book', there: "select exists (select 1 from pg_statistic_ext where stxname = 'own_stat')" },
    { name: 'a statistics target', sql: 'alter table book alter column author set statistics 1000', there: "select coalesce(attstattarget, -1) = 1000 from pg_attribute where attrelid = 'book'::regclass and attname in ('author', 'written_by') order by attname desc limit 1" },
    { name: 'a policy for rows', sql: "create policy own_policy on book for select to reporting using (author <> 'secret')", there: "select exists (select 1 from pg_policy where polname = 'own_policy')" },
    { name: 'a trigger on the column', sql: "create function own_f() returns trigger language plpgsql as $$ begin return new; end $$; create trigger own_t before update of author on book for each row execute function own_f()", there: "select exists (select 1 from pg_trigger where tgname = 'own_t')" },
    { name: 'a generated column', sql: 'alter table book add column own_upper text generated always as (upper(author)) stored', there: "select exists (select 1 from pg_attribute where attrelid = 'book'::regclass and attname = 'own_upper' and not attisdropped)" },
    { name: 'a check', sql: "alter table book add constraint own_check check (length(author) < 190)", there: "select exists (select 1 from pg_constraint where conname = 'own_check')" },
    { name: 'a view', sql: 'create view own_view as select id, author from book', there: "select to_regclass('own_view') is not null" },
    { name: 'a materialized view', sql: 'create materialized view own_mat as select id, author from book', there: "select to_regclass('own_mat') is not null" },
];
const words = out => said(out).split('\n').filter(line => /FAILED|ERROR|own_|reporting|warn|taken|goes|gone/i.test(line) && !/will change/.test(line)).slice(0, 4).join(' / ').slice(0, 600);
const server = new Server(Number(process.env.POSTGRESQL ?? 18), `hung-${process.pid}`);
await server.up();
try {
    await server.sql('postgres', 'create role reporting login');
    for (const [i, one] of CASES.entries()) {
        const database = `h${i}`, plain = `p${i}`;
        for (const each of [database, plain]) {
            await server.sql('postgres', `create database ${each}`);
            await migrate(server, each, { upgrade: '1.1.0', install: true });
            await server.sql(each, `insert into book (id, title, author, price_cents, stock) values (1, 't', 'a', 1, 1); ${one.sql}`);
        }
        const renamed = await server.psql(plain, 'alter table book rename column author to written_by'), kept = renamed.code === 0 ? await server.sql(plain, one.there) : 'refused';
        const start = await migrate(server, database, { upgrade: '2.0.0', phase: 'start' });
        const between = await server.sql(database, one.there);
        const finish = start.code === 0 ? await migrate(server, database, { upgrade: '2.0.0', phase: 'finish' }) : { code: '-', out: '' };
        const after = await server.sql(database, one.there);
        console.log(`${one.name}: start ${start.code}, finish ${finish.code}; there between the phases: ${between}, at the end: ${after}; after the rename of PostgreSQL: ${kept}`);
        for (const [phase, run] of [['start', start], ['finish', finish]]) { if (words(run.out)) { console.log(`    ${phase}: ${words(run.out)}`); } }
    }
} finally { await server.down(); }
