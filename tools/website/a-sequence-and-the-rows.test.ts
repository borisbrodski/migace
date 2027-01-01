import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { docsPages } from './pages.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

// M7.40-AC-15
describe('A new sequence and the rows that are there, on the page of the proof loop', () => {
    test('the page says what mig test holds, and shows the failure in the words of the code and of its test', () => {
        const page = docsPages().find(each => each.url === '/docs/proof-loop/')?.text ?? '';
        const code = fs.readFileSync(path.join(ROOT, 'cli/src/sequence-behind-the-rows.ts'), 'utf8');
        const played = fs.readFileSync(path.join(ROOT, 'cli/test/sequence-behind-the-rows.slow.test.ts'), 'utf8');

        expect(page).toContain('must start behind those rows');
        expect(page).toContain('without asking it for a number');
        for (const line of ['the sequence book_seq would give 1 next, and book.id has the key 9223372036854775807 from before the upgrade',
            'A row that takes its number from the sequence meets a key that exists, at once or when the sequence gets there.']) {
            expect(page).toContain(line);
            expect(played).toContain(line);
        }
        expect(code).toContain('A row that takes its number from the sequence meets a key that exists, at once or when the sequence gets there.');
    });
});
