import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');

/** The pieces of code of a page that say where they are from: the comment `<!-- from <file> -->` and the block after it. */
function piecesOf(page: string): { file: string, code: string }[] {
    return [...page.matchAll(/<!-- from (\S+) -->\n```\w*\n([\s\S]*?)\n```/g)].map(match => ({ file: match[1], code: match[2] }));
}

// M9.4-AC-12
describe('The website page With Spring Boot', () => {
    const page = read('website/src/pages/docs/spring-boot.md');

    test('takes every piece of code from the sample: each stands in its file, letter for letter', () => {
        const pieces = piecesOf(page);

        expect(pieces.length).toBeGreaterThanOrEqual(9);
        for (const { file, code } of pieces) {
            expect(file.startsWith('samples/spring-boot-bookshop/'), file).toBe(true);
            expect(read(file).includes(code), `The page shows code that ${file} does not have:\n${code}`).toBe(true);
        }
    });

    test('has no block of Java, Kotlin, YAML or properties that does not say where it is from', () => {
        const blocks = [...page.matchAll(/```(java|kotlin|yaml|properties)\n/g)].length;

        expect(blocks).toBe(piecesOf(page).length);
    });

    test('shows the call at the start, the schema that Hibernate writes, and the snippet that mig make wrote', () => {
        const files = piecesOf(page).map(piece => piece.file.replace('samples/spring-boot-bookshop/', ''));

        expect(files).toContain('src/main/java/shop/DatabaseAtStart.java');
        expect(files).toContain('src/main/java/shop/GenerateSchema.java');
        expect(files.some(file => /^next-state\/src\/main\/migace\/migrations\/.*\.migql\.yaml$/.test(file))).toBe(true);
        expect(page).toContain('MigAce.forSchema(dataSource).migrateIfRequired();');
    });

    test('is in the navigation of the documentation', () => {
        expect(read('website/src/lib/nav.ts')).toContain("{ title: 'With Spring Boot', href: '/docs/spring-boot/' }");
    });
});
