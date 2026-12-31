import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const HOST_PAGES = path.join(ROOT, 'website/src/pages/docs/host');

/**
 * The sources that say the messages of the check, of the runner and of the script. The script of the bookshop, as the
 * build writes it, is one of them: a message that the writer of the script puts together from its own pieces stands
 * there as the one text that a run says.
 */
const SOURCES = ['clients/java/src/startCheck/java/org/openbrod/migace', 'clients/java/src/main/java/org/openbrod/migace', 'databases/postgresql/src/script.ts',
    'migql/test/script/bookshop-script.sql'];

function filesOf(place: string): string[] {
    const full = path.join(ROOT, place);
    return fs.statSync(full).isDirectory() ? fs.readdirSync(full).filter(name => name.endsWith('.java')).map(name => path.join(full, name)) : [full];
}

/**
 * The text of the sources as a message is read: a text that the code puts together from pieces, `"…" + "…"` in Java and
 * `'…' || '…'` in the SQL of the script, is one text, and a quote inside a Java text stands without its backslash.
 */
export function flattened(source: string): string {
    return source.replace(/"\s*\+\s*"/g, '').replace(/'\s*\|\|\s*'/g, '').replace(/\\"/g, '"');
}

const code = SOURCES.flatMap(filesOf).map(file => flattened(fs.readFileSync(file, 'utf8'))).join('\n');

/** The blocks of the host pages that show a message of MIG-Ace as the code says it: each has the comment before it. */
function messages(): Array<{ page: string, text: string }> {
    return fs.readdirSync(HOST_PAGES).filter(name => name.endsWith('.md')).flatMap(page =>
        [...fs.readFileSync(path.join(HOST_PAGES, page), 'utf8').matchAll(/<!-- a message of MIG-Ace -->\n```text\n([^]*?)\n```/g)].map(([, text]) => ({ page, text })));
}

/** The pieces of a shown message between its placeholders `…`, which stand for a name, a fingerprint or a place. A piece of a few characters says nothing. */
const piecesOf = (text: string) => text.split('…').map(piece => piece.trim()).filter(piece => piece.length >= 12);

// M10.1-AC-05
describe('A message on a page of the host', () => {
    test('reads the pieces of a text as the one text that the code puts together', () => {
        expect(flattened('throw new X("The schema " + name() + " is empty: it has no ledger. "\n    + "Run \\"mig\\" first.");')).toBe('throw new X("The schema " + name() + " is empty: it has no ledger. Run "mig" first.");');
        expect(flattened("format('The schema %s is empty. ' ||\n    'This run changes nothing.', x)")).toBe("format('The schema %s is empty. This run changes nothing.', x)");
    });

    test('that the code does not say is found out: one word more or less in a piece is enough', () => {
        const said = 'The schema … holds no fingerprint: no run of a migration script has ended there without a failure. Run the migration script of this build first.';

        expect(piecesOf(said).filter(piece => !code.includes(piece))).toEqual([]);
        expect(piecesOf(said.replace('without a failure', 'without any failure')).filter(piece => !code.includes(piece))).toHaveLength(1);
        // A name, a fingerprint or a place stands behind a placeholder, and a piece of a few characters is not looked for.
        expect(piecesOf('The schema … is up to date: ….')).toEqual(['is up to date:']);
    });

    test('is marked on the page of the messages, many times', () => {
        expect(messages().filter(each => each.page === 'messages.md').length).toBeGreaterThanOrEqual(12);
    });

    test.each(messages().map(each => [`${each.page}: ${each.text.slice(0, 60)}`, each] as const))('%s… is said by the code, word for word between its placeholders', (_, each) => {
        expect(piecesOf(each.text).length).toBeGreaterThan(0);
        expect(piecesOf(each.text).filter(piece => !code.includes(piece))).toEqual([]);
    });
});
