// A series of deliberate breaks for any package: proof that the tests notice a broken implementation.
// The series works in a copy of the repository and never in the working copy. tools/break-series.mjs runs it.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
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
            let noticed;
            try {
                noticed = await test(copy, each) !== 0;
            } finally {
                fs.writeFileSync(file, original);
            }
            tell(`${noticed ? 'NOTICED' : 'NOT NOTICED'}`.padEnd(13) + each.name);
            results.push({ name: each.name, noticed });
        }
        return results;
    } finally {
        process.off('SIGINT', stop);
        process.off('SIGTERM', stop);
        remove();
    }
}
