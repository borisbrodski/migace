// later-trigger-in-odd-places.mjs — since bd006598 start and finish of a rename look for a trigger that fires behind the one of MIG-Ace. One may be
// missed: on a partition alone, or on a partition that comes between the phases. One may stop the run without need: switched off, one that fires
// after the row, one for a statement. Every trigger writes customer.mail in small letters and is made by the host. Expected: refused, or right.
//   [V=18] MIG= RUNNER= node later-trigger-in-odd-places.mjs [part of a name]
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '';
const server = new Server(Number(process.env.V ?? 18), `oddp-${process.pid}`);
const plain = column => `create table customer (id bigint primary key, name varchar(40), ${column} varchar(60));\n`;
const parts = column => `create table customer (id bigint not null, name varchar(40), ${column} varchar(60), primary key (id)) partition by range (id);\ncreate table customer_1 partition of customer for values from (0) to (1000);\ncreate table customer_rest partition of customer default;\n`;
const fn = "create function small() returns trigger language plpgsql as $$ begin new.mail := lower(new.mail); return new; end $$;\ncreate function small_or_gone() returns trigger language plpgsql as $$ begin if tg_op = 'DELETE' then return old; end if; new.mail := lower(new.mail); return new; end $$;\ncreate function nothing() returns trigger language plpgsql as $$ begin return null; end $$;\n";
const before = (name, on, more = '') => `create trigger "${name}" before insert or update on ${on} for each row ${more}execute function small();\n`;
const deep = column => `create table customer (id bigint not null, name varchar(40), ${column} varchar(60), primary key (id)) partition by range (id);\ncreate table customer_1 partition of customer for values from (0) to (1000) partition by range (id);\ncreate table customer_1a partition of customer_1 for values from (0) to (500);\ncreate table customer_rest partition of customer default;\n`;
// changes: whether the trigger writes into the column at all. `harmless` ones should not stop a run.
const stories = {
    'partitioned, on the parent, sorts later': { table: parts, host: fn + before('~z', 'customer') },
    'partitioned, on one partition alone, sorts later': { table: parts, host: fn + before('~z', 'customer_1') },
    'partitioned, on one partition alone, sorts before': { table: parts, host: fn + before('a', 'customer_1'), harmless: true },
    'partitioned, a new partition between the phases, with a trigger of its own': { table: parts, host: fn, between: `create table customer_2 partition of customer for values from (2000) to (3000);\n${before('~z', 'customer_2')}` },
    'partitioned, a new partition between the phases': { table: parts, host: 'select 1', between: 'create table customer_2 partition of customer for values from (2000) to (3000)', harmless: true },
    'partitioned twice, on a partition of a partition': { table: deep, host: fn + before('~z', 'customer_1a') },
    'partitioned, on one partition, and switched off there': { table: parts, host: `${fn}${before('~z', 'customer_1')}alter table customer_1 disable trigger "~z"`, harmless: true },
    'partitioned, on the parent, switched off on the parent alone': { table: parts, host: `${fn}${before('~z', 'customer')}alter table only customer disable trigger "~z"` },
    'switched off, and on again between the phases': { host: `${fn}${before('~z', 'customer')}alter table customer disable trigger "~z"`, between: 'alter table customer enable trigger "~z"' },
    'enabled always': { host: `${fn}${before('~z', 'customer')}alter table customer enable always trigger "~z"` },
    'for inserts and deletes': { host: `${fn}create trigger "~z" before insert or delete on customer for each row execute function small_or_gone()` },
    'switched off': { host: `${fn}${before('~z', 'customer')}alter table customer disable trigger "~z"`, harmless: true },
    'for replicated rows alone': { host: `${fn}${before('~z', 'customer')}alter table customer enable replica trigger "~z"`, harmless: true },
    'after the row': { host: `${fn}create trigger "~z" after insert or update on customer for each row execute function nothing()`, harmless: true },
    'before the statement': { host: `${fn}create trigger "~z" before insert or update on customer for each statement execute function nothing()`, harmless: true },
    'for deletes alone': { host: `${fn}create trigger "~z" before delete on customer for each row execute function nothing()`, harmless: true },
    'update of another column': { host: `${fn}create trigger "~z" before update of name on customer for each row execute function small()` },
};
const rename = '  - ren:\n      column-rename: { table: customer, from: mail, to: email }\n      new-column:\n        - alter table customer add column email varchar(60)\n';
await server.up();
try {
    for (const [name, story] of Object.entries(stories).filter(([each]) => each.includes(wanted))) {
        const p = new Project('bookshop', { ha: true }), table = story.table ?? plain;
        try {
            p.schema(table('mail')).baseline('1.0.0').release('1.0.0', { prove: false });
            p.schema(table('email'));
            p.snippet('20280101-0900', 'ren', rename, { data: 'testdata:\n  - table: customer\n    fill: all\n  - table: customer\n    fill: required\n' });
            p.release('1.1.0', { prove: false });
            const c = await new Customer(server, p, name).install('1.0.0', "insert into customer values (1, 'Anna', 'anna@example.com')");
            await c.sql(story.host);
            const start = await c.command('start', '1.1.0');
            const why = said => said.code ? ` ${/the trigger (\S+)[^.]*fires behind/.exec(said.out)?.[0].slice(0, 110) ?? said.short.slice(0, 200)}` : '';
            const lines = [`start ${start.code}${why(start)}`]; let differ = '-', finish = { code: 0 }, wrong = [];
            if (!start.code) {
                if (story.between) { await c.sql(story.between); }
                const made = await server.psql(c.db, `insert into customer (id, name, mail) values (2, 'Ben', 'Ben@Example.com'), (2001, 'Cem', 'Cem@Example.com'); insert into customer (id, name, email) values (3, 'Dora', 'Dora@Example.com'), (2002, 'Eva', 'Eva@Example.com'); update customer set mail = 'Anna2@Example.com', name = 'A' where id = 1`);
                lines.push(made.code ? `a write FAILS: ${made.out.trim().split('\n')[0].slice(0, 160)}` : 'writes go');
                differ = (await c.sql('select count(*) from customer where mail is distinct from email')).trim();
                const old = (await c.sql("select string_agg(id || '=' || coalesce(mail, 'EMPTY'), ' ' order by id) from customer")).trim();
                finish = await c.command('finish', '1.1.0');
                lines.push(`${differ} rows differ, finish ${finish.code}${why(finish)}`);
                if (!finish.code) { const now = (await c.sql("select string_agg(id || '=' || coalesce(email, 'EMPTY'), ' ' order by id) from customer")).trim(); wrong = now === old ? [] : [`was ${old} / is ${now}`]; lines.push(now); }
            }
            // The way that the message names, where only the rows were found.
            if (finish.code && /columns mail and email differ/.test(finish.out)) {
                const repair = await server.psql(c.db, 'update customer set email = mail where email is distinct from mail');
                const again = await c.command('finish', '1.1.0');
                lines.push(`"make them the same" ${repair.code}, finish ${again.code}: ${again.code ? '' : (await c.sql("select string_agg(id || '=' || coalesce(email, 'EMPTY'), ' ' order by id) from customer")).trim()}`);
            }
            const stopped = start.code || finish.code;
            const verdict = wrong.length ? '✗ VALUES DIFFER' : stopped && story.harmless ? '✗ stops without need' : stopped ? '○ refused' : differ !== '0' ? '✗ rows differed' : '✔ right';
            console.log(`${verdict}: ${name}\n      ${lines.join('; ')}${wrong.length ? `\n      ${wrong[0]}` : ''}`);
        } catch (error) {
            console.log(`?? ${name}: ${error.message.replaceAll('\n', ' ').slice(0, 300)}`);
        } finally {
            p.done();
        }
    }
} finally {
    await server.down();
}
