import { type AstNode, AstUtils, CstUtils, GrammarUtils, type IndexManager, UriUtils, type ValidationAcceptor, type ValidationChecks } from 'langium';
import type { Range } from 'vscode-languageserver-types';
import { closeNames } from '@openbrod/migace-core';
import type {
    ActionEntry, ColumnValue, DataType, DeleteRule, DoEntry, ExpectRowsEntry, Expression, FormerNamesEntry, FlowMap, FunctionCall, LetDefinition, MigqlAstType, NameEntry, NameList, NameRef, Part, PartEntry, PartsEntry,
    Placeholder, RanCondition, RemovedEnsureColumn, RemovedRenameColumn, Snippet, TestRow, TypeValue, UidEntry, UpsertEntry,
} from '../generated/ast.js';
import {
    isActionEntry, isAsEntry, isBatchEntry, isColumnRef, isColumnReferences, isFillEntry, isRowEntry, isTableEntry, isTestdataEntry, isColumnValue, isDeleteRule, isDoEntry, isForeignKey, isFormerNamesEntry, isFlowMap, isInsertEntry, isIntoEntry, isKeyEntry, isNameEntry, isNameList, isNameRef, isNativeEntry,
    isLetDefinition, isNegativeExpression, isNumberLiteral, isPart, isRequiresDowntimeEntry, isRowsEntry, isSnippet, isStopEntry, isTodoEntry,
    isUpsertEntry, isWhenEntry,
} from '../generated/ast.js';
import { type ParameterKind, parameterList } from '../actions/catalogue.js';
import { actionForStatement } from '../actions/from-statement.js';
import { actionName, actionOf, asBoolean, asName, asNames, asType, parameter, parametersOf, typeSpecOf } from '../actions/parameters.js';
import { narrower } from './narrower-type.js';
import { knownType } from '../types.js';
import { FUNCTIONS, mainFunction } from '../functions.js';
import type { MigqlServices } from '../migql-module.js';
import { sameName } from '../model/names.js';
import { isConditionName } from '../references/names.js';
import { boundProblems } from '../expect-rows.js';
import { GENERATED_INSTEAD_PAGE, generatedInstead, generatedInsteadText } from '../constructs/generated-instead.js';
import { indexThatHoldsWritesUp } from './index-that-holds-writes-up.js';
import { checkNewColumn } from './new-column.js';
import { nameEntry, partsOf, phaseOf, slugOf } from '../model/snippet.js';

export function registerValidationChecks(services: MigqlServices): void {
    const validator = services.validation.MigqlValidator;
    const checks: ValidationChecks<MigqlAstType> = {
        Snippet: [validator.checkSnippetHasOneName, validator.checkKeysAppearOnce, validator.checkSnippetHasNoCondition, validator.checkTestData, validator.checkReleasedParts],
        RanCondition: validator.checkRanNamesAnEarlierPart,
        NameEntry: [validator.checkFormOfName, validator.checkFileName, validator.checkSlugIsUnique],
        UidEntry: validator.checkUidIsUnique,
        FormerNamesEntry: validator.checkFormerNames,
        ExpectRowsEntry: validator.checkExpectRows,
        PartsEntry: [validator.checkPartNamesAreUnique, validator.checkStartPartsComeFirst],
        Part: [validator.checkPartHasOneOperation, validator.checkKeysAppearOnce, validator.checkStartPartKeepsTheReleaseBeforeWorking],
        UpsertEntry: validator.checkUpsert,
        FlowMap: validator.checkFlowMapHoldsSimpleValues,
        FunctionCall: validator.checkFunctionIsKnown,
        ActionEntry: validator.checkActionParameters,
        NewColumnEntry: checkNewColumn,
        DoEntry: validator.checkDoHasNoAction,
        NameList: validator.checkNameListIsColumns,
        DeleteRule: validator.checkDeleteRuleHasItsPlace,
        DataType: validator.checkTimeZoneBelongsToTime,
        TypeValue: [validator.checkTimeZoneBelongsToTime, validator.checkTypeValueHasItsPlace],
        RemovedEnsureColumn: validator.checkEnsureColumnIsAnAction,
        RemovedRenameColumn: validator.checkRenameColumnIsAnAction,
        LetDefinition: validator.checkDefinitionDoesNotUseItself,
        Placeholder: validator.checkPlaceholderHasTodo,
    };
    services.validation.ValidationRegistry.register(checks, validator);
}

/** Codes of the problems for which the editor offers a quick fix. */
export const IssueCodes = {
    PlaceholderWithoutTodo: 'migql.placeholder-without-todo',
    DoHasAction: 'migql.do-has-action',
    StartPartMayBreakOlder: 'migql.start-part-may-break-older',
    GeneratedInstead: 'migql.generated-instead',
    NativeIndexHoldsWritesUp: 'migql.native-index-holds-writes-up',
} as const;

const FILE_ENDING = '.migql.yaml';
const NAME_FORM = /^\d{8}-\d{4}-[a-z0-9]+(-[a-z0-9]+)*$/;

export class MigqlValidator {

    private readonly index: IndexManager;
    private readonly services: MigqlServices;

    constructor(services: MigqlServices) {
        this.index = services.shared.workspace.IndexManager;
        this.services = services;
    }

    /** The guard of released snippets: an edit of a released part is found, unless the snippet says why it changed. */
    checkReleasedParts(snippet: Snippet, accept: ValidationAcceptor): void {
        for (const finding of this.services.releases.ReleaseGuard.findingsOf(AstUtils.getDocument(snippet))) {
            accept(finding.severity, finding.message, { node: finding.node, property: finding.property, code: finding.code });
        }
    }

    checkSlugIsUnique(entry: NameEntry, accept: ValidationAcceptor): void {
        const slug = slugOf(AstUtils.getContainerOfType(entry, isSnippet)!);
        for (const other of this.othersWith(entry, slug)) {
            accept('error', `The slug "${slug}" is also used by ${other}. ` +
                'Slugs must be unique in a project, because snippets refer to each other by slug.', { node: entry, property: 'name' });
        }
    }

    /** A former name says which part or snippet a record of the ledger and a condition mean. It must point to one only. */
    /** The bounds of expect-rows, and no batch on the same part. */
    checkExpectRows(entry: ExpectRowsEntry, accept: ValidationAcceptor): void {
        for (const { bound, message } of boundProblems(entry)) {
            if (bound) {
                accept('error', message, { node: bound, property: 'column' });
            } else {
                accept('error', message, { node: entry, keyword: 'expect-rows:' });
            }
        }
        if (entry.$container.entries.some(isBatchEntry)) {
            accept('error', '"expect-rows" and "batch" cannot stand on one part: a batch saves every portion, so a limit on the rows cannot undo them.',
                { node: entry, keyword: 'expect-rows:' });
        }
    }

    checkFormerNames(entry: FormerNamesEntry, accept: ValidationAcceptor): void {
        const at = (index: number) => ({ node: entry, property: 'names', index } as const);
        const part = isPart(entry.$container) ? entry.$container : undefined;
        if (part) {
            const others = partsOf(AstUtils.getContainerOfType(part, isSnippet)!).filter(other => other !== part);
            entry.names.forEach((former, index) => {
                const claimedBy = others.find(other => other.entries.filter(isFormerNamesEntry).some(each => each.names.includes(former)));
                if (former === part.name) {
                    accept('error', `"${former}" is the present name of this part. Remove it from former-names.`, at(index));
                } else if (others.some(other => other.name === former)) {
                    accept('error', `"${former}" is the name of another part of this snippet. A part cannot take the name of another part as a former name.`, at(index));
                } else if (claimedBy) {
                    const [first, second] = partsOf(AstUtils.getContainerOfType(part, isSnippet)!).filter(each => each === part || each === claimedBy).map(each => each.name);
                    accept('error', `The former name "${former}" is claimed by the parts "${first}" and "${second}". A former name belongs to one part only.`, at(index));
                }
            });
            return;
        }
        const slug = slugOf(entry.$container as Snippet);
        entry.names.forEach((former, index) => {
            const slugOfOther = this.othersWithType('NameEntry', entry, former);
            const formerOfOther = this.othersWithType('FormerNamesEntry', entry, former);
            if (former === slug) {
                accept('error', `"${former}" is the present slug of this snippet. Remove it from former-names.`, at(index));
            } else if (slugOfOther.length > 0) {
                accept('error', `The former name "${former}" is the slug of ${slugOfOther.join(', ')}. A former name of a snippet cannot be the slug of another one.`, at(index));
            } else if (formerOfOther.length > 0) {
                accept('error', `The former name "${former}" is also a former name of ${formerOfOther.join(', ')}. A former name belongs to one snippet only.`, at(index));
            }
        });
    }

    checkUidIsUnique(entry: UidEntry, accept: ValidationAcceptor): void {
        for (const other of this.othersWith(entry, entry.value)) {
            accept('error', `The uid "${entry.value}" is also used by ${other}. ` +
                'Every snippet needs a uid of its own; create a new one for the newer snippet.', { node: entry, property: 'value' });
        }
    }

    /** The names of the other files that have an entry of the same kind with the same value. */
    private othersWith(entry: AstNode, value: string | undefined): string[] {
        return this.othersWithType(entry.$type, entry, value);
    }

    /** The names of the other files that export an entry of the given kind with the given value. */
    private othersWithType(type: string, entry: AstNode, value: string | undefined): string[] {
        const own = AstUtils.getDocument(entry).uri.toString();
        return this.index.allElements(type)
            .filter(description => description.name === value && description.documentUri.toString() !== own)
            .map(description => UriUtils.basename(description.documentUri))
            .toArray();
    }

    checkSnippetHasOneName(snippet: Snippet, accept: ValidationAcceptor): void {
        const [first, ...others] = snippet.entries.filter(isNameEntry);
        if (!first) {
            const place: AstNode = snippet.entries[0] ?? snippet;
            accept('error', 'A snippet needs a name. Add "migration: <name>", or "repair: <name>" for a repair snippet.',
                { node: place, range: place === snippet ? undefined : keyRange(place) });
        }
        for (const other of others) {
            accept('error', 'A snippet has either "migration" or "repair", and only once. Remove this line.',
                { node: other, range: keyRange(other) });
        }
    }

    checkKeysAppearOnce(container: Snippet | Part, accept: ValidationAcceptor): void {
        const seen = new Set<string>();
        for (const entry of container.entries) {
            if (isNameEntry(entry)) {
                continue;
            }
            const key = keyOf(entry);
            if (seen.has(key)) {
                accept('error', `The key "${key}" appears twice. Keep one of them.`, { node: entry, range: keyRange(entry) });
            }
            seen.add(key);
        }
    }

    checkFormOfName(entry: NameEntry, accept: ValidationAcceptor): void {
        if (!NAME_FORM.test(entry.name)) {
            accept('error', 'The name of a snippet has the form YYYYMMDD-HHMM-slug, for example 20260309-1400-review-table.',
                { node: entry, property: 'name' });
        }
    }

    checkFileName(entry: NameEntry, accept: ValidationAcceptor): void {
        const fileName = UriUtils.basename(AstUtils.getDocument(entry).uri);
        const expected = entry.name + FILE_ENDING;
        if (NAME_FORM.test(entry.name) && fileName !== expected) {
            accept('error', `The file of this snippet must be named "${expected}". It is named "${fileName}".`,
                { node: entry, property: 'name' });
        }
    }

    checkPartNamesAreUnique(entry: PartsEntry, accept: ValidationAcceptor): void {
        const seen = new Set<string>();
        for (const part of entry.parts) {
            if (seen.has(part.name)) {
                accept('error', `The part name "${part.name}" is already used in this snippet. Part names must be unique.`,
                    { node: part, property: 'name' });
            }
            seen.add(part.name);
        }
    }

    /** A run of the phase start goes through the parts in their order and leaves the finish parts out: no start part may wait behind one. */
    checkStartPartsComeFirst(entry: PartsEntry, accept: ValidationAcceptor): void {
        const firstFinish = entry.parts.find(part => phaseOf(part) === 'finish');
        if (firstFinish === undefined) {
            return;
        }
        for (const part of entry.parts.slice(entry.parts.indexOf(firstFinish))) {
            if (phaseOf(part) === 'start') {
                accept('error', `The part "${part.name}" is in the phase start and stands after the part "${firstFinish.name}" of the phase finish. ` +
                    `Inside a snippet the start parts come first: a run of the phase start would run "${part.name}" and leave "${firstFinish.name}" out.`,
                    { node: part, property: 'name' });
            }
        }
    }

    checkPartHasOneOperation(part: Part, accept: ValidationAcceptor): void {
        const operations = part.entries.filter(isOperation).map(keyOf);
        if (operations.length === 0) {
            accept('error', `The part "${part.name}" has no operation. Add one of: do, insert, upsert, native, stop, or an action such as column-set-not-null.`,
                { node: part, property: 'name' });
        } else if (operations.length > 1) {
            accept('error', `The part "${part.name}" has ${operations.length} operations: ${operations.join(', ')}. ` +
                'A part holds exactly one. Move the others into parts of their own.',
                { node: part, property: 'name' });
        }
    }

    checkUpsert(upsert: UpsertEntry, accept: ValidationAcceptor): void {
        const first = upsert.entries[0];
        if (!first) {
            return;
        }
        const missing = (present: boolean, message: string) => {
            if (!present) {
                accept('error', message, { node: first, range: keyRange(first) });
            }
        };
        missing(upsert.entries.some(isIntoEntry), 'An upsert needs "into": the table.');
        missing(upsert.entries.some(isKeyEntry), 'An upsert needs "key": the column, or the list of columns, by which an existing row is found.');
        missing(upsert.entries.some(isRowsEntry), 'An upsert needs "rows": the list of rows.');

        const keys = upsert.entries.filter(isKeyEntry).flatMap(entry => entry.columns);
        for (const row of upsert.entries.filter(isRowsEntry).flatMap(entry => entry.rows).filter(each => each.map)) {
            const given = row.map.values.map(value => value.column);
            const absent = keys.filter(key => !given.some(column => sameName(column, key))).map(key => `"${key}"`);
            if (absent.length > 0) {
                accept('error', `This row has no value for the key column${absent.length > 1 ? 's' : ''} ${absent.join(' and ')}. ` +
                    'Every row of an upsert gives all key columns.', { node: row.map });
            }
        }
    }

    /**
     * `do` runs what was written. Where an action has the same result in a way that does not block the application,
     * the author is told. It is a warning: the author may know that the table is small or that nobody uses the database.
     */
    checkDoHasNoAction(entry: DoEntry, accept: ValidationAcceptor): void {
        const action = actionForStatement(entry.statement);
        if (!action || entry.statement?.$type !== 'AlterTable') {
            return;
        }
        const snippet = AstUtils.getContainerOfType(entry, isSnippet)!;
        const table = entry.statement.table;
        const nobodyUsesTheDatabase = snippet.entries.some(each => isRequiresDowntimeEntry(each) && each.value);
        const tableIsNew = partsOf(snippet).some(part => part.entries.some(each =>
            isDoEntry(each) && each.statement?.$type === 'CreateTable' && sameName(each.statement.name ?? '', table)));
        if (!nobodyUsesTheDatabase && !tableIsNew) {
            accept('warning', `do runs this statement as it is written. ${action.reason} The action "${action.action}" has the same result without that.`,
                { node: entry, property: 'statement', code: IssueCodes.DoHasAction });
        }
    }

    /**
     * In a project with rolling upgrades, a part of the phase `start` runs while instances of the release before still
     * run. A few statements take from them what they use, as anybody sees without a database: the drop of a table,
     * another name for a column, a mandatory rule. An editor says so while the author types. It is a hint: the proof of
     * `mig test` decides. The drop of a column and the action `column-rename` have none, because the build spreads them
     * over the two phases itself. A narrower type for a column is one more, where somebody has worked out the type that
     * the column has when the run reaches the part.
     */
    checkStartPartKeepsTheReleaseBeforeWorking(part: Part, accept: ValidationAcceptor): void {
        const editor = this.services.validation.EditorChecks;
        if (!editor.enabled || phaseOf(part) === 'finish' || !editor.rolling(AstUtils.getDocument(part))) {
            return;
        }
        // Where the build makes something else than the part says, the author is told what, and why.
        const instead = generatedInstead(part);
        if (instead) {
            accept('info', generatedInsteadText(instead.kind), { node: instead.entry, property: instead.property, code: IssueCodes.GeneratedInstead });
        }
        const hint = (taken: string) => `This part runs in the phase start, while instances of the release before still run, and it ${taken} `
            + '"mig test" decides: when its proof of the rolling upgrade refuses the part, the part belongs in the phase finish.';
        const document = AstUtils.getDocument(part);
        const typeOf = (table: string, column: string) => this.services.lsp.NamesOfParts.at(document.uri.toString(), part.$cstNode?.range.start.line ?? -1)?.get(table)?.get(column);
        for (const entry of part.entries) {
            if (isDoEntry(entry)) {
                const taken = takenByStatement(entry, typeOf);
                if (taken !== undefined) {
                    accept('warning', hint(taken), { node: entry, property: 'statement', code: IssueCodes.StartPartMayBreakOlder });
                }
            } else if (isActionEntry(entry)) {
                const taken = takenByAction(entry);
                if (taken !== undefined) {
                    accept('warning', hint(taken), { node: entry, property: 'action', code: IssueCodes.StartPartMayBreakOlder });
                }
            } else if (isNativeEntry(entry)) {
                // The build makes an index of MigQL without holding writes up. Native SQL is sent as it is written: the author is told.
                for (const variant of entry.variants) {
                    const built = indexThatHoldsWritesUp(variant.sql);
                    if (built !== undefined) {
                        accept('warning', `This part runs in the phase start, while the application writes, and its statement builds ${built} under a lock that holds every write to the table up until the index is built. `
                            + 'Native SQL is sent as it is written. Write "create index concurrently", or build a unique index that way first and let the constraint take it with "using index". '
                            + `See ${GENERATED_INSTEAD_PAGE}`, { node: variant, property: 'sql', code: IssueCodes.NativeIndexHoldsWritesUp });
                    }
                }
            }
        }
    }

    /** The parameters of an action are checked against the catalogue: which exist, which are needed, and what each takes. */
    checkActionParameters(entry: ActionEntry, accept: ValidationAcceptor): void {
        const action = actionOf(entry);
        const name = actionName(entry);
        const allowed = `Its parameters: ${parameterList(action)}.`;
        const seen = new Set<string>();
        for (const given of parametersOf(entry)) {
            const definition = action.parameters.find(each => each.name === given.column);
            if (!given.value) {
                // The parser has reported the value already.
            } else if (!definition) {
                accept('error', `The action "${name}" has no parameter "${given.column}". ${allowed}`, { node: given, property: 'column' });
            } else if (seen.has(given.column)) {
                accept('error', `The parameter "${given.column}" of "${name}" is given twice. ${allowed}`, { node: given, property: 'column' });
            } else if (!hasKind(given.value, definition.kind)) {
                accept('error', `The parameter "${given.column}" of "${name}" takes ${KIND_TEXT[definition.kind]}.`, { node: given, property: 'value' });
            } else if (entry.map && !fitsFlowMap(given.value, definition.kind)) {
                accept('error', 'This value needs the block form. In a flow map { … } a value is a literal, a name or a type without a comma. ' +
                    'Write the action as a block, with one parameter per line.', { node: given, property: 'value' });
            }
            seen.add(given.column);
        }
        const missing = action.parameters.filter(each => each.mandatory && !seen.has(each.name)).map(each => `"${each.name}"`);
        if (missing.length > 0) {
            accept('error', `The action "${name}" needs the parameter${missing.length > 1 ? 's' : ''} ${missing.join(' and ')}. ${allowed}`,
                { node: entry, range: keyRange(entry) });
        }
    }

    checkTimeZoneBelongsToTime(type: DataType | TypeValue, accept: ValidationAcceptor): void {
        const spec = typeSpecOf(type);
        if (type.zone && (spec.quoted || !knownType(spec.name))) {
            accept('error', `Only time and timestamp have a time zone: "${type.$cstNode?.text}".`, { node: type });
        }
    }

    checkTypeValueHasItsPlace(type: TypeValue, accept: ValidationAcceptor): void {
        const entry = actionOfValue(type);
        const given = type.$container as ColumnValue;
        if (!entry || actionOf(entry).parameters.find(each => each.name === given.column)?.kind !== 'type') {
            accept('error', `"${type.$cstNode?.text}" is a type. A type stands in a statement, in a cast, or as the value of the parameter "type".`, { node: type });
        }
    }

    checkDeleteRuleHasItsPlace(rule: DeleteRule, accept: ValidationAcceptor): void {
        if (!isForeignKey(rule.$container) && !isColumnReferences(rule.$container) && !actionOfValue(rule)) {
            accept('error', `"${rule.$cstNode?.text}" says what happens to a deleted row. It stands after "on delete" of a foreign key, or as the value of "on-delete".`, { node: rule });
        }
    }

    checkNameListIsColumns(list: NameList, accept: ValidationAcceptor): void {
        if (!actionOfValue(list)) {
            accept('error', 'A list of names in square brackets is the value of a parameter that takes columns, for example "columns: [book_id, currency]".',
                { node: list });
        }
    }

    checkEnsureColumnIsAnAction(statement: RemovedEnsureColumn, accept: ValidationAcceptor): void {
        const type = statement.column?.type?.$cstNode?.text ?? '';
        accept('error', '"ensure column" is not a statement any more. Use the action in the place of do: ' +
            `column-ensure: { table: ${written(statement, 'table')}, column: ${statement.column ? written(statement.column, 'name') : ''}, type: ${type} }`,
        { node: statement, keyword: 'ensure' });
    }

    checkRenameColumnIsAnAction(statement: RemovedRenameColumn, accept: ValidationAcceptor): void {
        accept('error', '"rename column" is not a statement any more. Use the action in the place of do: ' +
            `column-rename: { table: ${written(statement, 'table')}, from: ${written(statement, 'column')}, to: ${written(statement, 'newName')} }`,
        { node: statement, keyword: 'rename' });
    }

    checkFunctionIsKnown(call: FunctionCall, accept: ValidationAcceptor): void {
        if (isTypeOfAnAction(call)) {
            return;
        }
        if (mainFunction(call.name) === undefined) {
            accept('error', `Unknown function "${call.name}". A snippet may call: ${Object.keys(FUNCTIONS).sort().join(', ')}. ` +
                'They are described on the page Statements of the manual, under Values and expressions. Anything else belongs in a native part.',
            { node: call, property: 'name' });
        }
    }

    /** YAML splits a flow map at every comma and reads quotes its own way. Only simple values mean the same in both. */
    checkFlowMapHoldsSimpleValues(map: FlowMap, accept: ValidationAcceptor): void {
        if (isActionEntry(map.$container)) {
            return;
        }
        for (const entry of map.values) {
            if (entry.value && !isSimpleValue(entry.value)) {
                accept('error', 'A flow map holds only literals, names and table.column. Write the values in the block form, one line per column.',
                    { node: entry, property: 'value' });
            }
        }
    }

    /**
     * The rows of testdata-before and testdata: each with its table and fill, a name used once, every column once, and
     * values without columns. A value may name a column of a row named earlier: in testdata-before, or above in its list.
     */
    checkTestData(snippet: Snippet, accept: ValidationAcceptor): void {
        const lists = snippet.entries.filter(isTestdataEntry);
        const named = new Set<string>();
        for (const list of [...lists.filter(each => each.kind === 'testdata-before:'), ...lists.filter(each => each.kind === 'testdata:')]) {
            for (const row of list.rows) {
                const dash = { node: row, range: { start: row.$cstNode!.range.start, end: { ...row.$cstNode!.range.start, character: row.$cstNode!.range.start.character + 1 } } };
                if (!row.entries.some(isTableEntry)) {
                    accept('error', 'A testdata entry needs "table": the table of the row.', dash);
                }
                if (!row.entries.some(isFillEntry)) {
                    accept('error', 'A testdata entry needs "fill": all, for a value in every column, or required, for the mandatory columns only.', dash);
                }
                const given = new Set<string>();
                for (const value of row.entries.filter(isRowEntry).flatMap(entry => (entry.map ? entry.map.values : entry.values))) {
                    if (given.has(value.column)) {
                        accept('error', `The column "${value.column}" is given twice in this row.`, { node: value, property: 'column' });
                    }
                    given.add(value.column);
                    this.checkTestValue(value.value, named, accept);
                }
                this.checkColumnsOfTestRow(row, list.kind, given, dash, accept);
                for (const as of row.entries.filter(isAsEntry)) {
                    if (named.has(as.name)) {
                        accept('error', `The name "${as.name}" is given to a row above already. A name stands for one row of the snippet.`, { node: as, property: 'name' });
                    }
                    named.add(as.name);
                }
            }
        }
    }

    /**
     * In an editor that knows the names of the schema: a column of a test row that its table does not have at that point
     * is an error, and the mandatory columns without a default that the row leaves out are named in a hint. A row of
     * `testdata` meets the table as it is behind the snippet, a row of `testdata-before` as it is before the snippet.
     */
    private checkColumnsOfTestRow(row: TestRow, kind: 'testdata:' | 'testdata-before:', given: ReadonlySet<string>, dash: { node: AstNode, range: Range }, accept: ValidationAcceptor): void {
        const table = row.entries.find(isTableEntry)?.table;
        const known = this.services.lsp.NamesOfParts.ofTestRows(AstUtils.getDocument(row).uri.toString(), kind);
        const columns = table === undefined ? undefined : known?.names.get(table);
        if (!columns) {
            return;
        }
        const when = kind === 'testdata:' ? 'after this snippet' : 'before this snippet runs';
        for (const value of row.entries.filter(isRowEntry).flatMap(entry => (entry.map ? entry.map.values : entry.values))) {
            if (!columns.has(value.column)) {
                const close = closeNames(value.column, [...columns.keys()]);
                const meant = close.length === 0 ? '' : ` Did you mean ${close.length === 1 ? close[0] : `${close.slice(0, -1).join(', ')} or ${close.at(-1)!}`}?`;
                accept('error', `The table ${table} has no column ${value.column} ${when}.${meant}`, { node: value, property: 'column' });
            }
        }
        const left = (known!.mandatory.get(table!) ?? []).filter(column => !given.has(column) && columns.has(column));
        const ordered = [...columns.keys()].filter(column => left.includes(column));
        if (ordered.length > 0) {
            const listed = ordered.length === 1 ? ordered[0] : `${ordered.slice(0, -1).join(', ')} and ${ordered.at(-1)!}`;
            accept('hint', `The row gives no value for ${listed}, which ${ordered.length === 1 ? 'is mandatory and has' : 'are mandatory and have'} no default. The proof fills ${ordered.length === 1 ? 'it' : 'them'}.`, dash);
        }
    }

    private checkTestValue(value: Expression, named: ReadonlySet<string>, accept: ValidationAcceptor): void {
        if (isNameRef(value) && value.target.$refText === 'any') {
            return;
        }
        for (const node of AstUtils.streamAst(value)) {
            if (isColumnRef(node) && !named.has(node.table)) {
                accept('error', `"${node.table}" is no row named above. Give that row a name with "as", in testdata-before or above in this list.`, { node, property: 'table' });
            } else if (isNameRef(node)) {
                accept('error', 'A value of a test row names no column: write a literal, an expression without columns, any, or <name>.<column> of a row named above.', { node });
            }
        }
    }

    checkPlaceholderHasTodo(placeholder: Placeholder, accept: ValidationAcceptor): void {
        const part = AstUtils.getContainerOfType(placeholder, isPart);
        if (!part?.entries.some(isTodoEntry)) {
            accept('error', 'A "?" stands for a value that is not decided yet. Write the value, or add "todo: <what is open>" to the part.',
                { node: placeholder, code: IssueCodes.PlaceholderWithoutTodo });
        }
    }

    checkSnippetHasNoCondition(snippet: Snippet, accept: ValidationAcceptor): void {
        for (const entry of snippet.entries.filter(isWhenEntry)) {
            accept('error', '"when" is no key of a snippet. A condition belongs to a part: put "when" on the parts that need it. ' +
                'When several parts share a condition, name it under "let" and write "when: <name>" on each part.', { node: entry, range: keyRange(entry) });
        }
    }

    /** A part waits only for a part that runs before it. A part that waits for a later one would run out of order on the next run. */
    checkRanNamesAnEarlierPart(condition: RanCondition, accept: ValidationAcceptor): void {
        const target = condition.part.ref;
        const targetSnippet = target && AstUtils.getContainerOfType(target, isSnippet);
        if (!target || !targetSnippet) {
            return;
        }
        const reference = `"ran ${condition.part.$refText}"`;
        for (const part of partsThatUse(condition)) {
            const snippet = AstUtils.getContainerOfType(part, isSnippet)!;
            const [targetName, name] = [nameEntry(targetSnippet)?.name ?? '', nameEntry(snippet)?.name ?? ''];
            if (target === part) {
                accept('error', `${reference} names the part itself. A part can only wait for a part that runs before it.`, { node: condition, property: 'part' });
            } else if (targetName > name || (targetSnippet === snippet && partsOf(snippet).indexOf(target) > partsOf(snippet).indexOf(part))) {
                accept('error', `${reference} names a part that runs later: the part "${target.name}" of ${targetName} runs after ` +
                    `the part "${part.name}" of ${name}. A part can only wait for a part that runs before it.`, { node: condition, property: 'part' });
            }
        }
    }

    checkDefinitionDoesNotUseItself(definition: LetDefinition, accept: ValidationAcceptor): void {
        const cycle = findCycle(definition, definition, []);
        if (cycle) {
            const path = [definition, ...cycle.map(reference => reference.target.ref!)].map(step => step.name).join(' → ');
            accept('error', `The condition "${definition.name}" refers to itself: ${path}.`, { node: cycle[0], property: 'target' });
        }
    }
}

/** The parts whose conditions contain the given one: the part around it, or every part that uses the name under "let" that holds it. */
function partsThatUse(node: AstNode): Part[] {
    const part = AstUtils.getContainerOfType(node, isPart);
    if (part) {
        return [part];
    }
    const definition = AstUtils.getContainerOfType(node, isLetDefinition);
    const snippet = definition && AstUtils.getContainerOfType(definition, isSnippet);
    if (!definition || !snippet) {
        return [];
    }
    // A name that refers to itself is reported by its own check; the visited names keep this search from going round.
    const uses = (inside: AstNode, visited: Set<AstNode>): boolean => AstUtils.streamAllContents(inside).filter(isNameRef).filter(isConditionName)
        .some(reference => {
            const target = reference.target.ref;
            return target === definition || (target !== undefined && !visited.has(target) && uses(target, new Set([...visited, target])));
        });
    return partsOf(snippet).filter(part => uses(part, new Set()));
}

/** The names used on the way from `current` back to `start`, or nothing if there is no such way. */
function findCycle(start: LetDefinition, current: LetDefinition, visited: LetDefinition[]): NameRef[] | undefined {
    // Only a name of a condition has a definition. Asking a column for one would report it as unknown.
    for (const reference of AstUtils.streamAllContents(current).filter(isNameRef).filter(isConditionName)) {
        const target = reference.target.ref;
        if (target === start) {
            return [reference];
        }
        if (target && !visited.includes(target)) {
            const rest = findCycle(start, target, [...visited, target]);
            if (rest) {
                return [reference, ...rest];
            }
        }
    }
    return undefined;
}

function isOperation(entry: PartEntry): boolean {
    return isDoEntry(entry) || isActionEntry(entry) || isInsertEntry(entry) || isUpsertEntry(entry) || isNativeEntry(entry) || isStopEntry(entry);
}

const KIND_TEXT: Record<ParameterKind, string> = {
    name: 'a name',
    columns: 'a name, or a list of names in square brackets',
    type: 'a type, such as varchar(200)',
    expression: 'an expression',
    boolean: 'true or false',
    'delete-rule': 'one of: cascade, set null, restrict, no action',
};

function hasKind(value: Expression, kind: ParameterKind): boolean {
    switch (kind) {
        case 'name': return asName(value) !== undefined;
        case 'columns': return asNames(value) !== undefined;
        case 'type': return asType(value) !== undefined;
        case 'boolean': return asBoolean(value) !== undefined;
        case 'expression': return !isNameList(value) && !isDeleteRule(value);
        case 'delete-rule': return isDeleteRule(value);
    }
}

/** YAML splits a flow map at every comma, so a value with a comma or an operator has to stand on a line of its own. */
function fitsFlowMap(value: Expression, kind: ParameterKind): boolean {
    if (kind === 'type') {
        return (asType(value)?.parameters.length ?? 0) <= 1;
    }
    return isSimpleValue(value);
}

/** A type with details is written like a call: `varchar(200)`. As the type of an action it is no function. */
function isTypeOfAnAction(call: FunctionCall): boolean {
    const entry = actionOfValue(call);
    const given = call.$container as ColumnValue;
    return entry !== undefined && actionOf(entry).parameters.find(each => each.name === given.column)?.kind === 'type';
}

/** The action whose parameter has this value, if the value is one of a parameter. */
function actionOfValue(value: Expression): ActionEntry | undefined {
    const given = value.$container;
    if (!isColumnValue(given)) {
        return undefined;
    }
    const holder = isFlowMap(given.$container) ? given.$container.$container : given.$container;
    return isActionEntry(holder) ? holder : undefined;
}

/** A name as the author wrote it, with its quotes if it has some. */
/** What a statement takes from an application that was written for the schema before, as the middle of a sentence; nothing for a statement that takes nothing. */
function takenByStatement(entry: DoEntry, typeOf: (table: string, column: string) => string | undefined): string | undefined {
    const statement = entry.statement;
    if (statement?.$type === 'DropTable') {
        return `drops the table ${written(statement, 'name')}, which they may still use.`;
    }
    if (statement?.$type !== 'AlterTable') {
        return undefined;
    }
    const column = `${written(statement, 'table')}.${statement.action ? written(statement.action, 'column') : ''}`;
    if (statement.action?.$type === 'RenameColumn') {
        return `gives the column ${column} another name, which they do not know. The action "column-rename" keeps both names until the phase finish.`;
    }
    if (statement.action?.$type !== 'AlterColumn') {
        return undefined;
    }
    const change = statement.action.change;
    if (change?.$type === 'SetType' && change.type) {
        const has = typeOf(statement.table, statement.action.column);
        return has !== undefined && narrower(has, typeSpecOf(change.type))
            ? `gives the column ${column} a narrower type, ${written(change, 'type')} where it has ${has}: a value that they still write may not fit.` : undefined;
    }
    return change?.$type === 'SetNotNull' ? mandatory(column) : undefined;
}

function takenByAction(entry: ActionEntry): string | undefined {
    return actionName(entry) === 'column-set-not-null' ? mandatory(`${asName(parameter(entry, 'table')) ?? ''}.${asName(parameter(entry, 'column')) ?? ''}`) : undefined;
}

const mandatory = (column: string) => `makes the column ${column} mandatory, while they may still write a row without a value.`;

function written(node: AstNode, property: string): string {
    return GrammarUtils.findNodeForProperty(node.$cstNode, property)?.text ?? '';
}

const SIMPLE_VALUES = new Set(['StringLiteral', 'NumberLiteral', 'DateLiteral', 'NullLiteral', 'BooleanLiteral', 'NameRef', 'ColumnRef', 'Placeholder', 'DeleteRule', 'TypeValue']);

function isSimpleValue(value: Expression): boolean {
    return SIMPLE_VALUES.has(value.$type) || (isNegativeExpression(value) && isNumberLiteral(value.operand));
}

/** The key token of an entry, such as `uid:`. Every entry starts with it. */
function keyNode(entry: AstNode) {
    const node = entry.$cstNode!;
    return CstUtils.findLeafNodeAtOffset(node, node.offset)!;
}

/** The key of an entry as the author wrote it, without the colon. */
function keyOf(entry: AstNode): string {
    return keyNode(entry).text.slice(0, -1);
}

function keyRange(entry: AstNode): Range {
    const { start, end } = keyNode(entry).range;
    return { start, end: { line: end.line, character: end.character - 1 } };
}
