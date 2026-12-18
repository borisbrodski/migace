#!/usr/bin/env node
// Runs a series of deliberate breaks: applies one break at a time in a copy of the repository, runs a test command
// in the copy, and lists the breaks that no test noticed. The working copy is never touched.
//
// Usage: node tools/break-series.mjs <file of breaks> [--only <name>]... [-- <test command>]
// The file of breaks is JSON:
//   { "command": "cd cli && npx vitest run test/make",
//     "breaks": [{ "name": "…", "file": "cli/src/…", "text": "…", "replacement": "…", "command": "…" }] }
// The test command runs in the root of the copy. A break may name a narrower command of its own; the command after
// "--" replaces the command of the file. A text must occur exactly once in its file. Before the first break,
// every test command runs once on the code as it is and must pass.
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { summary } from './break-series/break-series.mjs';
import { readBreaks, runSeries } from './break-series/series.mjs';

const args = process.argv.slice(2);
const dashes = args.indexOf('--');
const given = dashes < 0 ? undefined : args.slice(dashes + 1).join(' ');
const options = dashes < 0 ? args : args.slice(0, dashes);
const only = options.flatMap((arg, index) => (options[index - 1] === '--only' ? [arg] : []));
const [file] = options.filter((arg, index) => arg !== '--only' && options[index - 1] !== '--only');
if (file === undefined) {
    console.error('Usage: node tools/break-series.mjs <file of breaks> [--only <name>]... [-- <test command>]');
    process.exit(2);
}

try {
    const { command, breaks } = readBreaks(fs.readFileSync(file, 'utf8'));
    const commandOf = each => given ?? each.command ?? command;
    const without = breaks.find(each => commandOf(each) === undefined);
    if (without !== undefined) {
        throw new Error(`The break "${without.name}" has no test command. Give one in the file or after "--".`);
    }
    const chosen = breaks.filter(each => only.length === 0 || only.includes(each.name));
    const results = await runSeries({
        root: fileURLToPath(new URL('..', import.meta.url)),
        breaks,
        only: only.length > 0 ? only : undefined,
        // Every test command once on the code as it is: a command that fails there, or finds no test, proves nothing.
        whole: [...new Set(chosen.map(commandOf))].map(each => ({ command: each })),
        test: (copy, each) => spawnSync(commandOf(each), { cwd: copy, shell: true, stdio: 'ignore' }).status ?? 1,
        tell: line => console.log(line),
    });
    const { text, code } = summary(results);
    console.log(text);
    process.exit(code);
} catch (error) {
    console.error(error.message);
    process.exit(2);
}
