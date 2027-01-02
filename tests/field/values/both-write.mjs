// both-write.mjs — a rolling upgrade in which both versions write between the phases, and a count of the values afterwards.
//
//   RUNNER=<migace-runner> [POSTGRESQL=18] node both-write.mjs [case ...]
//
// Every case of cases.mjs is a project of its own with one table or two: release 1.0.0 has the schema "before", release 1.1.0
// the schema "after" with the parts of the case. With "then" there is a release 1.2.0, and the database goes to it at once. The database is installed at 1.0.0 and gets the rows of "seed"; then come
// start, the writes of the old version, the writes of the new one, and finish. For each case the tool says
//   proof   what "mig test" says
//   writes  which write of a version that may run was refused
//   values  which rows of "ask" are not as "expect" says, and what a version does not read before finish ("reads")
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CASES } from './cases.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const MIG = process.env.MIG ?? path.resolve(here, '../../../cli/bin/mig.mjs');
const PG = path.resolve(here, '../ground/pg.sh');
const ENGINE = process.env.ENGINE ?? 'podman';
const NAME = `values-${process.pid}`;
const VERSION = process.env.POSTGRESQL ?? '18';
const only = process.argv.slice(2);
const pg = (...args) => execFileSync(PG, args, { encoding: 'utf8' }).trim();

function shell(command, args, options = {}) {
    const done = spawnSync(command, args, { encoding: 'utf8', timeout: 120000, ...options });
    return { code: done.status, out: `${done.stdout}${done.stderr}` };
}
const sql = (database, text) => shell(ENGINE, ['exec', '-i', `migace-pg-${NAME}`, 'psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', database], { input: text });
const firstError = out => (out.split('\n').find(line => /ERROR|error:|✗/.test(line)) ?? out.trim().split('\n').at(-1) ?? '').trim().slice(0, 260);

function project(each, folder) {
    const mig = (...args) => shell('node', [MIG, ...args], { cwd: folder });
    const must = (...args) => { const done = mig(...args); if (done.code !== 0) { throw new Error(`mig ${args.join(' ')}: ${firstError(done.out)}`); } return done; };
    fs.mkdirSync(path.join(folder, 'schema'), { recursive: true }); fs.mkdirSync(path.join(folder, 'migrations'));
    const write = (name, text) => fs.writeFileSync(path.join(folder, name), text);
    write('migace.yaml', 'dialects: [postgresql]\n'); write('schema/101.sql', each.before);
    for (const [name, text] of Object.entries(each.objects ?? {})) { write(`schema/${name}`, text); }
    must('baseline', '1.0.0', '--no-llm');
    write('migace.yaml', 'dialects: [postgresql]\nname: values\nha:\n  enabled: true\n');
    must('release', '1.0.0', '--ha-relevant'); must('ha-baseline', '1.0.0'); must('compile', '--output', path.join(folder, 'old.sql'));
    const change = (step, day) => {
        write('schema/101.sql', step.after);
        for (const [name, text] of Object.entries(step.objectsAfter ?? {})) { write(`schema/${name}`, text); }
        write(`migrations/2027010${day}-0900-change-${day}.migql.yaml`, `migration: 2027010${day}-0900-change-${day}\nuid: 01KE200000000000000000000${day}\ndoc: The change of this case\n\nparts:\n${step.parts.replace(/^\n+|\s+$/g, '')}\n${step.testdata ? `\ntestdata:\n${step.testdata.replace(/^\n+|\s+$/g, '')}\n` : ''}`);
    };
    change(each, 1);
    if (each.then) { must('release', '1.1.0', '--ha-relevant'); change(each.then, 2); }
    const test = mig('test');
    const compiled = mig('compile', '--output', path.join(folder, 'new.sql'));
    return { proven: /^Proven/m.test(test.out), test: test.out, warnings: test.out.split('\n').filter(line => /warning/i.test(line)), compiled };
}

function play(each) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'values-'));
    const record = { name: each.name, refused: [], wrong: [] };
    try {
        const built = project(each, folder);
        record.proven = built.proven; record.warnings = built.warnings;
        if (!built.proven) { record.why = built.test.split('\n').filter(line => /✗|error|ERROR/.test(line)).map(line => line.trim()).slice(0, 3).join(' | ').slice(0, 500); }
        if (built.compiled.code !== 0) { record.why = firstError(built.compiled.out); return record; }
        const database = each.name.replaceAll('-', '_');
        shell(ENGINE, ['exec', `migace-pg-${NAME}`, 'createdb', '-U', 'postgres', database]);
        const run = (command, script, ...more) => shell(process.env.RUNNER, [command, ...(command === 'check' ? [] : ['--yes']), ...more, '--url', pg('url', NAME, database), '--user', 'postgres', path.join(folder, script)]);
        const installed = run('migrate', 'old.sql', '--install');
        if (installed.code !== 0) { throw new Error(`install: ${firstError(installed.out)}`); }
        const seeded = sql(database, each.seed); if (seeded.code !== 0) { throw new Error(`seed: ${firstError(seeded.out)}`); }
        const writes = (who, list) => { for (const statement of list ?? []) { const done = sql(database, statement); if (done.code !== 0) { record.refused.push(`${who}: ${statement.slice(0, 90)} -> ${firstError(done.out)}`); } } };
        const start = run('start', 'new.sql');
        if (start.code !== 0) { record.start = firstError(start.out); }
        writes(start.code === 0 ? 'old' : 'old, after the failed start', each.old);
        if (start.code !== 0) { return record; }
        writes('new', each.young);
        writes('old', each.late);
        // What each version reads before finish: the values that the other one has just written.
        for (const [who, question, want] of each.reads ?? []) {
            const got = sql(database, question).out.trim().split('\n').join(', ');
            if (got !== want) { record.wrong.push(`between the phases the ${who} version reads "${got}", and "${want}" was written`); }
        }
        const finish = run('finish', 'new.sql');
        if (finish.code !== 0) {
            // What the host has then: does the new release start, and does finish go through once the rows are repaired?
            record.finish = firstError(finish.out);
            record.after = `check of the new release: ${firstError(run('check', 'new.sql').out)}`;
            if (each.repair) { sql(database, each.repair); const again = run('finish', 'new.sql'); record.after += `; after a repair by hand finish ends with ${again.code}`; }
            return record;
        }
        const answer = sql(database, each.ask);
        if (answer.code !== 0) { throw new Error(`ask: ${firstError(answer.out)}`); }
        const got = answer.out.trim().split('\n'); const want = each.expect;
        for (let i = 0; i < Math.max(got.length, want.length); i++) { if (got[i] !== want[i]) { record.wrong.push(`${want[i]} expected, ${got[i]} found`); } }
        record.counted = want.length; record.right = want.filter(row => got.includes(row)).length;
        return record;
    } catch (error) { record.broken = error.message; return record; } finally { fs.rmSync(folder, { recursive: true }); }
}

pg('up', NAME, VERSION); process.env.MIGACE_PASSWORD = pg('password', NAME);
try {
    const unknown = only.filter(name => !CASES.some(each => each.name === name)); if (unknown.length) { throw new Error(`no such case: ${unknown}`); }
    for (const each of CASES.filter(one => only.length === 0 || only.includes(one.name))) {
        const r = play(each);
        const bad = r.broken ? 'TOOL  ' : r.proven && (r.start || r.finish || r.refused.length || r.wrong.length) ? 'FOUND ' : r.proven ? 'ok    ' : 'not proven';
        console.log(`${bad} ${r.name}: PostgreSQL ${VERSION}, ${r.proven ? 'Proven' : 'Not proven'}${r.counted ? `, ${r.right} of ${r.counted} rows right` : ''}`);
        for (const [key, value] of Object.entries({ broken: r.broken, why: r.why, start: r.start, finish: r.finish, after: r.after })) { if (value) { console.log(`         ${key}: ${value}`); } }
        for (const line of [...r.refused.map(each => `refused, ${each}`), ...r.wrong.map(each => `value: ${each}`), ...(r.warnings ?? [])]) { console.log(`         ${line}`); }
        if (process.env.RESULTS) { fs.appendFileSync(process.env.RESULTS, `${JSON.stringify({ postgresql: VERSION, ...r })}\n`); }
    }
} finally { pg('down', NAME); }
