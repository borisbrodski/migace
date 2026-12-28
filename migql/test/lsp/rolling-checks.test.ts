import * as fs from 'node:fs';
import * as path from 'node:path';
import { URI } from 'langium';
import { NodeFileSystem } from 'langium/node';
import { afterEach, describe, expect, test } from 'vitest';
import { TextDocument } from 'vscode-languageserver-textdocument';
import type { CodeAction } from 'vscode-languageserver';
import { DiagnosticSeverity } from 'vscode-languageserver';
import { createMigqlServices } from '../../src/migql-module.js';
import { GENERATED_INSTEAD, GENERATED_INSTEAD_PAGE } from '../../src/constructs/generated-instead.js';
import { IssueCodes } from '../../src/validation/migql-validator.js';
import { lines } from '../support.js';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';

const folders: string[] = [];
afterEach(() => {
    for (const folder of folders.splice(0)) {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});

const FILE = 'migrations/20260518-1000-orders.migql.yaml';
const HEAD = ['migration: 20260518-1000-orders', 'uid: 01JG1D5R8Y3B6F9J2L4N7Q0T3W', 'parts:'];
const ROLLING = 'ha:\n  enabled: true\n';

/** What an editor shows for a snippet with the given parts in a project with the given project file, and the text after the first quick fix. */
async function inEditor(parts: string[], projectFile: string | 'no project' = ROLLING, editor = true, file = FILE, types?: Record<string, Record<string, string>>): Promise<{ shown: string[], titles: string[], fixed: string, codes: unknown[] }> {
    const folder = temporaryFolder('migql-rolling-');
    folders.push(folder);
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    if (projectFile !== 'no project') {
        fs.writeFileSync(path.join(folder, 'migace.yaml'), projectFile);
    }
    fs.writeFileSync(path.join(folder, file), lines(...HEAD, ...parts));
    const { shared, migql } = createMigqlServices(NodeFileSystem);
    migql.validation.EditorChecks.enabled = editor;
    const document = await shared.workspace.LangiumDocuments.getOrCreateDocument(URI.file(path.join(folder, file)));
    if (types) {
        // The names that somebody has worked out for the file: the tables with the columns and their types, the same before every part.
        const names = new Map(Object.entries(types).map(([table, columns]) => [table, new Map(Object.entries(columns))]));
        migql.lsp.NamesOfParts.set(document.uri.toString(), { parts: [{ start: { line: 3, character: 0 }, end: { line: 1000, character: 0 } }], before: [names] });
    }
    await shared.workspace.DocumentBuilder.build([document], { validation: true });
    const diagnostics = document.diagnostics ?? [];
    const actions = diagnostics.length === 0 ? [] : await migql.lsp.CodeActionProvider!.getCodeActions(document, {
        textDocument: { uri: document.textDocument.uri }, range: diagnostics[0].range, context: { diagnostics: [diagnostics[0]] },
    }) as CodeAction[];
    return {
        shown: diagnostics.map(each => `${each.range.start.line + 1}:${each.range.start.character + 1} ${each.severity === DiagnosticSeverity.Warning ? 'warning' : each.severity === DiagnosticSeverity.Information ? 'information' : 'error'}: ${each.message}`),
        codes: diagnostics.map(each => each.code),
        titles: actions.map(action => action.title),
        fixed: TextDocument.applyEdits(document.textDocument, actions[0]?.edit?.changes?.[document.textDocument.uri] ?? []),
    };
}

const DECIDES = ' "mig test" decides: when its proof of the rolling upgrade refuses the part, the part belongs in the phase finish.';
const START = 'This part runs in the phase start, while instances of the release before still run, and it ';
const part = (name: string, ...entries: string[]) => [`  - ${name}:`, ...entries.map(entry => `      ${entry}`)];

// M8.1-AC-08
describe('The simple checks of a start part in a project with rolling upgrades', () => {
    test('a drop of a table is a warning at the statement, which says that mig test decides', async () => {
        const { shown, codes } = await inEditor(part('drop-archive', 'do: drop table order_archive'));

        expect(shown).toEqual([`5:11 warning: ${START}drops the table order_archive, which they may still use.${DECIDES}`]);
        expect(codes).toEqual([IssueCodes.StartPartMayBreakOlder]);
    });

    test('another name for a column with the statement of SQL is one, and names the action that keeps both names', async () => {
        const { shown } = await inEditor(part('rename', 'do: alter table orders rename column note to remark'));

        expect(shown.filter(each => each.includes('phase start'))).toEqual([
            `5:11 warning: ${START}gives the column orders.note another name, which they do not know. The action "column-rename" keeps both names until the phase finish.${DECIDES}`,
        ]);
    });

    test('a mandatory rule is one, as a statement and as the action', async () => {
        const mandatory = `${START}makes the column orders.note mandatory, while they may still write a row without a value.${DECIDES}`;

        expect((await inEditor(part('mandatory', 'do: alter table orders alter column note set not null'))).shown.filter(each => each.includes('phase start'))).toEqual([`5:11 warning: ${mandatory}`]);
        expect((await inEditor(part('mandatory', 'column-set-not-null: { table: orders, column: note }'))).shown).toEqual([`5:7 warning: ${mandatory}`]);
    });

    // M7.16-AC-06
    // M7.21-AC-19
    describe('native SQL that builds an index', () => {
        const HOLDS = (what: string) => `This part runs in the phase start, while the application writes, and its statement builds ${what} under a lock that holds every write to the table up until the index is built. `
            + 'Native SQL is sent as it is written. Write "create index concurrently", or build a unique index that way first and let the constraint take it with "using index". '
            + 'See https://migace.openbrod.org/docs/zero-downtime#what-mig-ace-generates-instead';

        test('is a warning at the statement of the database, with what it builds and how to write it', async () => {
            const { shown, codes } = await inEditor(part('index', 'native:', '  postgresql: create index ix_orders_note on orders (lower(note))'));

            expect(shown).toEqual([`6:21 warning: ${HOLDS('an index')}`]);
            expect(codes).toEqual([IssueCodes.NativeIndexHoldsWritesUp]);
            expect((await inEditor(part('unique', 'native:', '  postgresql: alter table orders add constraint uq_orders_note unique (note)'))).shown).toEqual([`6:21 warning: ${HOLDS('a unique constraint')}`]);
            expect((await inEditor(part('key', 'native:', '  postgresql: alter table orders add primary key (id)'))).shown).toEqual([`6:21 warning: ${HOLDS('a primary key')}`]);
        });

        test('is none where the statement lets the application write, in a part of the phase finish, in a project without rolling upgrades, and outside an editor', async () => {
            const blocking = part('index', 'native:', '  postgresql: create index ix_orders_note on orders (note)');

            expect((await inEditor(part('index', 'native:', '  postgresql: create index concurrently ix_orders_note on orders (note)'))).shown).toEqual([]);
            expect((await inEditor(part('unique', 'native:', '  postgresql: alter table orders add constraint uq_orders_note unique using index ix_orders_note'))).shown).toEqual([]);
            expect((await inEditor([...blocking, '      phase: finish'])).shown).toEqual([]);
            expect((await inEditor(blocking, '')).shown).toEqual([]);
            expect((await inEditor(blocking, ROLLING, false)).shown).toEqual([]);
        });
    });

    describe('a narrower type for a column, where the editor knows the type that the column has', () => {
        const TYPES = { orders: { id: 'bigint', note: 'character varying(200)', total: 'numeric(10,2)' } };
        const narrowed = (statement: string, phase: string[] = []) => inEditor(part('narrow', `do: ${statement}`, ...phase), ROLLING, true, FILE, TYPES);

        test('is a warning at the statement, with both types, and the quick fix moves the part to the phase finish', async () => {
            const { shown, codes, titles } = await narrowed('alter table orders alter column note type varchar(100)');

            expect(shown).toEqual([`5:11 warning: ${START}gives the column orders.note a narrower type, varchar(100) where it has character varying(200): a value that they still write may not fit.${DECIDES}`]);
            expect(codes).toEqual([IssueCodes.StartPartMayBreakOlder]);
            expect(titles).toEqual(['Move the part to the phase finish: add "phase: finish"']);
            expect((await narrowed('alter table orders alter column id set data type integer')).shown).toEqual([
                `5:11 warning: ${START}gives the column orders.id a narrower type, integer where it has bigint: a value that they still write may not fit.${DECIDES}`]);
        });

        test('a wider type, the same type and a type of another kind have none; neither has a part of the phase finish', async () => {
            expect((await narrowed('alter table orders alter column note type varchar(400)')).shown).toEqual([]);
            expect((await narrowed('alter table orders alter column total type numeric(10,2)')).shown).toEqual([]);
            expect((await narrowed('alter table orders alter column note type integer')).shown).toEqual([]);
            expect((await narrowed('alter table orders alter column note type varchar(100)', ['phase: finish'])).shown).toEqual([]);
        });

        test('without the names nothing is said: not for a column that the editor does not know, and not while no names are worked out', async () => {
            expect((await narrowed('alter table orders alter column remark type varchar(1)')).shown).toEqual([]);
            expect((await narrowed('alter table customer alter column note type varchar(1)')).shown).toEqual([]);
            expect((await inEditor(part('narrow', 'do: alter table orders alter column note type varchar(100)'))).shown).toEqual([]);
        });
    });

    test('a part of the phase finish has none', async () => {
        expect((await inEditor(part('drop-archive', 'do: drop table order_archive', 'phase: finish'))).shown).toEqual([]);
    });

    test('what the build spreads over the two phases itself has no warning: the drop of a column, and the action column-rename', async () => {
        expect((await inEditor(part('drop', 'do: alter table orders drop column note'))).shown.filter(each => each.includes('warning'))).toEqual([]);
        expect((await inEditor(part('rename', 'column-rename: { table: orders, from: note, to: remark }'))).shown.filter(each => each.includes('warning'))).toEqual([]);
    });

    test('statements that take nothing away have none', async () => {
        expect((await inEditor([
            ...part('add', 'do: alter table orders add column note varchar(200)'), ...part('index', 'do: create index concurrently ix_orders_note on orders (note)'),
            ...part('optional', 'do: alter table orders alter column note drop not null'), ...part('fill', "do: update orders set note = 'none' where note is null"),
        ])).shown).toEqual([]);
    });

    test('a project without rolling upgrades gets none, and neither does a snippet in no project', async () => {
        const drop = part('drop-archive', 'do: drop table order_archive');

        expect((await inEditor(drop, 'dialects: [postgresql]\n')).shown).toEqual([]);
        expect((await inEditor(drop, 'ha:\n  enabled: false\n')).shown).toEqual([]);
        expect((await inEditor(drop, '')).shown).toEqual([]);
        expect((await inEditor(drop, 'ha: [not, a, map\n')).shown).toEqual([]);
        expect((await inEditor(drop, 'no project')).shown).toEqual([]);
    });

    // M8.1-AC-10
    test('an archived snippet is no active snippet: every database has run it, and it gets none', async () => {
        const drop = part('drop-archive', 'do: drop table order_archive');

        expect((await inEditor(drop, ROLLING, true, 'archive/2026/20260518-1000-orders.migql.yaml')).shown).toEqual([]);
        expect((await inEditor(drop, `${ROLLING}archive: db/old/\n`, true, 'db/old/20260518-1000-orders.migql.yaml')).shown).toEqual([]);
        // With another folder for the archive, a folder that is only called "archive" holds active snippets.
        expect((await inEditor(drop, `${ROLLING}archive: db/old\nmigrations: archive\n`, true, 'archive/20260518-1000-orders.migql.yaml')).shown).toHaveLength(1);
    });

    test('they are checks of an editor: a command that reads the project does not make them', async () => {
        expect((await inEditor(part('drop-archive', 'do: drop table order_archive'), ROLLING, false)).shown).toEqual([]);
    });
});

// M8.1-AC-08
describe('Quick fix: the phase finish for a part', () => {
    test('adds "phase: finish" behind the last entry of the part, and the warning is gone', async () => {
        const { titles, fixed } = await inEditor([...part('drop-archive', 'doc: Nobody reads the archive any more', 'do: drop table order_archive'), ...part('next', 'do: delete from orders')]);

        expect(titles).toEqual(['Move the part to the phase finish: add "phase: finish"']);
        expect(fixed).toBe(lines(...HEAD, ...part('drop-archive', 'doc: Nobody reads the archive any more', 'do: drop table order_archive', 'phase: finish'), ...part('next', 'do: delete from orders')));
    });

    test('a statement in a block keeps its lines, and the key comes behind them', async () => {
        const { fixed } = await inEditor(part('drop-archive', 'do: |', '  drop table', '    order_archive'));

        expect(fixed).toBe(lines(...HEAD, ...part('drop-archive', 'do: |', '  drop table', '    order_archive', 'phase: finish')));
    });

    test('behind a block the key comes before the next part, not into it', async () => {
        const { fixed } = await inEditor([...part('drop-archive', 'do: |', '  drop table', '    order_archive'), ...part('next', 'do: delete from orders')]);

        expect(fixed).toBe(lines(...HEAD, ...part('drop-archive', 'do: |', '  drop table', '    order_archive', 'phase: finish'), ...part('next', 'do: delete from orders')));
    });
});

// M7.17-AC-16
describe('Where a project with rolling upgrades gets something else than the part says', () => {
    const SEE = ` See ${GENERATED_INSTEAD_PAGE}`;

    test('the editor says so at the operation, as information: what is generated, why, and where the documentation says more', async () => {
        expect((await inEditor(part('rename', 'column-rename: { table: orders, from: note, to: remark }'))).shown).toEqual([`5:7 information: ${GENERATED_INSTEAD['column-rename']}${SEE}`]);
        expect((await inEditor(part('drop', 'do: alter table orders drop column note'))).shown).toEqual([`5:11 information: ${GENERATED_INSTEAD['drop-column']}${SEE}`]);
        expect((await inEditor(part('index', 'do: create unique index ix_orders_note on orders (note)'))).shown).toEqual([`5:11 information: ${GENERATED_INSTEAD['create-index']}${SEE}`]);
        expect((await inEditor(part('unique', 'do: alter table orders add constraint uq_note unique (note)'))).shown).toEqual([`5:11 information: ${GENERATED_INSTEAD['add-unique']}${SEE}`]);
        // M7.21-AC-17, M7.21-AC-18
        expect((await inEditor(part('code', 'do: alter table orders add column code varchar(10) unique'))).shown).toEqual([`5:11 information: ${GENERATED_INSTEAD['add-unique-column']}${SEE}`]);
        expect((await inEditor(part('key', 'do: alter table orders add constraint pk_orders primary key (id)'))).shown).toEqual([`5:11 information: ${GENERATED_INSTEAD['add-primary-key']}${SEE}`]);
        // A column without the word, and a check constraint, are generated as written.
        expect((await inEditor(part('plain', 'do: alter table orders add column code varchar(10)'))).shown).toEqual([]);
    });

    test('the finding has a code of its own, and no quick fix', async () => {
        const { codes, titles } = await inEditor(part('drop', 'do: alter table orders drop column note'));

        expect(codes).toEqual([IssueCodes.GeneratedInstead]);
        expect(titles).toEqual([]);
    });

    test('nothing is said where the part is generated as written: in the phase finish, for an index that the author builds concurrently, and for every other statement', async () => {
        expect((await inEditor(part('drop', 'do: alter table orders drop column note', 'phase: finish'))).shown).toEqual([]);
        expect((await inEditor(part('index', 'do: create index ix_orders_note on orders (note)', 'phase: finish'))).shown).toEqual([]);
        expect((await inEditor(part('index', 'do: create index concurrently ix_orders_note on orders (note)'))).shown).toEqual([]);
        expect((await inEditor(part('optional', 'do: alter table orders alter column note drop not null'))).shown).toEqual([]);
        expect((await inEditor(part('add', 'do: alter table orders add column note varchar(200)'))).shown).toEqual([]);
    });

    test('nothing is said without rolling upgrades, and nothing by a command', async () => {
        const drop = part('drop', 'do: alter table orders drop column note');

        expect((await inEditor(drop, 'dialects: [postgresql]\n')).shown).toEqual([]);
        expect((await inEditor(drop, ROLLING, false)).shown).toEqual([]);
    });
});
