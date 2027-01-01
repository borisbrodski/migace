import { describe, expect, test } from 'vitest';
import { clearDocuments } from 'langium/test';
import { TextDocument } from 'vscode-languageserver-textdocument';
import type { CodeAction } from 'vscode-languageserver';
import { SNIPPET_WITHOUT_UID } from '../../src/model/snippet.js';
import { newUid } from '../../src/model/uid.js';
import type { MigqlCodeActionProvider } from '../../src/lsp/migql-code-action-provider.js';
import { RENAME_WITHOUT_DESCRIPTION } from '../../src/validation/new-column.js';
import { createMigql, lines } from '../support.js';

const { services, validate } = createMigql();

/** The titles of the quick fixes for the problems of the text, and the text after the first one was applied. */
async function quickFix(text: string): Promise<{ titles: string[], fixed: string }> {
    const document = await validate(text);
    const diagnostics = document.diagnostics ?? [];
    const actions = await services.migql.lsp.CodeActionProvider!.getCodeActions(document, {
        textDocument: { uri: document.textDocument.uri },
        range: diagnostics[0].range,
        context: { diagnostics },
    }) as CodeAction[];
    const edits = actions[0]?.edit?.changes?.[document.textDocument.uri] ?? [];
    const fixed = TextDocument.applyEdits(document.textDocument, edits);
    // The corrected text takes the place of the original one.
    await clearDocuments(services.shared);
    return { titles: actions.map(action => action.title), fixed };
}

const NAME = 'migration: 20260302-0900-x';

describe('Quick fix: move a value into a literal block', () => {
    test('a statement with a # inside a text is moved below its key', async () => {
        const { titles, fixed } = await quickFix(lines(NAME, 'parts:', '  - p:', "      do: update t set a = 'x # y'", '      when: true'));

        expect(titles).toEqual(['Move the value into a literal block']);
        expect(fixed).toBe(lines(NAME, 'parts:', '  - p:', '      do: |', "        update t set a = 'x # y'", '      when: true'));
        expect(await validate(fixed)).toHaveNoIssues();
    });

    test('a text with a colon is moved below its key', async () => {
        const { fixed } = await quickFix(lines(NAME, 'doc: Note: the status moves into a table'));

        expect(fixed).toBe(lines(NAME, 'doc: |', '  Note: the status moves into a table'));
    });

    test('the value of a list item is indented below its key', async () => {
        const { fixed } = await quickFix(lines(NAME, 'parts:', '  - p:', '      do: delete from t', '      verify-after:', "        - none: t.a = 'x: y'"));

        expect(fixed).toBe(lines(NAME, 'parts:', '  - p:', '      do: delete from t', '      verify-after:', '        - none: |', "            t.a = 'x: y'"));
        expect(await validate(fixed)).toHaveNoIssues();
    });
});

// M7.21-AC-09
describe('Quick fix: move a statement of a list into a literal block', () => {
    test('a statement with a colon in a text is moved below its dash', async () => {
        const rename = [NAME, 'parts:', '  - p:', '      column-rename: { table: customer, from: mail, to: email }', '      new-column:'];

        const { titles, fixed } = await quickFix(lines(...rename, "        - alter table customer add column email varchar(255) default 'a: b'"));

        expect(titles).toEqual(['Move the value into a literal block']);
        expect(fixed).toBe(lines(...rename, '        - |', "          alter table customer add column email varchar(255) default 'a: b'"));
        expect(await validate(fixed)).toHaveNoIssues();
    });
});

describe('Quick fix: mark an open decision', () => {
    test('a part with a ? gets a todo', async () => {
        const { titles, fixed } = await quickFix(lines(NAME, 'parts:', '  - fill-existing:', '      do: update customer set loyalty_level = ?'));

        expect(titles).toEqual(['Add "todo" to the part']);
        expect(fixed).toBe(lines(NAME, 'parts:', '  - fill-existing:', '      todo: Decide the value', '      do: update customer set loyalty_level = ?'));
        expect(await validate(fixed)).toHaveNoIssues();
    });
});

// M3.2-AC-21
describe('Quick fix: replace a do by its action', () => {
    function part(...body: string[]): string {
        return lines(NAME, 'parts:', '  - p:', ...body.map(line => '      ' + line));
    }

    test.each([
        [['do: alter table customer alter column loyalty_level set not null'],
            ['column-set-not-null: { table: customer, column: loyalty_level }']],
        [['do: alter table customer rename column mail to "E Mail"'],
            ['column-rename: { table: customer, from: mail, to: "E Mail" }']],
        [['do: alter table review add constraint fk_review_book foreign key (book_id) references book'],
            ['constraint-add-foreign-key: { name: fk_review_book, table: review, columns: book_id, references: book }']],
        [['do: |', '  alter table review', '  add constraint fk_review_book foreign key (book_id) references book (id)'],
            ['constraint-add-foreign-key: { name: fk_review_book, table: review, columns: book_id, references: book, referenced-columns: id }']],
        // Found by the tester on 1 January 2027: the fix left the rule of a delete out, and called the action "the same result".
        [['do: alter table orders add constraint orders_book_fk foreign key (book_id) references book (id) on delete cascade'],
            ['constraint-add-foreign-key: { name: orders_book_fk, table: orders, columns: book_id, references: book, referenced-columns: id, on-delete: cascade }']],
        [['do: alter table orders add constraint orders_book_fk foreign key (book_id) references book on delete set null'],
            ['constraint-add-foreign-key: { name: orders_book_fk, table: orders, columns: book_id, references: book, on-delete: set null }']],
        [['do: alter table book_price add constraint fk foreign key (book_id, currency) references book_edition (book_id, currency)'],
            ['constraint-add-foreign-key:', '  name: fk', '  table: book_price', '  columns: [book_id, currency]', '  references: book_edition', '  referenced-columns: [book_id, currency]']],
        [['do: alter table book add constraint ck_book_price check (price_cents >= 0)'],
            ['constraint-add-check:', '  name: ck_book_price', '  table: book', '  check: price_cents >= 0']],
    ])('%j', async (before, after) => {
        const { titles, fixed } = await quickFix(part(...before, 'when: true'));

        expect(titles).toEqual([`Use the action "${after[0].split(':')[0]}"`]);
        expect(fixed).toBe(part(...after, 'when: true'));
        expect(await validate(fixed)).toHaveNoIssues();
    });

    test('a constraint without a name has no quick fix, because the action needs the name', async () => {
        const { titles } = await quickFix(part('do: alter table review add foreign key (book_id) references book'));

        expect(titles).toEqual([]);
    });
});

// M7.21-AC-12
describe('Quick fix: the description of the new column for a rename that has none', () => {
    const ITEMS = ['alter table customer add column email varchar(255) not null', 'create index ix_customer_mail on customer (email, name)',
        "postgresql: create index ix_customer_some on customer using btree (name) where ((email)::text <> 'a: b'::text)", "alter table customer add constraint ck_customer_mail check (email <> 'x # y')"];
    /** The finding that a language server with a database gives at the action, with the list that the part lacks. */
    const finding = (text: string, data: unknown = { newColumn: ITEMS }) => {
        const line = text.split('\n').findIndex(each => each.includes('column-rename:'));
        const character = text.split('\n')[line].indexOf('column-rename');
        return { range: { start: { line, character }, end: { line, character: character + 13 } }, message: 'The column has an index.', severity: 1 as const, code: RENAME_WITHOUT_DESCRIPTION, data };
    };

    async function fixed(text: string, data?: unknown): Promise<{ titles: string[], text: string }> {
        const document = await validate(text);
        const provider = services.migql.lsp.CodeActionProvider as MigqlCodeActionProvider;
        const actions = provider.getCodeActions(document, { textDocument: { uri: document.textDocument.uri }, range: finding(text).range, context: { diagnostics: [finding(text, data)] } });
        const result = { titles: actions.map(action => action.title), text: TextDocument.applyEdits(document.textDocument, actions[0]?.edit?.changes?.[document.textDocument.uri] ?? []) };
        await clearDocuments(services.shared);
        return result;
    }

    const LIST = [
        '      new-column:',
        '        - alter table customer add column email varchar(255) not null',
        '        - create index ix_customer_mail on customer (email, name)',
        '        - postgresql: |',
        "            create index ix_customer_some on customer using btree (name) where ((email)::text <> 'a: b'::text)",
        '        - |',
        "          alter table customer add constraint ck_customer_mail check (email <> 'x # y')",
    ];

    test('writes the list behind the action, each item as a statement, and in a literal block where YAML would read its line another way', async () => {
        const text = lines(NAME, 'parts:', '  - rename:', '      doc: The address gets its usual name', '      column-rename: { table: customer, from: mail, to: email }', '  - later:', '      do: delete from t');

        const found = await fixed(text);

        expect(found.titles).toEqual(['Write what the new column has: add "new-column"']);
        expect(found.text).toBe(lines(NAME, 'parts:', '  - rename:', '      doc: The address gets its usual name', '      column-rename: { table: customer, from: mail, to: email }', ...LIST, '  - later:', '      do: delete from t'));
        expect(await validate(found.text)).toHaveNoIssues();
    });

    test('writes it behind the parameters of an action in block form, and at the end of a file without a last line break', async () => {
        const block = ['      column-rename:', '        table: customer', '        from: mail', '        to: email'];

        expect((await fixed(lines(NAME, 'parts:', '  - rename:', ...block, '      doc: The address gets its usual name'))).text)
            .toBe(lines(NAME, 'parts:', '  - rename:', ...block, ...LIST, '      doc: The address gets its usual name'));
        expect((await fixed(lines(NAME, 'parts:', '  - rename:', ...block).trimEnd())).text).toBe(lines(NAME, 'parts:', '  - rename:', ...block, ...LIST).trimEnd());
    });

    test('has no quick fix where the finding brings no list', async () => {
        const text = lines(NAME, 'parts:', '  - rename:', '      column-rename: { table: customer, from: mail, to: email }');

        expect((await fixed(text, {})).titles).toEqual([]);
        // An empty list would be written as a key without a value, which is no snippet.
        expect((await fixed(text, { newColumn: [] })).titles).toEqual([]);
    });
});

// M8.1-AC-07
describe('Quick fix: a uid for a snippet without one', () => {
    /** The finding of mig compile for a snippet without a uid, which an editor shows at the name of the snippet. */
    const finding = (text: string) => ({ range: { start: { line: 0, character: text.indexOf(' ') + 1 }, end: { line: 0, character: text.indexOf('\n') } }, message: SNIPPET_WITHOUT_UID, severity: 1 as const });

    async function fixed(text: string): Promise<{ titles: string[], text: string }> {
        const document = await validate(text);
        const provider = services.migql.lsp.CodeActionProvider as MigqlCodeActionProvider;
        const actions = provider.getCodeActions(document, { textDocument: { uri: document.textDocument.uri }, range: finding(text).range, context: { diagnostics: [finding(text)] } });
        return { titles: actions.map(action => action.title), text: TextDocument.applyEdits(document.textDocument, actions[0]?.edit?.changes?.[document.textDocument.uri] ?? []) };
    }

    test('writes a new uid behind the name of the snippet', async () => {
        const text = lines(NAME, 'doc: Every order gets a note', 'parts:', '  - p:', '      do: delete from t');
        (services.migql.lsp.CodeActionProvider as MigqlCodeActionProvider).newUid = () => '01TESTUID00000000000000001';

        expect(await fixed(text)).toEqual({
            titles: ['Give the snippet a uid'],
            text: lines(NAME, 'uid: 01TESTUID00000000000000001', 'doc: Every order gets a note', 'parts:', '  - p:', '      do: delete from t'),
        });
    });

    test('a repair gets it too, and the uid is a new one each time', async () => {
        const text = lines('repair: 20260302-0900-x', 'parts:', '  - p:', '      do: delete from t');
        (services.migql.lsp.CodeActionProvider as MigqlCodeActionProvider).newUid = newUid;

        const one = (await fixed(text)).text.split('\n')[1];
        const other = (await fixed(text)).text.split('\n')[1];

        expect(one).toMatch(/^uid: [0-9A-HJKMNP-TV-Z]{26}$/);
        expect(other).not.toBe(one);
    });

    test('a snippet that has a uid is offered none, whatever the finding says', async () => {
        const text = lines(NAME, 'uid: 01JG0000000000000000000001', 'parts:', '  - p:', '      do: delete from t');

        expect((await fixed(text)).titles).toEqual([]);
    });
});

describe('Quick fix: nothing to offer', () => {
    test('a problem without a fix gets no quick fix', async () => {
        const { titles } = await quickFix(lines(NAME, 'parts:', '  - p:', '      do: delete t'));

        expect(titles).toEqual([]);
    });
});
