import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { docsPages } from './pages.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const pages = docsPages();
const textOf = (url: string) => pages.find(page => page.url === url)?.text ?? '';

// M7.34-AC-02: the first page of the manual names the way to give a baseline the rows that cannot be generated.
describe('The rows that mig baseline cannot make, on the pages', () => {
    test('Getting started names the first baseline and --rows, and leads to the section that shows the file', () => {
        const text = textOf('/docs/getting-started/');

        expect(text).toContain('`mig baseline 1.0.0`');
        expect(text).toContain('with `--rows`; see [Rows that `mig baseline` cannot make](/docs/proof-loop/#rows-that-mig-baseline-cannot-make)');
        expect(textOf('/docs/proof-loop/')).toContain('### Rows that `mig baseline` cannot make');
        expect(textOf('/docs/commands/')).toContain('| `--rows <file>` |');
    });

    test('the lines that the section shows are those of the command, and the command names the section', () => {
        const source = fs.readFileSync(path.join(ROOT, 'cli/src/baseline-rows.ts'), 'utf8');
        const shown = textOf('/docs/proof-loop/');

        expect(source).toContain("'https://migace.openbrod.org/docs/proof-loop/#rows-that-mig-baseline-cannot-make'");
        for (const words of ['. The baseline is written with the other rows.', 'Give these rows in a file, in the form of the entries of testdata, and make the baseline again: mig baseline ',
            ' --replace --rows <file>', 'refuses ', 'a generated value of', ' has no row for the column ']) {
            expect(shown, words).toContain(words);
            expect(source, words).toContain(words);
        }
    });
});
