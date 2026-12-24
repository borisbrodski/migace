import * as fs from 'node:fs';
import * as path from 'node:path';
import { PGLITE } from '@openbrod/migace-postgresql';
import { afterAll, describe, expect, test } from 'vitest';
import { ProjectsOfAnEditor } from '../src/ls-findings.js';
import { NamesOfAnEditor } from '../src/ls-names.js';
import { bookshopCopy, mig, temporaryFolder } from './support.js';

const NAME = '20261206-0900-order-note';
const part = (name: string, ...lines: string[]) => [`  - ${name}:`, ...lines.map(line => `      ${line}`)];
const snippet = (...parts: string[][]) => [`migration: ${NAME}`, 'uid: 01JG0000000000000000000009', 'parts:', ...parts.flat(), ''].join('\n');

/** Snippets that are broken by a name, each with the part that fails. */
const BROKEN: Array<[string, string, string]> = [
    ['a table that does not exist, in the second of three parts', 'fill', snippet(
        part('add-note', 'do: alter table orders add column note varchar(200)'), part('fill', 'do: update order_items set quantity = 1'), part('drop-note', 'do: alter table orders drop column note'))],
    ['a column that does not exist, in an update', 'double', snippet(part('double', 'do: update orders set total = total * 2'))],
    ['a column that does not exist, where a column is dropped', 'drop', snippet(
        part('add-note', 'do: alter table orders add column note varchar(200)'), part('fill', "do: update orders set note = 'x'"), part('drop', 'do: alter table orders drop column remark'))],
    ['a column that a later part adds', 'fill', snippet(part('fill', "do: update orders set note = 'x'"), part('add-note', 'do: alter table orders add column note varchar(200)'))],
    ['a column that an earlier part of the snippet dropped', 'fill', snippet(
        part('add-note', 'do: alter table orders add column note varchar(200)'), part('drop-note', 'do: alter table orders drop column note'), part('fill', "do: update orders set note = 'x'"))],
    ['a table that an earlier part of the snippet dropped', 'count', snippet(
        part('drop-review', 'do: drop table review'), part('count', 'do: delete from review where id = 0'))],
    ['native SQL with a table that does not exist', 'native-fill', snippet(
        part('add-note', 'do: alter table orders add column note varchar(200)'), part('native-fill', 'native:', '  postgresql: update orders set note = c.name from custmer c where c.id = orders.customer_id'))],
    ['a column of another table, in a query inside a statement', 'copy', snippet(
        part('add-note', 'do: alter table orders add column note varchar(200)'), part('copy', 'do: update orders o set note = (select c.nickname from customer c where c.id = o.customer_id)'))],
];

// The proofs of this file run in the process of the test and leave it large: the limit for the memory of a language server is not for it.
const names = new NamesOfAnEditor(PGLITE, new ProjectsOfAnEditor(PGLITE, { env: {}, home: temporaryFolder(), platform: 'linux', temporary: temporaryFolder() }), { memory: () => 0 });
afterAll(() => names.close());

// M8.2-AC-10
describe('A part that fails for a missing table or column', () => {
    test.each(BROKEN)('is reported by mig test and by the editor at the same part: %s', async (_, failing, text) => {
        const folder = bookshopCopy();
        const file = path.join(folder, 'migrations', `${NAME}.migql.yaml`);
        fs.writeFileSync(file, text);

        const proof = await mig(['test'], { cwd: folder });
        const found = await names.of(folder, file, () => undefined);

        // The proof names the part that failed, and what PostgreSQL said.
        expect(proof.code).toBe(1);
        const failed = /✗ (\S+), part (\S+) failed on baseline 1\.0\.0\n.*\n {4}ERROR: (?:relation|column) /s.exec(proof.stdout);
        expect(failed?.slice(1, 3), proof.stdout).toEqual([NAME, failing]);
        // The editor has one error, in the lines of that part.
        const errors = found.findings.filter(each => each.severity === 1);
        expect(errors, JSON.stringify(found.findings)).toHaveLength(1);
        const index = text.split('\n').findIndex(line => line === `  - ${failing}:`);
        const lines = found.parts.find(range => range.start.line === index)!;
        expect(errors[0].range.start.line).toBeGreaterThan(lines.start.line);
        expect(errors[0].range.start.line).toBeLessThanOrEqual(lines.end.line);
    }, 120_000);

    test('a snippet that the proof takes has no finding about names in the editor: every snippet of the bookshop', async () => {
        const folder = bookshopCopy();

        for (const file of fs.readdirSync(path.join(folder, 'migrations')).filter(name => name.endsWith('.migql.yaml'))) {
            const found = await names.of(folder, path.join(folder, 'migrations', file), () => undefined);

            expect(found.unchecked, file).toBeUndefined();
            expect(found.findings.filter(each => each.severity === 1), file).toEqual([]);
        }
    }, 120_000);
});
