import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { docsPages } from './pages.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const page = docsPages().find(each => each.url === '/docs/views-functions-triggers/')?.text ?? '';
const schema = fs.readFileSync(path.join(ROOT, 'examples/bookshop/schema/120-functions.sql'), 'utf8').replace(/\r\n/g, '\n');
const section = page.slice(page.indexOf('\n## A function that is replaced under a new name\n'));

// M7.33-AC-18, by the answer to question 174
describe('The unused function of the bookshop', () => {
    test('says in its schema file why it is there: no trigger, a running release has it, and when it can go', () => {
        const comment = schema.slice(0, schema.indexOf('create function refresh_order_total()'));

        expect(comment).toContain('No trigger runs it any more.');
        expect(comment).toContain('An existing function is not changed where older versions of the application may still\n-- run');
        expect(comment).toContain('it goes when the baseline of the project has moved past these releases');
        expect(comment).toContain('up to 1.2.1');
    });

    test('is the example of the page for a function that is replaced under a new name: the page shows the file up to its trigger', () => {
        const shown = /```sql\n-- schema\/120-functions\.sql\n([\s\S]*?)```/.exec(section)?.[1];

        expect(shown).toBe(schema.slice(0, schema.indexOf('\n-- Called by a nightly job')));
        expect(section.slice(0, section.indexOf('\n## ', 1))).toContain('rolling upgrades');
    });
});
