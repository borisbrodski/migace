import { describe, expect, test } from 'vitest';
import { isAlterTable, isCreateIndex, isNewColumnEntry } from '../../src/generated/ast.js';
import { partsOf } from '../../src/model/snippet.js';
import { createMigql, lines } from '../support.js';

const { parseMarked, tokens, lexerErrors } = createMigql();

const NAME = 'migration: 20260302-0900-x';
const RENAME = 'column-rename: { table: customer, from: mail, to: email }';

function part(...body: string[]): string {
    return lines(NAME, 'parts:', '  - p:', ...body.map(line => '      ' + line));
}

/** The tokens of the part, from the key `new-column:` on. */
const ofTheList = (...body: string[]) => {
    const all = tokens(part(RENAME, ...body));
    return all.slice(all.indexOf('new-column:'));
};
/** The tokens of a statement, as the key `do` gives them. */
const ofStatement = (statement: string) => {
    const all = tokens(part('do: |', `  ${statement}`));
    return all.slice(all.indexOf('do:') + 1, -3);
};

// M7.21-AC-09
describe('new-column: the description of the new column of a rename, as a list of statements', () => {
    test('an item of the list is a statement, with the tokens that it has under do', () => {
        const add = 'alter table customer add column email varchar(255) not null default \'\'';
        const index = 'create index ix_customer_email on customer (email)';

        expect(ofStatement(add).slice(0, 2)).toEqual(['alter', 'table']);
        expect(ofTheList('new-column:', `  - ${add}`, `  - ${index}`)).toEqual([
            'new-column:', 'INDENT()',
            'DASH(-)', ...ofStatement(add), 'EOL()',
            'DASH(-)', ...ofStatement(index), 'EOL()',
            'DEDENT()', 'DEDENT()', 'DEDENT()',
        ]);
    });

    test('an item with the name of a database is SQL of that database, kept as it is written', () => {
        expect(ofTheList('new-column:', '  - postgresql: create index ix_customer_email_lower on customer (lower(email)) where email is not null')).toEqual([
            'new-column:', 'INDENT()',
            'DASH(-)', 'NAME(postgresql)', ':', 'TEXT(create index ix_customer_email_lower on customer (lower(email)) where email is not null)', 'EOL()',
            'DEDENT()', 'DEDENT()', 'DEDENT()',
        ]);
    });

    test('a statement that YAML would read differently stands in a literal block', () => {
        const add = "alter table customer add column email varchar(255) default 'a: b'";

        expect(lexerErrors(part(RENAME, 'new-column:', `  - ${add}`))).toEqual([
            'YAML does not allow ": " inside a value that stands on the line of its key. Use a literal block: write | after the dash and the statement on the lines below it.@6:72+1',
        ]);
        expect(ofTheList('new-column:', '  - |', `    ${add}`)).toEqual(['new-column:', 'INDENT()', 'DASH(-)', ...ofStatement(add), 'EOL()', 'DEDENT()', 'DEDENT()', 'DEDENT()']);
    });

    test('the part has the list beside its rename, each item with its statement or its SQL', async () => {
        const parsed = await parseMarked(part(RENAME, 'new-column:',
            '  - alter table customer add column email varchar(255) not null',
            '  - create unique index ix_customer_email on customer (email)',
            '  - postgresql: create index ix_customer_email_lower on customer (lower(email))'));

        expect(parsed).toHaveNoIssues();
        const [entry] = partsOf(parsed.document.parseResult.value as never)[0].entries.filter(isNewColumnEntry);
        expect(entry.items.map(item => item.statement?.$type ?? `${item.dialect}: ${item.sql}`)).toEqual([
            'AlterTable', 'CreateIndex', 'postgresql: create index ix_customer_email_lower on customer (lower(email))',
        ]);
        expect(isAlterTable(entry.items[0].statement) && isCreateIndex(entry.items[1].statement)).toBe(true);
    });
});
