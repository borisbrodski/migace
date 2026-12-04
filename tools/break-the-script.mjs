#!/usr/bin/env node
// Proof that the tests notice a broken migration script: breaks one rule of the SQL in the script at a time
// and runs the tests. A mutation tool sees this SQL only as text, so the breaks are listed by hand in break-series/.
// The series works in a copy of the repository, with the changes that are not committed, so the working tree
// is never touched. Stored expected texts are rewritten in the copy, so that only tests of behaviour count.
// Usage: node tools/break-the-script.mjs       (takes some minutes)
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BREAKS, copyRepository, summary } from './break-series/break-series.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'migace-break-'));
const remove = () => fs.rmSync(copy, { recursive: true, force: true });
for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
        remove();
        process.exit(130);
    });
}

const run = (command, cwd) => spawnSync(command, { cwd, shell: true, stdio: 'ignore' }).status;
const results = [];
try {
    console.log(`The series works in ${copy}.`);
    copyRepository(root, copy);
    const file = path.join(copy, 'databases/postgresql/src/script.ts');
    const tests = path.join(copy, 'migql/test');
    const source = fs.readFileSync(file, 'utf8');
    const expected = path.join(copy, 'expected-tests');
    fs.cpSync(tests, expected, { recursive: true });
    for (const [name, from, to] of BREAKS) {
        if (!source.includes(from)) {
            console.log(`${'TEXT NOT FOUND'.padEnd(26)} ${name}`);
            results.push({ name, noticed: false });
            continue;
        }
        fs.writeFileSync(file, source.replace(from, to));
        let stage = 'PGlite tests';
        let status = run('npx vitest run test/script test/plan --update', path.join(copy, 'migql'));
        fs.rmSync(tests, { recursive: true });
        fs.cpSync(expected, tests, { recursive: true });
        if (status === 0) {
            stage = 'server tests';
            status = run('npx vitest run --config vitest.server.config.ts', path.join(copy, 'migql'));
        }
        console.log(`${(status === 0 ? 'NOT NOTICED' : `NOTICED by ${stage}`).padEnd(26)} ${name}`);
        results.push({ name, noticed: status !== 0 });
    }
} finally {
    remove();
}
const { text, code } = summary(results);
console.log(text);
process.exit(code);
