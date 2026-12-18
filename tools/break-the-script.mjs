#!/usr/bin/env node
// Proof that the tests notice a broken migration script: breaks one rule of the SQL in the script at a time
// and runs the tests. A mutation tool sees this SQL only as text, so the breaks are listed by hand in break-series/.
// The series works in a copy of the repository, with the changes that are not committed, so the working tree
// is never touched. Stored expected texts are rewritten in the copy, so that only tests of behaviour count.
// Usage: node tools/break-the-script.mjs       (takes some minutes)
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BREAKS, summary } from './break-series/break-series.mjs';
import { runCommand, runSeries } from './break-series/series.mjs';

// A break that makes an endless loop is stopped after 15 minutes.
const run = (command, cwd) => runCommand(command, cwd, 15 * 60_000);

/** The tests of one break: the stored expected texts are written again first, then put back, so that only behaviour counts. */
async function test(copy) {
    const tests = path.join(copy, 'migql/test');
    const expected = path.join(copy, 'expected-tests');
    if (!fs.existsSync(expected)) {
        fs.cpSync(tests, expected, { recursive: true });
    }
    const status = await run('npx vitest run test/script test/plan --update', path.join(copy, 'migql'));
    fs.rmSync(tests, { recursive: true });
    fs.cpSync(expected, tests, { recursive: true });
    return status === 0 ? run('npx vitest run --config vitest.server.config.ts', path.join(copy, 'migql')) : status;
}

const results = await runSeries({
    root: fileURLToPath(new URL('..', import.meta.url)),
    breaks: BREAKS.map(([name, text, replacement]) => ({ name, file: 'databases/postgresql/src/script.ts', text, replacement })),
    test,
    whole: [undefined],
    tell: line => console.log(line),
});
const { text, code } = summary(results);
console.log(text);
process.exit(code);
