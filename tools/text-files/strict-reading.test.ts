import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** The folders whose code reads the files of a project. */
const FOLDERS = ['core/src', 'migql/src', 'migql/generators', 'databases/postgresql/src', 'cli/src'];

/**
 * The places that read a text another way, each with its reason. A file of a project is never among them:
 * what is here belongs to MIG-Ace itself.
 */
const OTHERWISE: Record<string, string> = {
    'migql/src/actions/read-descriptions.ts': 'a note of the catalogue of MIG-Ace',
    'migql/src/constructs/read-administrator-texts.ts': 'a note of the catalogue of MIG-Ace',
    'migql/src/lsp/native-colours.ts': 'a grammar that MIG-Ace brings',
    'cli/src/version.ts': 'the package file of MIG-Ace, read by the start that loads nothing else',
};

/** The reading of a file as a text: with an encoding, or turned into a text afterwards. */
const AS_TEXT = /readFile(Sync)?\([^\n]*?,\s*(['"]utf-?8['"]|\{\s*encoding)|readFile(Sync)?\([^\n]*\)\.toString\(/;

function sources(folder: string): string[] {
    return fs.readdirSync(path.join(ROOT, folder), { recursive: true, encoding: 'utf8' })
        .filter(file => /\.(ts|mjs)$/.test(file))
        .map(file => `${folder}/${file.split(path.sep).join('/')}`);
}

// M7.40-AC-01
describe('Every file of a project is read strictly', () => {
    const reading = FOLDERS.flatMap(sources)
        .map(file => ({ file, lines: fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n').filter(line => AS_TEXT.test(line)) }))
        .filter(each => each.lines.length > 0);

    test('the code of the commands reads a text with readText of core, and nowhere with the encoding of Node, which takes a byte that is no UTF-8', () => {
        expect(reading.filter(each => !(each.file in OTHERWISE)).map(each => `${each.file}: ${each.lines[0].trim()}`)).toEqual([]);
    });

    test('every exception still reads a text that way, and has a reason', () => {
        expect(Object.keys(OTHERWISE).filter(file => !reading.some(each => each.file === file))).toEqual([]);
        expect(Object.values(OTHERWISE).filter(reason => reason.length < 10)).toEqual([]);
    });

    test('the rule finds the ways in which a text is read', () => {
        for (const line of ["fs.readFileSync(file, 'utf8')", 'await fs.promises.readFile(at, "utf-8")', "readFileSync(file, { encoding: 'utf8' })", 'fs.readFileSync(file).toString()']) {
            expect(line).toMatch(AS_TEXT);
        }
        expect('this.databases.restore(fs.readFileSync(file))').not.toMatch(AS_TEXT);
    });
});
