import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { docsPages } from './pages.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const textOf = (url: string) => docsPages().find(page => page.url === url)?.text ?? '';

// M7.39-AC-12
describe('Rows that every new database needs, on the pages', () => {
    test('New and existing databases shows the warning of mig test in the words of the command, at the place that the warning names', () => {
        const page = textOf('/docs/first-run/');
        const source = fs.readFileSync(path.join(ROOT, 'cli/src/rows-of-a-new-database.ts'), 'utf8');

        expect(page).toContain('\n### Rows a new database needs\n');
        expect(source).toContain("'https://migace.openbrod.org/docs/first-run/#rows-a-new-database-needs'");
        for (const words of [' inserts rows into ', ', and a database that is installed new has no row there: ', 'An installation that is upgraded has the rows, and a new one does not. ', 'Write the same insert into a file of ']) {
            expect(page, words).toContain(words);
            expect(source, words).toContain(words);
        }
    });

    test('both pages say that reference-tables is not built, and what is', () => {
        expect(textOf('/docs/first-run/')).toContain('The setting `reference-tables`, which is to compare them, is not built yet.');
        expect(textOf('/docs/configuration/')).toContain('| `reference-tables` | Not built yet:');
        expect(textOf('/docs/first-run/')).not.toContain('the build fails and shows the rows that differ');
    });
});
