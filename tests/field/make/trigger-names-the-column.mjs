// trigger-names-the-column.mjs — a trigger of schema/ names the column ("update of price"), and the column goes. The page says "Change it with a
// snippet first". Every way that a developer can think of, in a project without rolling upgrades, and two customers: one takes every
// release, one goes from 1.0.0 to 2.0.0.
//   MIG= RUNNER= node trigger-names-the-column.mjs
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const server = new Server(Number(process.env.V ?? 18), `tntc-${process.pid}`);
const table = column => `create table book (id bigint primary key, ${column}title varchar(40));\n`;
const fn = 'create function note_it() returns trigger language plpgsql as $$ begin return new; end $$;\n';
const tied = 'create trigger t_note before update of price on book for each row execute function note_it();\n';
const free = 'create trigger t_note before update on book for each row execute function note_it();\n';
const gone = '  - gone:\n      do: alter table book drop column price\n';
const native = sql => `  - way:\n      native:\n        postgresql: ${sql}\n\n${gone}`;
const red = out => out.split('\n').filter(line => /✗|ERROR|error:|Proven/.test(line)).slice(0, 2).map(line => line.trim()).join(' | ').slice(0, 330);
const upgrade = async (p, releases) => {
    const c = await new Customer(server, p, 'x').install('1.0.0', "insert into book values (1, 3, 'a')");
    const said = [];
    for (const release of releases) { const r = await c.command('migrate', release); said.push(`${release} ${r.code ? `STOPS ${r.short.split(' | ')[0].slice(0, 170)}` : 'goes'}`); }
    const triggers = (await c.sql("select coalesce(string_agg(pg_get_triggerdef(oid), '; '), 'none') from pg_trigger where tgrelid = 'book'::regclass and not tgisinternal")).trim();
    return `${said.join(', ')}; trigger: ${triggers.replace(/ ON .*/, '')}`;
};
const ways = {
    'only the column goes, the trigger changes in schema/': { parts: gone },
    'drop trigger in a native part': { parts: native('drop trigger t_note on book') },
    'drop function … cascade': { parts: native('drop function note_it() cascade') },
    'drop column … cascade': { parts: '  - gone:\n      native:\n        postgresql: alter table book drop column price cascade\n' },
    'a do block that puts "drop trigger" together': { parts: native("|\n          do $x$ begin execute 'drop ' || 'trigger if exists t_note on book'; end $x$") },
    'a release before, whose trigger names no column': { parts: gone, between: true },
    'the same, and the baseline moved to that release': { parts: gone, between: true, move: true },
};

await server.up();
try {
    for (const [name, way] of Object.entries(ways)) {
        const p = new Project('bookshop');
        try {
            p.schema(table('price integer, ') + fn + tied).baseline('1.0.0').release('1.0.0', { prove: false });
            if (way.between) { p.schema(table('price integer, ') + fn + free).release('1.1.0', { prove: false }); }
            if (way.move) { const moved = p.mig('baseline', '1.1.0', '--no-llm'); if (moved.code) { console.log(`   the baseline: ${red(moved.out) || moved.out.trim().slice(0, 300)}`); } }
            p.schema(table('') + fn + free);
            p.snippet('20280101-0900', 'gone', way.parts);
            const proof = p.mig('test');
            console.log(`== ${name}\n   proof ${proof.code ? 'RED' : 'green'}: ${red(proof.out)}`);
            p.release('2.0.0', { prove: false });
            if (way.between) { console.log(`   a customer with every release: ${await upgrade(p, ['1.1.0', '2.0.0'])}`); }
            console.log(`   a customer from 1.0.0 to 2.0.0: ${await upgrade(p, ['2.0.0'])}`);
        } catch (error) {
            console.log(`   no release: ${error.message.replaceAll('\n', ' ').slice(0, 230)}`);
        } finally {
            p.done();
        }
    }
} finally {
    await server.down();
}
