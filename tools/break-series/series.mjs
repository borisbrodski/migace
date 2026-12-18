// A series of deliberate breaks for any package: proof that the tests notice a broken implementation.
// The series works in a copy of the repository and never in the working copy. tools/break-series.mjs runs it.
import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { clearTimeout, setTimeout } from 'node:timers';
import { copyRepository } from './break-series.mjs';

/**
 * The file that says: a series of breaks is running here, the code is broken on purpose. The series writes it into
 * its copy. Who breaks code by hand writes it into the working copy, where the pre-commit hook refuses a commit.
 */
export const MARKER = '.break-series-running';

const FIELDS = ['name', 'file', 'text', 'replacement'];

/** The content of a file of breaks: `{ "command": …, "breaks": [{ "name", "file", "text", "replacement", "command" }] }`. */
export function readBreaks(text) {
    const content = JSON.parse(text);
    if (content === null || Array.isArray(content) || !Array.isArray(content.breaks)) {
        throw new Error('A file of breaks is an object with "breaks", a list.');
    }
    const names = new Set();
    content.breaks.forEach((each, index) => {
        const title = typeof each.name === 'string' ? `"${each.name}"` : String(index + 1);
        const missing = FIELDS.find(field => typeof each[field] !== 'string');
        if (missing !== undefined) {
            throw new Error(`The break ${title} has no ${missing}.`);
        }
        const unknown = Object.keys(each).find(field => !FIELDS.includes(field) && field !== 'command');
        if (unknown !== undefined) {
            throw new Error(`The break ${title} has the unknown field "${unknown}".`);
        }
        if (each.text === each.replacement) {
            throw new Error(`The break ${title} replaces its text by the same text.`);
        }
        if (names.has(each.name)) {
            throw new Error(`Two breaks have the name "${each.name}".`);
        }
        names.add(each.name);
    });
    return content;
}

/** The content of a file with one break in it. The text of the break must occur exactly once. */
export function broken(content, each) {
    const pieces = content.split(each.text);
    if (pieces.length === 1) {
        throw new Error(`The text of the break "${each.name}" does not occur in ${each.file}.`);
    }
    if (pieces.length > 2) {
        throw new Error(`The text of the break "${each.name}" occurs ${pieces.length - 1} times in ${each.file}. It must occur once.`);
    }
    return pieces.join(each.replacement);
}

/** The exit code of a test command that did not end in its time and was stopped. */
export const STOPPED = 124;

/**
 * Runs a test command in a folder and gives its exit code. A command that does not end within `limit` milliseconds
 * is stopped with all its children and gives STOPPED: a break can turn a loop into an endless one.
 */
export function runCommand(command, folder, limit) {
    return new Promise(resolve => {
        const windows = process.platform === 'win32';
        // On POSIX the command leads a process group of its own, so that the whole group can be stopped.
        const child = spawn(command, { cwd: folder, shell: true, stdio: 'ignore', detached: !windows });
        let stopped = false;
        const timer = setTimeout(() => {
            stopped = true;
            if (windows) {
                spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
            } else {
                try {
                    process.kill(-child.pid, 'SIGKILL');
                } catch {
                    // The command ended in this moment.
                }
            }
        }, limit);
        child.on('error', () => {
            clearTimeout(timer);
            resolve(1);
        });
        child.on('exit', code => {
            clearTimeout(timer);
            resolve(stopped ? STOPPED : (code ?? 1));
        });
    });
}

/**
 * Runs the breaks one at a time in a copy of the repository. `test(copy, break)` gives the exit code of the tests:
 * zero means that no test noticed the break. `only` names the breaks to run, in place of all. `whole` is what the
 * tests are run with before the first break, each in place of a break: they must pass on the code as it is.
 */
export async function runSeries({ root, breaks, test, only, whole = [], tell = () => undefined }) {
    const unknown = only?.find(name => !breaks.some(each => each.name === name));
    if (unknown !== undefined) {
        throw new Error(`No break has the name "${unknown}".`);
    }
    const chosen = breaks.filter(each => only === undefined || only.includes(each.name));
    for (const each of chosen) {
        if (!fs.existsSync(path.join(root, each.file))) {
            throw new Error(`The file ${each.file} of the break "${each.name}" does not exist.`);
        }
        broken(fs.readFileSync(path.join(root, each.file), 'utf8'), each);
    }
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'migace-break-'));
    const remove = () => fs.rmSync(copy, { recursive: true, force: true });
    const stop = () => {
        remove();
        process.exit(130);
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    try {
        tell(`The series works in ${copy}.`);
        copyRepository(root, copy);
        fs.writeFileSync(path.join(copy, MARKER), '');
        for (const each of whole) {
            if (await test(copy, each) !== 0) {
                throw new Error(`The tests fail without any break${each?.command === undefined ? '.' : `: ${each.command}`}`);
            }
        }
        const results = [];
        for (const each of chosen) {
            const file = path.join(copy, each.file);
            const original = fs.readFileSync(file, 'utf8');
            fs.writeFileSync(file, broken(original, each));
            let code;
            try {
                code = await test(copy, each);
            } finally {
                fs.writeFileSync(file, original);
            }
            const noticed = code !== 0;
            tell(`${noticed ? 'NOTICED' : 'NOT NOTICED'}`.padEnd(13) + each.name + (code === STOPPED ? '  (the tests did not end and were stopped)' : ''));
            results.push({ name: each.name, noticed });
        }
        return results;
    } finally {
        process.off('SIGINT', stop);
        process.off('SIGTERM', stop);
        remove();
    }
}
