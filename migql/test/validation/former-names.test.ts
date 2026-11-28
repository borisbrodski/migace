import { describe, expect, test } from 'vitest';
import { isFormerNamesEntry } from '../../src/generated/ast.js';
import { partsOf } from '../../src/model/snippet.js';
import { createMigql, error, lines } from '../support.js';

const NAME = 'migration: 20260518-1000-order-status';

// M4.5-AC-01
describe('The key former-names', () => {
    test('a part takes one name or a list of names', async () => {
        const { parse } = createMigql();

        const document = await parse(lines(NAME, 'parts:',
            '  - link-status:', '      former-names: link-staus', '      do: delete from t',
            '  - add-status-id:', '      former-names: [add-status, add-id]', '      do: delete from u'));

        expect(document).toHaveNoErrors();
        const formerNames = partsOf(document.parseResult.value).map(part => part.entries.find(isFormerNamesEntry)?.names);
        expect(formerNames).toEqual([['link-staus'], ['add-status', 'add-id']]);
    });

    test('a snippet takes the same key for its earlier slugs', async () => {
        const { parse } = createMigql();

        const document = await parse(lines(NAME, 'former-names: [order-state, status]', 'parts:', '  - p:', '      do: delete from t'));

        expect(document).toHaveNoErrors();
        expect(document.parseResult.value.entries.find(isFormerNamesEntry)?.names).toEqual(['order-state', 'status']);
    });

    test('a list in a literal block is an error', async () => {
        const { parse } = createMigql();

        const document = await parse(lines(NAME, 'parts:', '  - p:', '      former-names: |', '        a', '      do: delete from t'));

        expect(document.parseResult.lexerErrors.map(problem => problem.message)).toEqual([
            '"former-names" takes one name or a list in square brackets, on the line of the key: former-names: [old-name, older-name].',
        ]);
    });
});

// M4.5-AC-02
describe('Former names that are errors', () => {
    test('the name of another part of the same snippet', async () => {
        const { parseMarked } = createMigql();

        const parsed = await parseMarked(lines(NAME, 'parts:', '  - link:', '      do: delete from t',
            '  - link-status:', '      former-names: <<{|link|}>>', '      do: delete from u'));

        expect(parsed).toHaveDocumentIssues([error('"link" is the name of another part of this snippet. A part cannot take the name of another part as a former name.', 0)]);
    });

    test('a name that two parts of one snippet claim', async () => {
        const { parseMarked } = createMigql();

        const parsed = await parseMarked(lines(NAME, 'parts:', '  - a:', '      former-names: <<{|old|}>>', '      do: delete from t',
            '  - b:', '      former-names: [x, <<{|old|}>>]', '      do: delete from u'));

        expect(parsed).toHaveDocumentIssues([
            error('The former name "old" is claimed by the parts "a" and "b". A former name belongs to one part only.', 0),
            error('The former name "old" is claimed by the parts "a" and "b". A former name belongs to one part only.', 1),
        ]);
    });

    test('the present name', async () => {
        const { parseMarked } = createMigql();

        const parsed = await parseMarked(lines('migration: 20260518-1000-order-status', 'former-names: <<{|order-status|}>>', 'parts:',
            '  - link:', '      former-names: <<{|link|}>>', '      do: delete from t'));

        expect(parsed).toHaveDocumentIssues([
            error('"order-status" is the present slug of this snippet. Remove it from former-names.', 0),
            error('"link" is the present name of this part. Remove it from former-names.', 1),
        ]);
    });

    test('the slug or a former slug of another snippet', async () => {
        const { parse, parseMarked } = createMigql();
        await parse(lines('migration: 20260301-0900-order-state', 'parts:', '  - p:', '      do: delete from t'));
        await parse(lines('migration: 20260302-0900-status-codes', 'former-names: codes', 'parts:', '  - p:', '      do: delete from t'));

        const parsed = await parseMarked(lines(NAME, 'former-names: [<<{|order-state|}>>, <<{|codes|}>>]', 'parts:', '  - p:', '      do: delete from t'));

        expect(parsed).toHaveDocumentIssues([
            error('The former name "order-state" is the slug of 20260301-0900-order-state.migql.yaml. A former name of a snippet cannot be the slug of another one.', 0),
            error('The former name "codes" is also a former name of 20260302-0900-status-codes.migql.yaml. A former name belongs to one snippet only.', 1),
        ]);
    });
});
