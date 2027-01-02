// letters-by-psql.mjs — the script is a file in UTF-8 and holds letters beyond ASCII: a value, a default, a comment. psql reads a file in the
// character set of its session, which comes from the terminal, from PGCLIENTENCODING, or from the database. Are the letters right afterwards, by
// the runner and by psql, and what does the check say?
//   [V=18] MIG= RUNNER= node letters-by-psql.mjs
import * as fs from 'node:fs';
import { Customer, Project } from '../stories/book.mjs';
import { run, Server } from '../search/play.mjs';

const server = new Server(Number(process.env.V ?? 18), `lett-${process.pid}`);
const settings = {
    'the database in UTF8': { db: 'UTF8' },
    'the database in UTF8, PGCLIENTENCODING=LATIN1': { db: 'UTF8', env: ['PGCLIENTENCODING=LATIN1'] },
    'the database in UTF8, PGCLIENTENCODING=WIN1252 (Windows)': { db: 'UTF8', env: ['PGCLIENTENCODING=WIN1252'] },
    'the database in UTF8, a terminal with LC_ALL=de_DE.ISO-8859-1': { db: 'UTF8', env: ['LC_ALL=de_DE.ISO-8859-1'], terminal: true },
    'the database in LATIN1': { db: 'LATIN1' },
    'the database in LATIN9': { db: 'LATIN9' },
    'the database in LATIN1, PGCLIENTENCODING=UTF8 (the way out)': { db: 'LATIN1', env: ['PGCLIENTENCODING=UTF8'] },
    'the database in SQL_ASCII': { db: 'SQL_ASCII' },
};
const schema = more => `create table category (id bigint primary key, name varchar(40)${more});\n`;
await server.up();
try {
    await run('podman', ['exec', server.box, 'sh', '-c', 'localedef -i de_DE -c -f ISO-8859-1 de_DE.ISO-8859-1']);
    const p = new Project('bookshop');
    p.schema(schema('')).baseline('1.0.0').release('1.0.0', { prove: false });
    p.schema(`${schema(", shelf varchar(40) default 'für später'")}comment on column category.shelf is 'Größe des Regals';\n`);
    p.snippet('20280101-0900', 'letters', "  - shelf:\n      native:\n        postgresql: alter table category add column shelf varchar(40) default 'für später'\n\n  - words:\n      native:\n        postgresql: comment on column category.shelf is 'Größe des Regals'\n\n  - name:\n      do: update category set name = 'Bücher' where id = 1\n", { data: 'testdata:\n  - table: category\n    fill: all\n  - table: category\n    fill: required\n' });
    const proof = p.mig('test');
    console.log(`proof ${proof.code ? `RED ${proof.out.split('\n').filter(line => /✗|ERROR|error:/.test(line)).slice(0, 3).join(' | ')}` : 'green'}`);
    p.release('1.1.0', { prove: false });
    let n = 0;
    for (const [name, { db, env = [], terminal }] of Object.entries(settings)) {
        for (const by of terminal || env.length ? ['psql'] : ['runner', 'psql']) {
            const c = new Customer(server, p, name); c.db = `l${n += 1}`;
            try {
                await server.sql('postgres', `create database ${c.db} encoding '${db}' locale 'C' template template0`);
                const first = await c.command('migrate', '1.0.0', { install: true });
                if (first.code) { console.log(`- ${name}, by ${by}: 1.0.0 is not installed: ${first.short.slice(0, 250)}`); continue; }
                await c.sql("insert into category values (1, 'books')");
                let said;
                if (by === 'runner') { said = await c.command('migrate', '1.1.0'); } else {
                    fs.writeFileSync(`${process.env.TMPDIR}/letters.sql`, fs.readFileSync(p.scripts['1.1.0']));
                    await run('podman', ['cp', `${process.env.TMPDIR}/letters.sql`, `${server.box}:/tmp/letters.sql`]);
                    const line = `psql -Xq -o /dev/null -U postgres -d ${c.db} -f /tmp/letters.sql`;
                    // "script" gives psql a terminal, in which it takes the character set of the locale.
                    said = await run('podman', ['exec', ...env.flatMap(each => ['-e', each]), server.box, 'sh', '-c', terminal ? `script -qec "${line}; echo code \\$?" /dev/null` : line]);
                }
                // What PostgreSQL holds, as UTF-8 without a wrong conversion on the way: the bytes say it.
                const text = expression => db === 'SQL_ASCII' ? `encode(${expression}::bytea, 'hex')` : `encode(convert_to(${expression}, 'UTF8'), 'hex')`;
                const columns = await server.psql(c.db, `insert into category (id) values (2); select ${text("(select name from category where id = 1)")} || ' ' || ${text("(select shelf from category where id = 2)")} || ' ' || ${text("col_description('category'::regclass, 3)")}`);
                const values = columns.code ? columns.out.trim().slice(0, 160) : columns.out.trim().split('\n').pop().trim().split(' ').map(hex => Buffer.from(hex, 'hex').toString('utf8')).join(' | ');
                const good = values === 'Bücher | für später | Größe des Regals';
                const check = await c.command('check', '1.1.0');
                const ends = terminal ? /code (\d+)/.exec(said.out)?.[1] : said.code;
                console.log(`${good ? '✔' : String(ends) !== '0' ? '○ stops' : '✗'} ${name}, by ${by}: code ${ends}, [${values}], check ${check.code}${good ? '' : `\n      ${said.out.split('\n').filter(line => /error|encoding|character/i.test(line)).slice(0, 2).join(' | ').slice(0, 300) || 'no word'}${ends === undefined ? ` ${said.out.slice(0, 300)}` : ''}`}`);
            } catch (error) {
                console.log(`?? ${name}, by ${by}: ${error.message.replaceAll('\n', ' ').slice(0, 300)}`);
            }
        }
    }
    p.done();
} finally {
    await server.down();
}
