import { describe, expect, test } from 'vitest';
import { expectCompletion, expectHover } from 'langium/test';
import { BOUNDS } from '../../src/expect-rows.js';
import { createMigql, lines } from '../support.js';

const { services } = createMigql();
const completion = expectCompletion(services.migql);
const hover = expectHover(services.migql);
const NAME = 'migration: 20260302-0900-x';
let count = 0;
const uri = () => `file:///expect-rows-${++count}/20260302-0900-x.migql.yaml`;
const part = (...entry: string[]) => lines(NAME, 'parts:', '  - p:', '      do: delete from t', ...entry.map(line => `      ${line}`));

async function offered(text: string): Promise<Array<[string, string | undefined]>> {
    let found: Array<[string, string | undefined]> = [];
    await completion({ text, index: 0, parseOptions: { documentUri: uri() }, assert: completions => {
        found = completions.items.map(item => [item.label, item.detail]);
    } });
    return found;
}

// M4.8-AC-28
describe('expect-rows in the editor', () => {
    test('the key describes the map of bounds', async () => {
        await hover({ text: part('expect-<|>rows: { at-most: 5 }'), index: 0, hover: /^How many rows the statement may change, as named bounds/, parseOptions: { documentUri: uri() } });
    });

    test.each(Object.keys(BOUNDS))('the bound %s shows its description', async bound => {
        await hover({ text: part(`expect-rows: { ${bound.slice(0, 2)}<|>${bound.slice(2)}: 5 }`), index: 0, hover: `**${bound}** of expect-rows\n\n${BOUNDS[bound]}`,
            parseOptions: { documentUri: uri() } });
    });

    test('completion offers the bounds that are not given, with their descriptions', async () => {
        expect(await offered(part('expect-rows:', '  at-least: 1', '  <|>'))).toEqual(
            Object.entries(BOUNDS).filter(([bound]) => bound !== 'at-least'));
        expect((await offered(part('expect-rows: { <|> }'))).map(([label]) => label)).toEqual(Object.keys(BOUNDS));
    });
});
