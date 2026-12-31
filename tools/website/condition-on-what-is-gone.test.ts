import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { docsPages } from './pages.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const pages = docsPages();
const textOf = (url: string) => pages.find(page => page.url === url)?.text ?? '';

// M7.35-AC-06: the pages have the case of a condition whose column a later release takes away.
describe('A condition that asks for a column which is gone, on the pages', () => {
    const CONDITIONS = '/docs/conditions/';

    test('the page of the conditions shows the line of the run with the words of the script, and says for which errors and which parts the rule holds', () => {
        const script = fs.readFileSync(path.join(ROOT, 'databases/postgresql/src/script.ts'), 'utf8');
        const [, line] = /```text\n(\S+, part \S+: left out as before: .*)\n```/.exec(textOf(CONDITIONS))!;

        for (const words of [': left out as before: its condition ', 'asks for something that is gone (']) {
            expect(line).toContain(words);
            expect(script).toContain(words);
        }
        const text = textOf(CONDITIONS).replace(/\s+/g, ' ');
        expect(text).toContain('Only these two errors count, a column and a table that do not exist, and only for a part that was left out before.');
        expect(text).toContain('For a part that no script has decided yet on this database, the error stays an error');
        expect(text).toContain('`mig compile` tells you when a condition of a released part gets into this state');
    });

    test('the page of moving columns leads there from the drop of a column', () => {
        expect(textOf('/docs/moving-columns/')).toContain('(/docs/conditions/#when-a-later-release-takes-the-column-away)');
        expect(textOf(CONDITIONS)).toContain('### When a later release takes the column away');
    });
});
