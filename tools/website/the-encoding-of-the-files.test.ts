import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { docsPages } from './pages.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const textOf = (url: string) => docsPages().find(page => page.url === url)?.text ?? '';

// M7.40-AC-01
describe('The encoding of the files of a project, on the pages', () => {
    test('Getting started says with the layout that every file is UTF-8 and what a command does with one that is not', () => {
        const page = textOf('/docs/getting-started/');
        const section = page.slice(page.indexOf('\n## The project layout\n'), page.indexOf('\n## Step 1: change the entity\n'));

        expect(section).toContain('Every file of a project is UTF-8.');
        expect(section).toContain('A command stops at a file in another encoding and names the file, the line and the column');
        expect(section).toContain('A byte order mark at the start of a file is left out.');
    });

    test('the message of the page is the one of the code', () => {
        const section = textOf('/docs/getting-started/');
        const code = fs.readFileSync(path.join(ROOT, 'core/src/text-file.ts'), 'utf8');

        expect(section).toContain('schema/130-authors.sql:2:37: the file is not UTF-8: its byte 79 (fc) is no part of a letter.');
        expect(code).toContain(': the file is not UTF-8: its byte ${wrong + 1} (');
        expect(code).toContain(') is no part of a letter. `');
    });
});
