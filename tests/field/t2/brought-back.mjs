// brought-back.mjs — a run takes away views and routines of an administrator: does the log bring back what was there?
//
//   RELEASES=<tree>/releases RUNNER=<migace-runner> node brought-back.mjs [name of a case …]
//
// Each case makes objects of an administrator on 1.1.0, keeps a dump, and upgrades to 2.0.0, which renames book.author and
// drops orders.ship_by. Then the statements of the log are run on a copy of the database as it was, without the objects:
// its dump has to be the one of before. A dry run has to name each object before.
import { Server, migrate } from '../search/play.mjs';
import { said } from '../tree/checks.mjs';

const CASES = {
    'a plain view': { sql: 'create view own as select id, author from book', gone: 'view own' },
    'with a comment, an owner and rights': { sql: "create view own as select id, author from book; comment on view own is 'it''s mine'; alter view own owner to keeper; grant select on own to reporting with grant option; grant select (id) on own to public", gone: 'view own' },
    'with comments on columns and a default': { sql: "create view own as select id, author from book; comment on column own.author is 'who wrote it'; alter view own alter column author set default 'nobody'", gone: 'view own' },
    'security_barrier, security_invoker, check option': { sql: "create view own with (security_barrier, security_invoker) as select id, author from book where author <> 'x' with cascaded check option", gone: 'view own' },
    'names that need quotes': { sql: 'create view "Own View" ("The Id", "select") as select id, author from book; grant select on "Own View" to "Odd Role"', gone: 'view "Own View"' },
    'a view on a view': { sql: 'create view own_1 as select id, author from book; create view own_2 as select author from own_1; grant select on own_2 to reporting', gone: 'view own_1, view own_2' },
    'a function with settings': { sql: "create function own(n int) returns text language sql stable strict security definer set search_path = public cost 7 begin atomic; select author from book where id = n; end; revoke all on function own(int) from public; grant execute on function own(int) to reporting; comment on function own(int) is 'mine'", gone: 'function own(integer)' },
    'a trigger instead of an insert': { sql: "create view own as select id, author from book; create function own_f() returns trigger language plpgsql as $$ begin return new; end $$; create trigger own_t instead of insert on own for each row execute function own_f()", gone: 'view own' },
    'a rule': { sql: 'create view own as select id, author from book; create rule own_r as on delete to own do instead nothing', gone: 'view own' },
    'a right given by another role': { sql: 'create view own as select id, author from book; grant select on own to keeper with grant option; set role keeper; grant select on own to reporting; reset role', gone: 'view own' },
    'the owner has no right': { sql: 'create view own as select id, author from book; revoke all on own from postgres', gone: 'view own' },
    'on a column that is dropped': { sql: 'create view own as select id, ship_by from orders; grant select on own to reporting', gone: 'view own' },
};
const wanted = process.argv.slice(2);
const server = new Server(Number(process.env.POSTGRESQL ?? 18), `back-${process.pid}`);
await server.up();
let bad = 0, number = 0;
const dump = async database => (await server.sql(database, `
    select 'relation '||c.oid::regclass||' '||c.relkind::text||' '||pg_get_userbyid(c.relowner)||' '||coalesce(c.reloptions::text, '')||' '||coalesce(obj_description(c.oid, 'pg_class'), '')||' '||pg_get_viewdef(c.oid) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
    union all select 'right on '||c.oid::regclass||' '||a.grantor::regrole||' '||(case a.grantee when 0 then 'public' else a.grantee::regrole::text end)||' '||a.privilege_type||a.is_grantable from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
    union all select 'column '||a.attrelid::regclass||'.'||a.attname||' '||format_type(a.atttypid, a.atttypmod)||' '||coalesce(col_description(a.attrelid, a.attnum), '')||' '||coalesce((select pg_get_expr(d.adbin, d.adrelid) from pg_attrdef d where d.adrelid = a.attrelid and d.adnum = a.attnum), '')||' '||coalesce(a.attacl::text, '') from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' and a.attnum > 0
    union all select 'routine '||p.oid::regprocedure||' '||pg_get_userbyid(p.proowner)||' '||coalesce(p.proacl::text, '')||' '||coalesce(obj_description(p.oid, 'pg_proc'), '')||' '||pg_get_functiondef(p.oid) from pg_proc p where p.pronamespace = 'public'::regnamespace
    union all select 'trigger '||pg_get_triggerdef(t.oid) from pg_trigger t where not t.tgisinternal
    union all select 'rule '||pg_get_ruledef(r.oid) from pg_rewrite r where r.rulename <> '_RETURN' and r.ev_class::regclass::text !~ '^pg_'
    order by 1`));
try {
    await server.sql('postgres', 'create role reporting; create role keeper; create role "Odd Role"');
    for (const [name, one] of Object.entries(CASES)) {
        if (wanted.length > 0 && !wanted.some(each => name.includes(each))) { continue; }
        const now = `b${number++}`, before = `${now}_before`, wrong = [];
        await server.sql('postgres', `create database ${now}`);
        await migrate(server, now, { upgrade: '1.1.0', install: true });
        await server.sql(now, `grant usage, create on schema public to keeper; ${one.sql}`);
        await server.sql('postgres', `create database ${before} template ${now}`);
        const right = await dump(before);
        const dry = await migrate(server, now, { upgrade: '2.0.0', dry: true });
        for (const each of one.gone.split(', ')) { if (!said(dry.out).split('\n').some(line => line.includes('would take away') && line.includes(each.replace(/^\w+ /, '').replaceAll('"', '')))) { wrong.push(`the dry run does not name ${each}`); } }
        const run = await migrate(server, now, { upgrade: '2.0.0' });
        if (run.code !== 0) { wrong.push(`the run: ${said(run.out).split('\n').filter(line => /ERROR|FAILED/.test(line)).join(' / ').slice(0, 400)}`); }
        const messages = (await server.json(now, "select message from mig_log where event in ('view dropped', 'routine dropped') order by id")).map(each => each.message);
        if (process.env.SHOW) { console.log(messages.join('\n---\n')); console.log(said(run.out).split('\n').filter(line => /[Tt]aken away|take/.test(line)).join('\n')); }
        // On the copy the objects go by hand, and the statements of the log come, in the order that the page gives.
        await server.sql(before, one.gone.split(', ').reverse().map(each => `drop ${each}`).join('; '));
        for (const message of messages) {
            const answer = await server.psql(before, message);
            if (answer.code !== 0) { wrong.push(`the log cannot be run: ${answer.out.trim().slice(0, 300)}`); }
        }
        const back = await dump(before);
        const lines = text => text.split('\n');
        wrong.push(...lines(right).filter(line => !lines(back).includes(line)).map(line => `not back: ${line.slice(0, 260)}`), ...lines(back).filter(line => !lines(right).includes(line)).map(line => `other than before: ${line.slice(0, 260)}`));
        if (wrong.length > 0) { bad++; }
        console.log(`${wrong.length === 0 ? 'ok    ' : 'BROKEN'} ${name}`);
        wrong.slice(0, 6).forEach(line => console.log(`       ${line}`));
    }
} finally { await server.down(); }
process.exitCode = bad > 0 ? 1 : 0;
