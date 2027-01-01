import { insertOrder, type Reference, type SchemaModel } from '@openbrod/migace-core';
import { newUid } from '@openbrod/migace-migql';
import { ownParents } from '../generated-rows.js';
import type { GeneratedSnippet } from './order.js';
import type { GeneratedPart, PartBody } from './parts.js';
import { name } from './sql.js';
import { TODO } from './todos.js';

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

/** A time stamp of a snippet, `YYYYMMDD-HHMM`, in local time. */
function stampOf(time: Date): string {
    return `${time.getFullYear()}${pad(time.getMonth() + 1)}${pad(time.getDate())}-${pad(time.getHours())}${pad(time.getMinutes())}`;
}

function timeOf(stamp: string): Date {
    const [, year, month, day, hour, minute] = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)$/.exec(stamp)!.map(Number);
    return new Date(year, month - 1, day, hour, minute);
}

/**
 * The time stamps of `count` new snippets: now, or one minute after the latest snippet that exists when now is not later,
 * and one minute apart.
 */
export function stampsFor(now: Date, existing: string[], count: number): string[] {
    const latest = [...existing].sort().at(-1);
    const minute = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes());
    const first = latest !== undefined && stampOf(minute) <= latest ? new Date(timeOf(latest).getTime() + 60_000) : minute;
    return Array.from({ length: count }, (_, index) => stampOf(new Date(first.getTime() + index * 60_000)));
}

export const fileName = (stamp: string, name: string) => `${stamp}-${name}.migql.yaml`;

/** A value stays on the line of its key when YAML and MigQL read it the same there. A name in quotes is the name without them for both, also in a list. */
function fitsOnLine(value: string): boolean {
    if (NAME_OR_LIST.test(value)) {
        return true;
    }
    return !value.includes('\n') && !/:(\s|$)|\s#/.test(value) && !/^[\s'"@`%[\]{},&*!>|?#-]/.test(value) && value.trim() === value && value !== '';
}

/** `key: value`, or the value as a literal block under the key. */
function entry(indent: string, key: string, value: string): string[] {
    return fitsOnLine(value) ? [`${indent}${key}: ${value}`] : [`${indent}${key}: |`, ...value.split('\n').map(line => `${indent}  ${line}`)];
}

/** An item of the list `new-column`: a statement, or the SQL of a database under its name. Either stands in a literal block where YAML would read its line another way. */
function item(written: string): string[] {
    const native = /^([a-z]+): (.*)$/s.exec(written);
    if (native) {
        const [first, ...more] = entry('', native[1], native[2]);
        return [`        - ${first}`, ...more.map(line => `          ${line}`)];
    }
    return fitsOnLine(written) ? [`        - ${written}`] : ['        - |', ...written.split('\n').map(line => `          ${line}`)];
}

/**
 * What a flow map takes: a name, also in quotes, or a literal. A list and an expression need the block form, and so
 * does a name in quotes with a sign in it that YAML reads on a line: a brace, a bracket, a comma, a number sign, a colon.
 */
const QUOTED_NAME = '"(?:[^"{}\\[\\],#:]|"")*"';
const NAME_OR_LIST = new RegExp(`^(${QUOTED_NAME}|\\[(?:\\w+|${QUOTED_NAME})(?:, (?:\\w+|${QUOTED_NAME}))*\\])$`);
const FLOW_VALUE = new RegExp(`^([\\w.-]+|${QUOTED_NAME}|'(?:[^']|'')*')$`);

/** The longest line of an action in flow form; the bookshop's snippets have lines of 121 characters. */
const MAX_LINE = 140;

function bodyLines(body: PartBody): string[] {
    if ('do' in body) {
        return entry('      ', 'do', body.do);
    }
    if ('native' in body) {
        return ['      native:', ...entry('        ', 'postgresql', body.native)];
    }
    const flow = `      ${body.action}: { ${body.parameters.map(([key, value]) => `${key}: ${value}`).join(', ')} }`;
    const inFlow = body.parameters.every(([, value]) => FLOW_VALUE.test(value));
    return [
        ...(inFlow && flow.length <= MAX_LINE ? [flow] : [`      ${body.action}:`, ...body.parameters.flatMap(([key, value]) => entry('        ', key, value))]),
        ...(body.newColumn ? ['      new-column:', ...body.newColumn.flatMap(item)] : []),
    ];
}

function partLines(part: GeneratedPart): string[] {
    return [
        `  - ${part.name}:`,
        ...entry('      ', 'doc', part.doc),
        ...(part.todo ? entry('      ', 'todo', part.todo) : []),
        ...bodyLines(part.body),
        '',
    ];
}

/** What a snippet changes, from the summaries of its parts: `Adds the column customer.loyalty_level; makes …`. */
function snippetDoc(parts: GeneratedPart[]): string {
    const text = parts.map(part => part.summary.replace(/\.$/, '')).map((sentence, index) => (index === 0 ? sentence : sentence.charAt(0).toLowerCase() + sentence.slice(1))).join('; ');
    return text === '' ? 'Still to write' : text;
}

/** A row that the proof inserts after the snippet: one with a value in every column, or one with only the mandatory columns. */
export interface TestEntry {
    table: string;
    fill: 'all' | 'required';
    /** The name by which an entry behind this one points to the row. */
    as?: string;
    /** The values that the entry gives: columns with a literal of MigQL each. */
    row?: Array<[column: string, literal: string]>;
    /** The columns that take their value from a row with a name: the column, the name of the row, and the column of that row. */
    refers?: Array<[column: string, row: string, from: string]>;
}

/**
 * The test data entries of a snippet: a full and a minimal row for every table whose shape a part changes, in an order
 * in which the proof can insert them. With the schema that the snippets reach, a row of a table whose key is a foreign
 * key gets a row of the parent of its own.
 */
export function testEntries(snippet: GeneratedSnippet, model?: SchemaModel): TestEntry[] {
    const entries = twoRowsOfEachTable(snippet);
    return model ? withARowOfTheParentEach(entries, model) : entries;
}

/**
 * M7.28-AC-05: before each test row of a table whose key is a foreign key stands a row of the parent of its own, with
 * a name, and the test row points to it. A parent that is such a table itself gets its parent first.
 */
function withARowOfTheParentEach(entries: TestEntry[], model: SchemaModel): TestEntry[] {
    const parentsOf = ownParents<TestEntry>(model);
    return entries.flatMap(entry => {
        const parents = parentsOf(entry.table, (table, as, refers) => ({ table, fill: entry.fill, as, ...(refers.length > 0 ? { refers } : {}) }));
        return [...parents.before, { ...entry, ...(parents.refers.length > 0 ? { refers: parents.refers } : {}) }];
    });
}

/**
 * A full and a minimal row for every table whose shape a part changes. A table stands after the tables that its
 * foreign keys point to. A table that points to itself, or to a table of its ring that stands later, gets its minimal
 * row first and its full row at the end, when a row to point to is there.
 */
function twoRowsOfEachTable(snippet: GeneratedSnippet): TestEntry[] {
    const pointsTo = new Map<string, Reference[]>(snippet.parts.flatMap(part => (part.testTable !== undefined ? [[part.testTable, []]] : [])));
    for (const part of snippet.parts) {
        if (part.pointsTo) {
            pointsTo.get(part.owner)?.push({ name: part.name, target: part.pointsTo.table, waits: part.pointsTo.waits });
        }
    }
    const order = insertOrder([...pointsTo].map(([table, references]) => ({ name: table, references })));
    // A ring in which no row can be the first: the order of the parts stays, and the rows are refused with the reason.
    const tables = 'ring' in order ? [...pointsTo.keys()] : order.tables;
    const fullRowsLater: TestEntry[] = [];
    const entries = tables.flatMap((table, index): TestEntry[] => {
        if (pointsTo.get(table)!.some(reference => tables.indexOf(reference.target) >= index)) {
            fullRowsLater.push({ table, fill: 'all' });
            return [{ table, fill: 'required' }];
        }
        return [{ table, fill: 'all' }, { table, fill: 'required' }];
    });
    return [...entries, ...fullRowsLater];
}

/** An entry of `testdata`, with its values in a flow map on one line where YAML reads that as MigQL does. */
function entryLines(testEntry: TestEntry): string[] {
    const row: Array<[string, string]> = [...(testEntry.refers ?? []).map(([column, from, of]): [string, string] => [column, `${from}.${name(of)}`]), ...(testEntry.row ?? [])];
    const flow = `    row: { ${row.map(([column, literal]) => `${name(column)}: ${literal}`).join(', ')} }`;
    // One line also when it is long: below each other, every text would need a block of its own. But YAML reads " #" as a comment also inside the quotes of a flow map.
    const inFlow = row.every(([, literal]) => !/\s#/.test(literal));
    return [
        ...entry('    ', 'table', name(testEntry.table)).map((line, index) => (index === 0 ? `  - ${line.trimStart()}` : line)),
        ...(testEntry.as ? [`    as: ${testEntry.as}`] : []),
        `    fill: ${testEntry.fill}`,
        ...(row.length === 0 ? [] : inFlow ? [flow] : ['    row:', ...row.flatMap(([column, literal]) => entry('      ', name(column), literal))]),
    ];
}

/** The text of a snippet file in the profile of the bookshop's snippets. A snippet without parts reminds the author with a `todo`. */
export function snippetText(snippet: GeneratedSnippet, migration: string, uid: string): string {
    const entries = snippet.entries ?? testEntries(snippet);
    return [
        `migration: ${migration}`,
        `uid: ${uid}`,
        ...entry('', 'doc', snippet.doc ?? snippetDoc(snippet.parts)),
        '',
        'parts:',
        ...(snippet.parts.length === 0 ? ['  - write-the-parts:', `      todo: ${TODO.noParts.text()}`, ''] : snippet.parts.flatMap(partLines)),
        ...(entries.length === 0 ? [] : ['testdata:', ...entries.flatMap(entryLines), '']),
    ].join('\n');
}

export { newUid };
