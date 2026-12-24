import { DocumentState } from 'langium';
import { describe, expect, test } from 'vitest';
import type { Diagnostic } from 'vscode-languageserver';
import { DiagnosticSeverity } from 'vscode-languageserver';
import { createMigql, lines } from '../support.js';

const { services, validate } = createMigql();
const findings = services.migql.validation.ProjectFindings;

const SNIPPET = lines('migration: 20260302-0900-order-note', 'uid: 01JG0000000000000000000001', 'parts:', '  - add-note:', '      do: alter table orders add column note varchar(200)');
const at = (line: number, character: number, message: string, severity: DiagnosticSeverity = DiagnosticSeverity.Error): Diagnostic =>
    ({ range: { start: { line, character }, end: { line, character: character + 1 } }, message, severity, source: 'migql' });

/** The findings that an editor shows for a file once the file is checked again. */
async function shown(uri: string): Promise<string[]> {
    const document = services.shared.workspace.LangiumDocuments.all.find(each => each.uri.toString() === uri)!;
    services.shared.workspace.DocumentBuilder.resetToState(document, DocumentState.IndexedReferences);
    await services.shared.workspace.DocumentBuilder.build([document], { validation: true });
    return (document.diagnostics ?? []).map(each => `${each.range.start.line + 1}:${each.range.start.character + 1} ${each.severity === DiagnosticSeverity.Error ? 'error' : 'warning'}: ${each.message}`);
}

// M8.1-AC-06
describe('The findings of the whole project in the checks of a file', () => {
    test('a file has none until somebody gives them', async () => {
        const document = await validate(SNIPPET);

        expect(document.diagnostics).toEqual([]);
        expect(findings.of(document.uri.toString())).toEqual([]);
    });

    test('are shown with the findings of the file, and are gone when they are taken away', async () => {
        const uri = (await validate(SNIPPET)).uri.toString();

        const changed = findings.set([uri], new Map([[uri, [at(0, 11, 'the snippet has no uid.'), at(3, 4, 'this part does nothing.', DiagnosticSeverity.Warning)]]]));
        expect(changed).toEqual([uri]);
        expect(await shown(uri)).toEqual(['1:12 error: the snippet has no uid.', '4:5 warning: this part does nothing.']);

        expect(findings.set([uri], new Map())).toEqual([uri]);
        expect(await shown(uri)).toEqual([]);
    });

    test('a finding that the checks of the file give already is not shown twice', async () => {
        const document = await validate(SNIPPET.replace('varchar(200)', '?'));
        const uri = document.uri.toString();
        const [own] = document.diagnostics!;

        findings.set([uri], new Map([[uri, [{ ...own, source: 'mig compile' }, at(0, 11, 'the snippet has no uid.')]]]));

        expect((await shown(uri)).filter(each => each.includes(own.message))).toHaveLength(1);
        expect(await shown(uri)).toContain('1:12 error: the snippet has no uid.');
    });

    test('the same text at another place is another finding, and is shown', async () => {
        const document = await validate(SNIPPET.replace('varchar(200)', '?'));
        const uri = document.uri.toString();
        const [own] = document.diagnostics!;
        const elsewhere = { ...own, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 9 } } };

        findings.set([uri], new Map([[uri, [elsewhere]]]));

        expect((await shown(uri)).filter(each => each.includes(own.message))).toHaveLength(2);
    });

    test('names the files whose findings are others than before, and only those', async () => {
        const one = (await validate(SNIPPET)).uri.toString();
        const other = (await validate(SNIPPET.replace('order-note', 'order-hint').replace('0001', '0002'))).uri.toString();
        const finding = at(0, 11, 'the snippet has no uid.');

        expect(findings.set([one, other], new Map([[one, [finding]]]))).toEqual([one]);
        expect(findings.set([one, other], new Map([[one, [finding]]]))).toEqual([]);
        expect(findings.set([one, other], new Map([[one, [finding]], [other, [finding]]]))).toEqual([other]);
        // The files of another project keep theirs.
        expect(findings.set([other], new Map())).toEqual([other]);
        expect(findings.of(one)).toEqual([finding]);
    });
});

// M8.2-AC-03
describe('The findings about names in the checks of a file', () => {
    test('stand behind the findings of the project, in a store of their own: one can change without the other', async () => {
        const uri = (await validate(SNIPPET)).uri.toString();
        const names = services.migql.validation.NameFindings;
        findings.set([uri], new Map([[uri, [at(0, 11, 'the snippet has no uid.')]]]));

        expect(names.set([uri], new Map([[uri, [at(4, 22, 'The table orders does not exist when this part runs.')]]]))).toEqual([uri]);
        expect(await shown(uri)).toEqual(['1:12 error: the snippet has no uid.', '5:23 error: The table orders does not exist when this part runs.']);

        findings.set([uri], new Map());
        expect(await shown(uri)).toEqual(['5:23 error: The table orders does not exist when this part runs.']);
        names.set([uri], new Map());
        expect(await shown(uri)).toEqual([]);
    });
});

// The owner, 24 December 2026: an edit of an earlier snippet can break a later one, and the later one says so.
describe('The findings that an edit of an earlier snippet left in a file', () => {
    test('have a store of their own; what the names of the file itself say too is shown once', async () => {
        const uri = (await validate(SNIPPET)).uri.toString();
        const [names, behind] = [services.migql.validation.NameFindings, services.migql.validation.BehindFindings];
        const missing = at(4, 22, 'The table orders does not exist when this part runs.');

        expect(behind.set([uri], new Map([[uri, [missing]]]))).toEqual([uri]);
        expect(await shown(uri)).toEqual(['5:23 error: The table orders does not exist when this part runs.']);

        names.set([uri], new Map([[uri, [missing, at(2, 4, 'Whether this part runs depends on rows.')]]]));
        expect(await shown(uri)).toEqual(['5:23 error: The table orders does not exist when this part runs.', '3:5 error: Whether this part runs depends on rows.']);
        names.set([uri], new Map());
        behind.set([uri], new Map());
        expect(await shown(uri)).toEqual([]);
    });
});

