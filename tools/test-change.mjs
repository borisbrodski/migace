#!/usr/bin/env node
// Runs the small set of tests that a change picks: the lint for the changed files, then one call of Vitest for each
// package. For the time before a commit; everything else runs in the workflow after the push. The table of what a
// changed file picks is in tools/test-change/test-change.mjs.
// Usage: node tools/test-change.mjs [<revision> | <older>..<newer>] [--list]
//   without an argument   the changes of the working tree: staged, not staged and new files
//   <revision>            the difference of the working tree to that revision
//   <older>..<newer>      the difference between two revisions, with the tests as they are now
//   --list                prints what would run, and runs nothing
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { changedFiles, lintable, picks, report, RUNS, vitestCalls } from './test-change/test-change.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const given = process.argv.slice(2);
const list = given.includes('--list');
const revision = given.find(argument => !argument.startsWith('--'));

function git(...args) {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (result.status !== 0) {
        throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
    }
    return result.stdout;
}

function testFiles(folder) {
    const inside = path.join(root, folder);
    if (!fs.existsSync(inside)) {
        return [];
    }
    return fs.readdirSync(inside, { withFileTypes: true, recursive: true })
        .filter(entry => entry.isFile() && entry.name.endsWith('.test.ts'))
        .map(entry => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
        .filter(file => !file.includes('node_modules/'))
        .sort();
}

const repository = {
    exists: asked => fs.existsSync(path.join(root, asked)),
    testFiles,
    related(name, files) {
        const run = RUNS.find(candidate => candidate.name === name);
        const result = spawnSync(process.execPath, [path.join(root, 'tools/test-change/related.mjs'), ...files.map(file => path.join(root, file))],
            { cwd: path.join(root, run.folder), encoding: 'utf8' });
        if (result.status !== 0) {
            throw new Error(`Vitest could not say which tests of ${name} reach ${files.join(', ')}: ${result.stderr.trim()}`);
        }
        return result.stdout.split('\n').filter(line => line !== '').map(file => `${run.folder}/${file}`);
    },
};

/** Runs a command in a folder of the repository and gives what the report needs. */
function ran(name, command, folder, files) {
    console.log(`\n> ${folder === '.' ? '' : `(in ${folder}) `}${command}`);
    const began = Date.now();
    const status = spawnSync(command, { cwd: path.join(root, folder), stdio: 'inherit', shell: true }).status;
    return { name, seconds: (Date.now() - began) / 1000, failed: status !== 0, files };
}

try {
    const changed = changedFiles(revision, git);
    const picked = picks(changed, repository);
    const lint = lintable(changed, repository);
    const calls = [
        ...(lint.length > 0 ? [{ name: 'the lint', folder: '.', command: `npx eslint --no-warn-ignored ${lint.join(' ')}` }] : []),
        ...vitestCalls(picked).map(call => ({ ...call, files: picked.runs.find(run => run.run === call.name).files.length })),
        ...picked.commands.map(({ command, folder }) => ({ name: command, folder, command })),
    ];
    if (list) {
        calls.forEach(call => console.log(`${call.folder === '.' ? '' : `(in ${call.folder}) `}${call.command}`));
        console.log(report(picked, [], changed.length).filter(line => !line.startsWith('No test is picked') || calls.length === 0).join('\n'));
        process.exit(0);
    }
    const results = calls.map(call => ran(call.name, call.command, call.folder, call.files));
    console.log(`\n${report(picked, results, changed.length).join('\n')}`);
    process.exit(results.some(result => result.failed) ? 1 : 0);
} catch (error) {
    console.error(error.message);
    process.exit(2);
}
