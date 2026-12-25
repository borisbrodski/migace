import { fileURLToPath } from 'node:url';
import { loadModule } from 'libpg-query';
import { describe, expect, test } from 'vitest';
import { partProblemsOf } from '../../generators/postgresql/plan.js';
import { readSchemaFolder } from '../../generators/postgresql/schema-folder.js';
import { partsOf } from '../../src/model/snippet.js';
import { createMigql } from '../support.js';
import { notBuiltYet, websiteExamples } from './website-examples.js';

const { parse } = createMigql();

await loadModule();
const BOOKSHOP_OBJECTS = readSchemaFolder(fileURLToPath(new URL('../../../examples/bookshop/schema', import.meta.url))).objects;

const examples = websiteExamples();
const snippets = examples.filter(example => example.kind !== 'settings' && example.kind !== 'runner');

// M1-AC-29, M3.2-AC-19, M4.5-AC-17
describe('Examples of the website', () => {
    test('the website shows complete snippets, fragments with parts, fragments with keys, and settings', () => {
        const count = (kind: string) => examples.filter(example => example.kind === kind).length;

        expect({ snippet: count('snippet'), parts: count('parts'), keys: count('keys'), settings: count('settings'), runner: count('runner') })
            .toEqual({ snippet: 22, parts: 47, keys: 18, settings: 14, runner: 2 });
    });

    for (const example of snippets) {
        const reason = notBuiltYet(example);
        if (reason) {
            test.skip(`${example.title} (${reason})`, () => undefined);
            continue;
        }
        test(`${example.title} parses`, async () => {
            const document = await parse(example.text);

            expect(document).toHaveNoErrors();
            // M4.6-AC-13: no example uses a view, a function or a procedure of the bookshop's schema/.
            // M5.5-AC-06: no native part changes a view, a function, a procedure or a trigger, or uses cascade.
            expect(partsOf(document.parseResult.value).flatMap(part => partProblemsOf(part, BOOKSHOP_OBJECTS))).toEqual([]);
        });
    }
});
