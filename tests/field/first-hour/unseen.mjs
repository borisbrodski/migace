// unseen.mjs — statements in schema/ that a release adds, and whether the proof of a project says that a database of before lacks them.
//
//   node unseen.mjs [word of a name]
//
// A project of three tables gets its baseline and its release. Then one statement comes into schema/ and nothing else, as if the developer
// forgot the snippet. "mig test" has to fail, or to name the object in a line "not compared". "silent" is: Proven, and no word.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';

const MIG = process.env.MIG ?? path.resolve(import.meta.dirname, '../../../cli/bin/mig.mjs'), base = `
create sequence book_seq start with 1 increment by 50;
create table author (id bigint not null, name varchar(100) not null, primary key (id));
create table book (id bigint not null, title varchar(200) not null, price integer, author_id bigint, primary key (id), constraint fk_a foreign key (author_id) references author);
create table log (id bigint not null, at timestamp not null, what text, primary key (id, at));
create view v_book as select id, title from book;
create function f_trim(t text) returns text language sql immutable as $$ select trim(t) $$;
`;
const CASES = {
    'a column (control)': 'alter table book add column pages integer',
    'an implicit cast': "create type cover as enum ('HARD'); create cast (varchar as cover) with inout as implicit",
    'a table in another schema': 'create schema audit; create table audit.change (id bigint not null, primary key (id))',
    'a view in another schema': 'create schema audit; create view audit.v as select 1 as one',
    'an index in another schema': 'create schema audit; create table audit.t (id bigint); create index ix_t on audit.t (id)',
    'row level security': 'alter table book enable row level security',
    'a policy': 'alter table book enable row level security; create policy p_own on book using (price > 0)',
    'a rule': 'create rule r_no_delete as on delete to book do instead nothing',
    'extended statistics': 'create statistics st_book (dependencies) on title, price from book',
    'a statistics target': 'alter table book alter column title set statistics 1000',
    'a storage mode': 'alter table log alter column what set storage external',
    'an unlogged table': 'alter table log set unlogged',
    'replica identity': 'alter table log replica identity full',
    'a clustered index': 'alter table book cluster on book_pkey',
    'inheritance': 'create table old_book () inherits (book)',
    'a partitioned table': 'create table sale (id bigint, day date) partition by range (day); create table sale_2027 partition of sale for values from (\'2027-01-01\') to (\'2028-01-01\')',
    'a generated column': 'alter table book add column twice integer generated always as (price * 2) stored',
    'a default from a sequence': "alter table book alter column id set default nextval('book_seq')",
    'the owner of a sequence': 'alter sequence book_seq owned by book.id',
    'the cache of a sequence': 'alter sequence book_seq cache 20',
    'a sequence that cycles': 'alter sequence book_seq cycle',
    'the start of a sequence': 'create sequence s2 start with 1000',
    'a collation of a column': 'alter table author alter column name type varchar(100) collate "C"',
    'a deferrable key': 'alter table book drop constraint fk_a; alter table book add constraint fk_a foreign key (author_id) references author deferrable initially deferred',
    'on delete cascade': 'alter table book drop constraint fk_a; alter table book add constraint fk_a foreign key (author_id) references author on delete cascade',
    'an exclusion constraint': 'alter table book add constraint ex_t exclude using btree (title with =)',
    'a check that is not valid': 'alter table book add constraint ck_p check (price > 0) not valid',
    'nulls not distinct': 'create unique index ux on book (author_id) nulls not distinct',
    'an index with fillfactor': 'create index ix_f on book (title) with (fillfactor = 70)',
    'an index with an operator class': 'create index ix_o on book (title varchar_pattern_ops)',
    'an index with include': 'create index ix_i on book (title) include (price)',
    'a trigger that is off': 'create function f_t() returns trigger language plpgsql as $$ begin return new; end $$; create trigger tr before insert on book for each row execute function f_t(); alter table book disable trigger tr',
    'security barrier of a view': 'alter view v_book set (security_barrier = true)',
    'security invoker of a view': 'alter view v_book set (security_invoker = true)',
    'a default of a view': "alter view v_book alter column title set default 'x'",
    'security definer of a function': 'alter function f_trim(text) security definer',
    'cost of a function': 'alter function f_trim(text) cost 5000',
    'a setting of a function': "alter function f_trim(text) set work_mem = '64MB'",
    'a comment of a table': "comment on table book is 'what we sell'",
    'a comment of a view': "comment on view v_book is 'x'",
    'a comment of a function': "comment on function f_trim(text) is 'x'",
    'a comment of an index': "comment on index book_pkey is 'x'",
    'a comment of a constraint': "comment on constraint fk_a on book is 'x'",
    'a comment of a sequence': "comment on sequence book_seq is 'x'",
    'a grant': 'create role reporting; grant select on book to reporting',
    'an aggregate': 'create aggregate a_sum (integer) (sfunc = int4pl, stype = integer)',
    'an operator': 'create operator === (leftarg = text, rightarg = text, function = texteq)',
    'a domain': "create domain zip as varchar(10) check (value <> '')",
    'a composite type': 'create type address as (street text, city text)',
    'a row': "insert into author (id, name) values (1, 'nobody')",
    'a changed setting of the table': 'alter table book set (autovacuum_vacuum_scale_factor = 0.01)',
    'an event trigger': "create function f_e() returns event_trigger language plpgsql as $$ begin end $$; create event trigger et on ddl_command_end execute function f_e()",
    'a publication': 'create publication pub for table book',
};
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'unseen-')), word = process.argv[2] ?? '', count = {};
const mig = (home, ...args) => { const said = spawnSync(process.execPath, [MIG, ...args], { cwd: home, encoding: 'utf8' }); return { code: said.status, out: said.stdout + said.stderr }; };
const start = path.join(root, 'start'); fs.mkdirSync(path.join(start, 'schema'), { recursive: true }); fs.mkdirSync(path.join(start, 'migrations'));
fs.writeFileSync(path.join(start, 'migace.yaml'), 'dialects: [postgresql]\n'); fs.writeFileSync(path.join(start, 'schema/101.sql'), base);
for (const args of [['baseline', '1.0.0', '--no-llm'], ['release', '1.0.0']]) { const said = mig(start, ...args); if (said.code !== 0) { throw new Error(said.out); } }
for (const [name, sql] of Object.entries(CASES).filter(([name]) => name.includes(word))) {
    const home = path.join(root, 'case'); fs.rmSync(home, { recursive: true, force: true }); fs.cpSync(start, home, { recursive: true });
    fs.appendFileSync(path.join(home, 'schema/101.sql'), `${sql};\n`);
    const { code, out } = mig(home, 'test'), line = out.split('\n').find(each => /not compared:/i.test(each)) ?? out.split('\n').find(each => /^\s+(missing|extra|different|only)|\berror\b|ERROR/i.test(each) && !/warning/.test(each)) ?? '';
    const result = code !== 0 ? (/refused|ERROR|error:/.test(out) && !/differ/.test(out) ? 'refused' : 'seen') : /not compared:/i.test(out) ? 'named' : 'silent';
    count[result] = (count[result] ?? 0) + 1; console.log(`${result.padEnd(8)}${name.padEnd(36)}${result === 'silent' ? '' : line.trim().slice(0, 170)}`);
}
console.log(JSON.stringify(count)); fs.rmSync(root, { recursive: true, force: true });
