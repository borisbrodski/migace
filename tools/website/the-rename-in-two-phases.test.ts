import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { docsPages } from './pages.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const page = docsPages().find(each => each.url === '/docs/zero-downtime/')?.text ?? '';
const section = page.slice(page.indexOf('\n## Renaming a column\n'), page.indexOf('\n### Three things to know\n'));
const source = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

// M7.39-AC-02: the page says the rule where it describes the rename.
describe('The rename in two phases, on the page of zero-downtime changes', () => {
    test('says that one rolling upgrade takes one rename of a column, why, and the way out that the error of the build names', () => {
        expect(section).toContain('**One rename of a column in one upgrade.**');
        expect(section).toContain('no order of the two triggers carries a value from the first column to the third and back');
        expect(section).toContain('Move the HA baseline to that release or a later one');
        const build = source('migql/generators/postgresql/plan.ts');
        expect(build).toContain('no order of the two triggers carries a value from ');
        expect(build).toContain('move the HA baseline there: mig ha-baseline ');
    });

    // M7.39-AC-03, AC-04, AC-05
    test('says what the rename carries, what a start that stops leaves, and how a table in partitions is copied', () => {
        expect(section).toContain('**What is written is what arrives.**');
        expect(section).toContain('**A start that stops leaves nothing of the rename.**');
        expect(section).toContain('**A table in partitions** is copied partition by partition, each in portions.');
        expect(source('databases/postgresql/src/script.ts')).toContain('what its steps before had made is taken away again');
    });

    // M7.39-AC-11
    test('says in its first line of safe changes when a new table is not safe: it refers to a table of the old version', () => {
        expect(page).toContain('| Add a table | yes, unless it refers to a table of the old version: then the old version cannot delete a row that the new table refers to');
        expect(source('cli/src/ha-proof.ts')).toContain('"on delete cascade" or "on delete set null" lets it.');
    });
});
