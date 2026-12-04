import type { Plan, PlanBatch, PlanCondition, PlanPart, PlanSnippet } from '@migace/core';
import { AstUtils } from 'langium';
import { loadModule, parseSync } from 'libpg-query';
import type { BatchEntry, ExpectRowsEntry, Expression, Part, QuantifierCheck, VerifyEntry } from '../../src/generated/ast.js';
import {
    isAlterColumn, isAlterTable, isBatchEntry, isColumnRef, isDelete, isDoEntry, isDropColumn, isExpectRowsEntry, isFormerNamesEntry, isInsert, isInsertEntry, isSetType,
    isNativeEntry, isRetiredEntry, isSelect, isStopEntry, isTodoEntry, isUidEntry, isUpdate, isUpsertEntry, isVerifyEntry, isWhenEntry,
} from '../../src/generated/ast.js';
import { nameEntry, partsOf, slugOf } from '../../src/model/snippet.js';
import type { Project, ProjectSnippet } from '../../src/project.js';
import { expression } from './expressions.js';
import { generateSteps } from './index.js';
import { name } from './names.js';
import { batched } from './statements.js';
import { readSchemaFolder, type SchemaObject, type SchemaStatement } from './schema-folder.js';
import { callProblems, DEFAULT_POSTGRESQL_VERSION } from './calls.js';
import { limits, objectsUsedBy, sqlOf, viewsGoneFor } from './schema-uses.js';

/** The snippets of a project cannot be compiled. `problems` says why, one line per problem. */
export class PlanError extends Error {
    constructor(readonly problems: string[]) {
        super(`The project cannot be compiled:\n${problems.join('\n')}`);
    }
}

export interface CompileOptions {
    /** The prefix of the names of the ledger tables. Default: `mig_`. */
    ledgerPrefix?: string;
    /** The fingerprint of the schema that the application expects. */
    fingerprint?: string;
    /** The folder with the schema that the application expects: `schema/` of the project. Without it, a plan installs nothing and has no objects. */
    schemaFolder?: string;
    /** The lowest major version of PostgreSQL that the project runs on. A part may call only its functions. Default: the version of PGlite. */
    postgresqlVersion?: number;
}

/**
 * Compiles the snippets of a project to the plan for PostgreSQL: the snippets in the order of their names,
 * their parts in the order of the file, and for every part its statements, conditions and checks.
 * A project with a problem gives no plan.
 */
export async function compilePlan(project: Project, options: CompileOptions = {}): Promise<Plan> {
    await loadModule();
    const problems = project.problems.filter(problem => problem.severity === 'error')
        .map(problem => `${problem.file}:${problem.line}:${problem.column}: ${problem.message}`);
    if (problems.length > 0) {
        throw new PlanError(problems);
    }
    const schema = options.schemaFolder ? readSchemaFolder(options.schemaFolder) : { install: [], objects: [], extensions: [], problems: [] };
    problems.push(...schema.problems.map(problem => `schema/${problem}`));
    const findings = limits(schema);
    const snippets = [...project.snippets]
        .sort((a, b) => compareNames(nameEntry(a.snippet)?.name ?? '', nameEntry(b.snippet)?.name ?? ''))
        .map(each => compileSnippet(each, problems, schema.objects, findings, options.postgresqlVersion ?? DEFAULT_POSTGRESQL_VERSION));
    if (problems.length > 0) {
        throw new PlanError(problems);
    }
    // The place among all statements served the order of reading; the plan keeps the order itself.
    const plain = <T extends SchemaStatement>(statement: T): Omit<T, 'order'> => {
        const copy: Partial<T> = { ...statement };
        delete copy.order;
        return copy as Omit<T, 'order'>;
    };
    return {
        ledgerPrefix: options.ledgerPrefix ?? 'mig_',
        ...(options.fingerprint ? { fingerprint: options.fingerprint } : {}),
        snippets: snippets.filter((snippet): snippet is PlanSnippet => snippet !== undefined),
        install: schema.install.map(plain),
        objects: schema.objects.map(plain),
        extensions: schema.extensions,
        findings,
    };
}

/** Snippets run in the order of their names. The order depends on the characters only, never on a locale. */
function compareNames(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

function compileSnippet(source: ProjectSnippet, problems: string[], objects: SchemaObject[], findings: string[], version: number): PlanSnippet | undefined {
    const snippet = source.snippet;
    const uid = snippet.entries.find(isUidEntry)?.value;
    if (!uid) {
        problems.push(`${source.file}: the snippet has no uid. Every snippet needs one; the ledger knows a snippet by it.`);
    }
    const retired = snippet.entries.find(isRetiredEntry)?.reason;
    const parts = partsOf(snippet).map(part => attempt(() => compilePart(part, source.checksums.get(part.name) ?? ''), problems, `${source.file}, part "${part.name}"`));
    const routines = new Set(objects.filter(object => object.kind === 'function' || object.kind === 'procedure').map(object => object.name));
    partsOf(snippet).forEach((part, index) => {
        const compiled = parts[index];
        if (!compiled) {
            return;
        }
        const place = `${source.file}, part "${part.name}"`;
        problems.push(...objectsUsedBy(compiled, objects).map(object => `${place}: uses the ${object} of schema/. ` +
            'Views of schema/ are installed after the snippets, so a snippet cannot use them.'));
        problems.push(...callProblems(sqlOf(compiled), routines, version).map(problem => `${place}: ${problem}`));
        const gone = viewsGoneFor(compiled.steps.flatMap(step => step.columns ?? []), objects);
        if (gone.length > 0) {
            findings.push(`${place}: the views ${gone.join(', ')} go for a time: a run drops them before this part and creates them again at its end. ` +
                'An application that reads them meanwhile gets an error.');
        }
    });
    return {
        uid: uid ?? '',
        name: nameEntry(snippet)!.name,
        slug: slugOf(snippet)!,
        ...(retired ? { retired } : {}),
        parts: parts.filter((part): part is PlanPart => part !== undefined),
    };
}

/** The objects of the schema folder that a part uses, as "view v_order_totals". A part that cannot be compiled uses none. */
export function schemaObjectsUsedBy(part: Part, objects: SchemaObject[]): string[] {
    try {
        return objectsUsedBy(compilePart(part, ''), objects);
    } catch {
        return [];
    }
}

/** Collects the problem of one snippet or part, so that all problems of a project are reported together. */
function attempt<T>(compile: () => T, problems: string[], place: string): T | undefined {
    try {
        return compile();
    } catch (error) {
        problems.push(`${place}: ${error instanceof Error ? error.message : String(error)}`);
        return undefined;
    }
}

function compilePart(part: Part, checksum: string): PlanPart {
    const todo = part.entries.find(isTodoEntry);
    if (todo) {
        throw new Error(`a todo is left: ${todo.text}`);
    }
    const batchEntry = part.entries.find(isBatchEntry);
    const batch = batchEntry ? batchOf(batchEntry, part) : undefined;
    const expectRows = part.entries.find(isExpectRowsEntry);
    const when = part.entries.find(isWhenEntry);
    const retired = part.entries.find(isRetiredEntry)?.reason;
    const formerNames = part.entries.filter(isFormerNamesEntry).flatMap(entry => entry.names);
    const stop = part.entries.find(isStopEntry);
    const checks = (kind: string) => part.entries.filter(isVerifyEntry).filter(entry => entry.kind === kind).flatMap(checksOf);
    return {
        name: part.name,
        checksum,
        ...(formerNames.length > 0 ? { formerNames } : {}),
        ...(retired ? { retired } : {}),
        ...(when ? { when: conditionOf(when.condition) } : {}),
        verifyBefore: checks('verify-before:'),
        verifyAfter: checks('verify-after:'),
        ...(stop ? { stop: stop.message.trimEnd() } : {}),
        ...(expectRows ? { expectRows: rangeOf(expectRows, part) } : {}),
        ...(batch ? { batch } : {}),
        steps: stop ? [] : stepsOf(part).map(step => (batch ? { ...step, outsideTransaction: true } : step)),
    };
}

/** A part that runs in portions: only an update or a delete of MigQL, to whose condition the script adds the range of a portion. */
function batchOf(entry: BatchEntry, part: Part): PlanBatch {
    if (entry.size < 1) {
        throw new Error(`"batch: ${entry.size} by ${entry.column}" has no rows in a portion. Write a number above 0.`);
    }
    const statement = part.entries.find(isDoEntry)?.statement;
    if (!isUpdate(statement) && !isDelete(statement)) {
        throw new Error('"batch" belongs to a part with one update or delete of MigQL. ' +
            'The script adds the range of each portion to its condition, so native SQL, insert, upsert and actions cannot run in portions.');
    }
    const column = name(entry.column);
    return { size: entry.size, table: name(statement.table), column, key: `${name(statement.alias ?? statement.table)}.${column}`, ...batched(statement) };
}

/** The range of `expect-rows`. One number is both of its ends. */
function rangeOf(entry: ExpectRowsEntry, part: Part): NonNullable<PlanPart['expectRows']> {
    const range = { min: entry.min, max: entry.max ?? entry.min };
    if (range.min > range.max) {
        throw new Error(`"expect-rows: ${range.min}..${range.max}" has the larger number first. Write the range as ${range.max}..${range.min}.`);
    }
    if (!changesRows(part)) {
        throw new Error('"expect-rows" belongs to a part that changes rows: insert, update, delete, upsert or native SQL.');
    }
    return range;
}

/** A part whose statement changes rows: a data statement of MigQL, or native SQL, of which only the database knows. */
function changesRows(part: Part): boolean {
    const statement = part.entries.find(isDoEntry)?.statement;
    return part.entries.some(entry => isNativeEntry(entry) || isInsertEntry(entry) || isUpsertEntry(entry))
        || isInsert(statement) || isUpdate(statement) || isDelete(statement);
}

function stepsOf(part: Part): PlanPart['steps'] {
    const steps = generateSteps(part);
    if (part.entries.some(isNativeEntry)) {
        checkIsOneStatement(steps[0].sql);
    }
    const columns = columnsChangedBy(part);
    return steps.map(step => ({
        sql: step.sql, outsideTransaction: step.outsideTransaction ?? false,
        ...(step.cleanup ? { cleanup: step.cleanup } : {}),
        ...(columns.length > 0 ? { columns } : {}),
    }));
}

/** The column that a statement under do drops or gives another type, as `table.column`. PostgreSQL refuses both while a view uses it. */
function columnsChangedBy(part: Part): string[] {
    const statement = part.entries.find(isDoEntry)?.statement;
    if (!isAlterTable(statement)) {
        return [];
    }
    const action = statement.action;
    const changed = isDropColumn(action) || (isAlterColumn(action) && isSetType(action.change));
    return changed ? [`${statement.table}.${action.column}`] : [];
}

/** Native SQL is sent as one statement. Whether it is one is asked of PostgreSQL's own parser. */
function checkIsOneStatement(sql: string): void {
    let statements: number;
    try {
        statements = parseSync(sql).stmts?.length ?? 0;
    } catch (error) {
        throw new Error(`PostgreSQL cannot read the native SQL: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (statements !== 1) {
        throw new Error(`the native SQL has ${statements} statements. A part is one statement or one block; write two parts.`);
    }
}

function conditionOf(node: Expression): PlanCondition {
    return { text: sourceText(node), sql: expression(node) };
}

function checksOf(entry: VerifyEntry): PlanCondition[] {
    return entry.condition ? [conditionOf(entry.condition)] : entry.checks.map(checkOnRows);
}

/** A check on the rows of one table. The table is the one that stands in front of the columns of the condition. */
function checkOnRows(check: QuantifierCheck): PlanCondition {
    const quantifier = check.quantifier.slice(0, -1);
    const text = `${quantifier}: ${sourceText(check.condition)}`;
    const tables = [...new Set(AstUtils.streamAst(check.condition)
        .filter(isColumnRef)
        .filter(reference => !AstUtils.hasContainerOfType(reference, isSelect))
        .map(reference => reference.table))];
    if (tables.length === 0) {
        throw new Error(`the check "${text}" names no table. Write the table in front of a column: orders.status_id is not null.`);
    }
    if (tables.length > 1) {
        throw new Error(`the check "${text}" names the tables ${tables.join(' and ')}. A check on rows looks at one table.`);
    }
    const from = `from ${name(tables[0])} where (${expression(check.condition)})`;
    switch (quantifier) {
        case 'all': return { text, sql: `not exists (select 1 ${from} is not true)` };
        case 'none': return { text, sql: `not exists (select 1 ${from})` };
        case 'exists': return { text, sql: `exists (select 1 ${from})` };
        default: return { text, sql: `(select count(*) ${from}) = 1` };
    }
}

/** A condition as the author wrote it, on one line. */
function sourceText(node: Expression): string {
    return (node.$cstNode?.text ?? '').replace(/\s+/g, ' ').trim();
}
