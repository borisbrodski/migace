import { AstUtils, GrammarAST, GrammarUtils, type LangiumDocument, type MaybePromise } from 'langium';
import { type CompletionAcceptor, type CompletionContext, DefaultCompletionProvider, type NextFeature } from 'langium/lsp';
import { type CancellationToken, type CompletionItem, CompletionItemKind, type CompletionList, type CompletionParams, InsertTextFormat } from 'vscode-languageserver';
import { type Action, actionNamed } from '../actions/catalogue.js';
import { ACTION_DESCRIPTIONS } from '../actions/descriptions.js';
import { commentOf } from '../grammar-comments.js';
import { actionOf, parametersOf } from '../actions/parameters.js';
import {
    type ActionEntry, type ExpectRowsEntry, isActionEntry, isNativeVariant, isNewColumnItem, isExpectRowsEntry, isLetDefinition, isPart, isRowEntry, isTableEntry, isTestdataEntry, isTestRow, isVerifyEntry, isWhenEntry,
    type TestRow,
} from '../generated/ast.js';
import type { MigqlServices } from '../migql-module.js';
import { writtenName } from '../written-name.js';
import type { NamesOfParts } from './names-of-parts.js';
import { nativeKeywords } from './native-keywords.js';
import { tablesAround } from './tables-around.js';
import { BOUNDS, boundEntries } from '../expect-rows.js';
import { ALIASES, FUNCTIONS } from '../functions.js';
import { QUESTION_WORDS, QUESTIONS } from '../questions.js';

/**
 * Completion that knows the catalogue of actions: the keys of a part come with a summary,
 * an action is inserted with its mandatory parameters, and inside an action the parameters
 * that are still missing are offered.
 */
export class MigqlCompletionProvider extends DefaultCompletionProvider {
    private readonly names: NamesOfParts;

    constructor(services: MigqlServices) {
        super(services);
        this.names = services.lsp.NamesOfParts;
    }

    /**
     * Inside the SQL of a database, under `native` or in an item of `new-column`, nothing of MigQL is offered: the
     * keywords that the grammar of that database allows at the place are (`native-keywords.ts`).
     */
    override async getCompletion(document: LangiumDocument, params: CompletionParams, cancelToken?: CancellationToken): Promise<CompletionList | undefined> {
        const native = nativeTextAt(document, document.textDocument.offsetAt(params.position));
        if (!native) {
            return super.getCompletion(document, params, cancelToken);
        }
        // The word that is being typed is what the editor filters by, and what a chosen word replaces.
        const typed = /[A-Za-z_]*$/.exec(native.before)![0];
        const range = { start: { line: params.position.line, character: params.position.character - typed.length }, end: params.position };
        const words = await nativeKeywords(native.dialect, native.before.slice(0, native.before.length - typed.length));
        const items = words.map((word): CompletionItem => ({ label: word, kind: CompletionItemKind.Keyword, detail: `Keyword of ${native.dialect}`, textEdit: { newText: word, range } }));
        return { isIncomplete: false, items };
    }

    protected override completionFor(context: CompletionContext, next: NextFeature, acceptor: CompletionAcceptor): MaybePromise<void> {
        const action = isNameOfColumnValue(next.feature) ? actionAt(context) : undefined;
        if (action) {
            return this.completionForParameters(context, action, acceptor);
        }
        const row = isNameOfColumnValue(next.feature) ? AstUtils.getContainerOfType(context.node, isTestRow) : undefined;
        if (row) {
            return this.completionForTestRow(context, row, acceptor);
        }
        const bounds = isNameOfColumnValue(next.feature) ? AstUtils.getContainerOfType(context.node, isExpectRowsEntry) : undefined;
        if (bounds) {
            return this.completionForBounds(context, bounds, acceptor);
        }
        const object = placeOfAnObject(context);
        const place = object ? undefined : placeOfAName(next);
        if (object) {
            // The words before the place decide, whatever the grammar expects next. Completion keeps a name once, however often it is offered.
            this.completionForObjects(context, object, acceptor);
        } else if (place) {
            this.completionForNames(context, place, acceptor);
        }
        if (startsAValue(next.feature)) {
            this.completionForFunctions(context, acceptor);
        }
        return super.completionFor(context, next, acceptor);
    }

    /**
     * The tables at the place of a table, and the columns at the place of a column: those that exist when a run
     * reaches the part, as somebody has worked them out for the file. Without them nothing is offered here.
     */
    private completionForNames(context: CompletionContext, place: 'table' | 'column' | 'value', acceptor: CompletionAcceptor): void {
        const names = this.names.at(context.document.uri.toString(), context.position.line);
        if (!names) {
            return;
        }
        const offer = (kind: 'table' | 'column', name: string, detail: string, order: number) => acceptor(context, {
            label: name, insertText: writtenName(name), detail, kind: kind === 'table' ? CompletionItemKind.Struct : CompletionItemKind.Field,
            // Names come before the functions and the key words: the author most likely wants one.
            sortText: `0${String(order).padStart(5, '0')}`, data: kind,
        });
        if (place === 'table') {
            [...names].forEach(([table, columns], index) => offer('table', table, `table: ${[...columns.keys()].join(', ')}`, index));
            return;
        }
        const scope = tablesAround(context.node);
        const qualifier = /(?:([A-Za-z_][A-Za-z0-9_]*)|"([^"]+)")\s*\.\s*[A-Za-z0-9_]*$/.exec(context.textDocument.getText().slice(0, context.offset));
        const named = qualifier?.[1] ?? qualifier?.[2];
        // Behind a dot: the columns of the table before the dot. At the column of a statement: those of its table. In a value: of every table around.
        const tables = named !== undefined ? scope.filter(each => (each.alias ?? each.table) === named || each.table === named).slice(0, 1)
            : place === 'column' ? scope.slice(0, 1) : scope;
        let order = 0;
        for (const { table } of tables) {
            for (const [column, type] of names.get(table) ?? []) {
                offer('column', column, tables.length > 1 ? `${type}, of ${table}` : type, order++);
            }
        }
    }

    /**
     * The indexes, the sequences, or the constraints of the table before the dot: those that exist when a run reaches
     * the part. Without them nothing is offered here.
     */
    private completionForObjects(context: CompletionContext, place: 'index' | 'constraint' | 'sequence', acceptor: CompletionAcceptor): void {
        const objects = this.names.objectsAt(context.document.uri.toString(), context.position.line);
        if (!objects) {
            return;
        }
        const offer = (name: string, detail: string, order: number) => acceptor(context, {
            label: name, insertText: writtenName(name), detail, kind: CompletionItemKind.Reference, sortText: `0${String(order).padStart(5, '0')}`, data: place,
        });
        if (place === 'index') {
            [...objects.indexes].forEach(([index, table], order) => offer(index, `index on ${table}`, order));
        } else if (place === 'sequence') {
            objects.sequences.forEach((sequence, order) => offer(sequence, 'sequence', order));
        } else {
            // The table stands before the dot in a question, and behind `alter table` in the statement that drops a constraint.
            const before = context.textDocument.getText().slice(0, context.offset);
            const qualifier = TABLE_OF_DROP_CONSTRAINT.exec(before) ?? /(?:([A-Za-z_][A-Za-z0-9_]*)|"([^"]+)")\s*\.\s*[A-Za-z0-9_"]*$/.exec(before);
            const table = qualifier?.[1] ?? qualifier?.[2];
            (table === undefined ? [] : objects.constraints.get(table) ?? []).forEach((constraint, order) => offer(constraint, `constraint of ${table}`, order));
        }
    }

    /**
     * The columns of the table of a row of test data that the row does not give yet: as the table is behind the snippet
     * for `testdata`, and as it is before the snippet for `testdata-before`.
     */
    private completionForTestRow(context: CompletionContext, row: TestRow, acceptor: CompletionAcceptor): void {
        const list = AstUtils.getContainerOfType(row, isTestdataEntry);
        const table = row.entries.find(isTableEntry)?.table;
        const columns = list && table !== undefined ? this.names.ofTestRows(context.document.uri.toString(), list.kind)?.names.get(table) : undefined;
        if (!columns) {
            return;
        }
        const given = new Set(row.entries.filter(isRowEntry).flatMap(entry => (entry.map ? entry.map.values : entry.values)).map(value => value.column));
        let order = 0;
        for (const [column, type] of columns) {
            if (!given.has(column)) {
                acceptor(context, { label: column, insertText: writtenName(column), detail: type, kind: CompletionItemKind.Field, sortText: `0${String(order++).padStart(5, '0')}`, data: 'column' });
            }
        }
    }

    /** The functions of MigQL, each with what it does, and after them their aliases, marked as such. */
    private completionForFunctions(context: CompletionContext, acceptor: CompletionAcceptor): void {
        const offered = this.functionsOffered.get(context) ?? false;
        this.functionsOffered.set(context, true);
        if (offered) {
            return;
        }
        for (const [name, description] of Object.entries(FUNCTIONS)) {
            acceptor(context, { label: name, kind: CompletionItemKind.Function, detail: description, sortText: `2${name}` });
        }
        for (const [alias, main] of Object.entries(ALIASES)) {
            acceptor(context, { label: alias, kind: CompletionItemKind.Function, detail: `Alias of ${main}. ${FUNCTIONS[main]}`, sortText: `3${alias}` });
        }
    }

    private readonly functionsOffered = new WeakMap<CompletionContext, boolean>();

    private completionForBounds(context: CompletionContext, entry: ExpectRowsEntry, acceptor: CompletionAcceptor): void {
        const given = new Set(boundEntries(entry).map(bound => bound.column));
        Object.entries(BOUNDS).filter(([bound]) => !given.has(bound)).forEach(([bound, description], index) => acceptor(context, {
            label: bound,
            kind: CompletionItemKind.Property,
            detail: description,
            insertText: `${bound}: `,
            sortText: String(index).padStart(2, '0'),
        }));
    }

    private completionForParameters(context: CompletionContext, entry: ActionEntry, acceptor: CompletionAcceptor): void {
        const action = actionOf(entry);
        const given = new Set(parametersOf(entry).map(parameter => parameter.column));
        action.parameters.filter(parameter => !given.has(parameter.name)).forEach((parameter, index) => acceptor(context, {
            label: parameter.name,
            kind: CompletionItemKind.Property,
            detail: ACTION_DESCRIPTIONS[action.name].parameters[parameter.name],
            insertText: `${parameter.name}: `,
            // Mandatory parameters first, each group in the order of the catalogue.
            sortText: `${parameter.mandatory ? 0 : 1}${String(index).padStart(2, '0')}`,
        }));
    }

    protected override completionForKeyword(context: CompletionContext, keyword: GrammarAST.Keyword, acceptor: CompletionAcceptor): MaybePromise<void> {
        const action = actionNamed(keyword.value.slice(0, -1));
        if (action) {
            if (this.filterKeyword(context, keyword)) {
                acceptor(context, {
                    label: keyword.value,
                    kind: CompletionItemKind.Function,
                    detail: ACTION_DESCRIPTIONS[action.name].summary,
                    documentation: { kind: 'markdown', value: ACTION_DESCRIPTIONS[action.name].description },
                    insertText: withPlacesToFillIn(action),
                    insertTextFormat: InsertTextFormat.Snippet,
                    sortText: `1${keyword.value}`,
                });
            }
            return;
        }
        if (this.isStartOfQuestion(context, keyword) && this.filterKeyword(context, keyword)) {
            this.completionForQuestions(context, keyword.value, acceptor);
        }
        const summary = summaryOf(keyword);
        if (!summary) {
            return super.completionForKeyword(context, keyword, acceptor);
        }
        if (this.filterKeyword(context, keyword)) {
            acceptor(context, { label: keyword.value, kind: this.getKeywordCompletionItemKind(keyword), detail: summary, sortText: `0${keyword.value}` });
        }
    }

    /**
     * Where a condition starts. Completion offers a keyword once, and most first words of a question may also be a name,
     * so the keyword may come from the rule of names: then the place must be inside a condition.
     */
    private isStartOfQuestion(context: CompletionContext, keyword: GrammarAST.Keyword): boolean {
        const rule = AstUtils.getContainerOfType(keyword, GrammarAST.isParserRule)?.name;
        const inCondition = AstUtils.getContainerOfType(context.node, node => isWhenEntry(node) || isVerifyEntry(node) || isLetDefinition(node)) !== undefined;
        return QUESTION_WORDS.has(keyword.value) && (rule === 'StateCondition' || (rule === 'Name' && inCondition));
    }

    /** The questions of the part API that start with the word, each once, with places to fill in. */
    private completionForQuestions(context: CompletionContext, word: string, acceptor: CompletionAcceptor): void {
        const offered = this.questionsOffered.get(context) ?? new Set<string>();
        this.questionsOffered.set(context, offered);
        for (const question of QUESTIONS.filter(each => each.form.split(' ')[0] === word && !offered.has(each.form))) {
            offered.add(question.form);
            acceptor(context, {
                label: question.form,
                kind: CompletionItemKind.Function,
                detail: question.description,
                insertText: question.template,
                insertTextFormat: InsertTextFormat.Snippet,
                sortText: `1${question.form}`,
            });
        }
    }

    private readonly questionsOffered = new WeakMap<CompletionContext, Set<string>>();

    /** A statement that became an action is still read, to explain itself. It is not offered. */
    protected override filterKeyword(context: CompletionContext, keyword: GrammarAST.Keyword): boolean {
        const rule = AstUtils.getContainerOfType(keyword, GrammarAST.isParserRule);
        // "when" is no key of a snippet any more; the lexer still reads it there, to explain where it belongs.
        const removedOnSnippet = keyword.value === 'when:' && !AstUtils.getContainerOfType(context.node, isPart);
        return rule?.name !== 'RemovedStatement' && !removedOnSnippet && super.filterKeyword(context, keyword);
    }
}

/** `column-rename: { table: ${1:table}, from: ${2:from}, to: ${3:to} }` */
function withPlacesToFillIn(action: Action): string {
    const places = action.parameters.filter(parameter => parameter.mandatory)
        .map((parameter, index) => `${parameter.name}: \${${index + 1}:${parameter.name}}`);
    return `${action.name}: { ${places.join(', ')} }`;
}

/** The first sentence of the comment that stands in front of a key in the grammar. */
function summaryOf(keyword: GrammarAST.Keyword): string | undefined {
    const text = commentOf(keyword);
    return text ? /^.*?[.](?=\s|$)/.exec(text)?.[0] ?? text : undefined;
}

/** Says whether the next thing to write is the name in `name: value`. */
/**
 * Whether a value can start with the feature. The name of a function stands where a value in parentheses can stand,
 * and the parenthesis is the one feature of such a place that no other place has.
 */
function startsAValue(feature: GrammarAST.AbstractElement): boolean {
    const first = GrammarAST.isGroup(feature.$container) ? feature.$container.elements.find(element => !GrammarAST.isAction(element)) : undefined;
    // The parenthesis behind "exists" and "cast" starts no value.
    return GrammarAST.isKeyword(feature) && feature.value === '(' && first === feature && AstUtils.getContainerOfType(feature, GrammarAST.isParserRule)?.name === 'Primary';
}

function isNameOfColumnValue(feature: GrammarAST.AbstractElement): boolean {
    const assignment = AstUtils.getContainerOfType(feature, GrammarAST.isAssignment);
    const rule = AstUtils.getContainerOfType(feature, GrammarAST.isParserRule);
    return assignment?.feature === 'column' && (rule?.name === 'ColumnValue' || rule?.name === 'FlowValue');
}

/**
 * Whether a name of the schema is the next thing to write: the name of a table in a statement, the name of a column in
 * a statement, a value, where the name of a column can stand, or an index, a constraint or a sequence.
 */
function placeOfAName(next: NextFeature): 'table' | 'column' | 'value' | undefined {
    const feature = next.feature;
    if (GrammarAST.isCrossReference(feature)) {
        return next.type === 'NameRef' ? 'value' : undefined;
    }
    // A name is an ID or a QUOTED_ID; one of the two is enough to offer the names once.
    if (!GrammarAST.isRuleCall(feature) || feature.rule.ref?.name !== 'ID' || isNameOfColumnValue(feature)) {
        return undefined;
    }
    return next.property === 'table' ? 'table' : next.property === 'column' || next.property === 'columns' ? 'column' : undefined;
}

/** `alter table <table> drop constraint`, up to the place of the name of the constraint. */
const TABLE_OF_DROP_CONSTRAINT = /\balter\s+table\s+(?:([A-Za-z_][A-Za-z0-9_]*)|"([^"]+)")\s+drop\s+constraint\s+[A-Za-z0-9_"]*$/i;

/**
 * Whether an index, a constraint or a sequence is the next thing to write. The words before the place say it:
 * `drop index`, `alter table <table> drop constraint`, and in a condition `index`, `sequence` and the dot behind `constraint <table>`; `next value for` takes a
 * sequence everywhere. The grammar is not asked: in a condition the word `index` can also be the name of a column, and
 * then it expects an operator next and no name.
 */
function placeOfAnObject(context: CompletionContext): 'index' | 'constraint' | 'sequence' | undefined {
    const before = context.textDocument.getText().slice(0, context.offset);
    const word = '[A-Za-z0-9_"]*$';
    if (new RegExp(`\\bnext\\s+value\\s+for\\s+${word}`, 'i').test(before)) {
        return 'sequence';
    }
    if (new RegExp(`\\bdrop\\s+index\\s+(concurrently\\s+)?${word}`, 'i').test(before)) {
        return 'index';
    }
    if (TABLE_OF_DROP_CONSTRAINT.test(before)) {
        return 'constraint';
    }
    const inCondition = AstUtils.getContainerOfType(context.node, node => isWhenEntry(node) || isVerifyEntry(node) || isLetDefinition(node)) !== undefined;
    if (!inCondition) {
        return undefined;
    }
    if (new RegExp(`\\bconstraint\\s+(?:[A-Za-z_][A-Za-z0-9_]*|"[^"]+")\\s*\\.\\s*${word}`, 'i').test(before)) {
        return 'constraint';
    }
    const question = new RegExp(`\\b(index|sequence)\\s+${word}`, 'i').exec(before);
    return question ? question[1].toLowerCase() as 'index' | 'sequence' : undefined;
}

/** The action in which the cursor stands. */
function actionAt(context: CompletionContext): ActionEntry | undefined {
    return AstUtils.getContainerOfType(context.node, isActionEntry);
}

/**
 * The SQL of a database around a place of a file: its dialect and its text up to the place. Nothing where the place
 * is not in such a text. The place can stand behind the last word of the text, after white space that the text does
 * not hold: on the same line, or on a later line that is indented deeper than the key, as a block of YAML goes on.
 * A text that is still empty starts behind its key.
 */
function nativeTextAt(document: LangiumDocument, offset: number): { dialect: string, before: string } | undefined {
    const whole = document.textDocument.getText();
    for (const node of AstUtils.streamAst(document.parseResult.value)) {
        const dialect = isNativeVariant(node) || isNewColumnItem(node) ? node.dialect : undefined;
        const key = dialect === undefined ? undefined : GrammarUtils.findNodeForProperty(node.$cstNode, 'dialect');
        if (!dialect || !key || offset < key.end) {
            continue;
        }
        const text = GrammarUtils.findNodeForProperty(node.$cstNode, 'sql');
        if (text && offset >= text.offset && offset <= text.end) {
            return { dialect, before: text.text.slice(0, offset - text.offset) };
        }
        const gap = whole.slice(text ? text.end : key.end, offset);
        const deeper = document.textDocument.positionAt(offset).character > key.range.start.character;
        // Behind the key of an empty text stand the colon and, for a block, its sign.
        if ((text ? /^\s*$/ : /^:[ \t]*(?:[|>][+-]?[ \t]*\n\s*)?$/).test(gap) && (!gap.includes('\n') || deeper)) {
            return { dialect, before: text ? text.text + gap : '' };
        }
    }
    return undefined;
}
