#!/usr/bin/env node
// Runs the command of a part of the tests, shows what it prints, and writes the number of tests that passed into
// build/test-counts/<part>.json. The last step of a job of the workflow holds these numbers against the committed
// ones (tools/test-counts.mjs). The command ends with the code of the command it ran.
// Usage: node tools/counted.mjs <part> <command …>
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { counted, countedByGradle, PARTS } from './test-counts/counts.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const [name, ...command] = process.argv.slice(2);
const part = PARTS.find(candidate => candidate.name === name);
if (part === undefined || command.length === 0) {
    console.error(`Usage: node tools/counted.mjs <part> <command …>, with one of the parts ${PARTS.map(candidate => candidate.name).join(', ')}.`);
    process.exit(2);
}

function resultFiles(folder) {
    const inside = path.join(root, folder);
    return fs.existsSync(inside)
        ? fs.readdirSync(inside, { withFileTypes: true, recursive: true }).filter(entry => entry.isFile() && entry.name.endsWith('.xml')).map(entry => fs.readFileSync(path.join(entry.parentPath, entry.name), 'utf8'))
        : [];
}

const child = spawn(command.join(' '), { cwd: root, shell: true, stdio: ['inherit', 'pipe', 'pipe'] });
const printed = [];
child.stdout.on('data', data => (printed.push(data), process.stdout.write(data)));
child.stderr.on('data', data => (printed.push(data), process.stderr.write(data)));
child.on('close', status => {
    const tests = part.results === undefined ? counted(Buffer.concat(printed).toString('utf8')) : countedByGradle(resultFiles(part.results));
    fs.mkdirSync(path.join(root, 'build/test-counts'), { recursive: true });
    fs.writeFileSync(path.join(root, `build/test-counts/${name}.json`), `${JSON.stringify({ part: name, tests, failed: status !== 0 })}\n`);
    console.log(`COUNTED ${name}: ${tests} tests passed`);
    process.exit(status ?? 1);
});
