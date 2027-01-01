import type { CheckConstraint, Column, ForeignKey, Index, KeyConstraint, SchemaModel, Table } from './model.js';

/**
 * The description of a schema (M7.29): every object that matters, with its properties that matter, as a value that is
 * written as JSON. It is made from the model, by this code, which knows no database, and a procedure of each database
 * holds a real schema against it.
 *
 * Its rules. A thing with a name is a key: tables, columns, constraints, indexes. Where an order has a meaning the
 * value is a list: the columns of a key or an index, the labels of an enum. A type is the type of the model with its
 * numbers as numbers. A property that has its plain value is left out, as the model leaves it out. An expression is
 * the text that the database gives back, with white space as one space outside its texts, in a list: a database can
 * write one expression in more than one form, and an expression of a database agrees when it is one of them.
 *
 * Not in it, and never compared: comments, owners and rights, storage, statistics, the order of the columns of a
 * table, the start value of a sequence and the value that it has reached, the rows.
 */

/** The format of a description. A procedure reads every format up to its own. */
export const DESCRIPTION_FORMAT = 1;

/** The kinds of object that a description covers. A check reports a difference only within these. */
export const DESCRIBED_KINDS = ['tables', 'sequences', 'enums', 'domains'] as const;

/** An expression in every form that its database gives it; the last one is the form that stays. */
export type DescribedExpression = string[];

export interface DescribedColumn {
    type: string;
    length?: number;
    precision?: number;
    scale?: number;
    /** The number of dimensions of a list. */
    array?: number;
    mandatory: boolean;
    default?: DescribedExpression;
    identity?: 'always' | 'by default';
    computed?: DescribedExpression;
}

export interface DescribedKey {
    columns: string[];
    'nulls-not-distinct'?: true;
}

export interface DescribedForeignKey {
    columns: string[];
    references: { table: string, columns: string[] };
    'on-update': string;
    'on-delete': string;
    deferrable?: 'initially immediate' | 'initially deferred';
}

export interface DescribedCheck {
    expression: DescribedExpression;
}

/** A column of an index: a column of the table, or an expression, with what is not plain about its order. */
export type DescribedIndexColumn = ({ column: string } | { expression: DescribedExpression }) & {
    descending?: true;
    nulls?: 'first' | 'last';
    'operator-class'?: string;
    collation?: string;
};

export interface DescribedIndex {
    columns: DescribedIndexColumn[];
    unique: boolean;
    method: string;
    condition?: DescribedExpression;
    'nulls-not-distinct'?: true;
}

export interface DescribedTable {
    columns: Record<string, DescribedColumn>;
    'primary-key'?: { name: string, columns: string[] };
    unique?: Record<string, DescribedKey>;
    'foreign-keys'?: Record<string, DescribedForeignKey>;
    checks?: Record<string, DescribedCheck>;
    indexes?: Record<string, DescribedIndex>;
}

export interface DescribedSequence {
    type: string;
    increment: number;
    minimum: string;
    maximum: string;
    cache: number;
    cycle: boolean;
}

export interface DescribedDomain {
    type: string;
    mandatory: boolean;
    default?: DescribedExpression;
    checks?: Record<string, DescribedCheck>;
}

export interface SchemaDescription {
    format: number;
    covers: string[];
    tables: Record<string, DescribedTable>;
    sequences: Record<string, DescribedSequence>;
    enums: Record<string, { labels: string[] }>;
    domains: Record<string, DescribedDomain>;
}

/** Every run of white space as one space, outside the texts and the quoted names of an expression, and none at its ends. */
export function oneSpaceOutsideTexts(expression: string): string {
    let result = '';
    for (let index = 0; index < expression.length; index++) {
        const character = expression[index];
        if (character === "'" || character === '"') {
            let end = index + 1;
            while (end < expression.length && (expression[end] !== character || expression[end + 1] === character)) {
                end += expression[end] === character ? 2 : 1;
            }
            result += expression.slice(index, end + 1);
            index = end;
        } else if (/\s/.test(character)) {
            result += result.endsWith(' ') ? '' : ' ';
        } else {
            result += character;
        }
    }
    return result.trim();
}

/**
 * Every form that a database gives an expression, for the text that the model has: the reader of a database knows
 * them. The last one is the form that stays, the text of the model itself.
 */
export type FormsOf = (text: string) => string[];

/** The expression of the model in all its forms, each once and with one space, the text of the model last. */
function expressionWith(forms: FormsOf): (text: string) => DescribedExpression {
    return text => {
        const own = oneSpaceOutsideTexts(text);
        return [...new Set(forms(text).map(oneSpaceOutsideTexts).filter(form => form !== own)), own];
    };
}
type Expression = ReturnType<typeof expressionWith>;
const byName = <Item extends { name: string }>(items: Item[]): Item[] => [...items].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
/** The items by their names, in the order of the names; nothing for no item. */
function named<Item extends { name: string }, Described>(items: Item[], describe: (item: Item) => Described): Record<string, Described> | undefined {
    return items.length === 0 ? undefined : Object.fromEntries(byName(items).map(item => [item.name, describe(item)]));
}
const present = <Value extends object>(value: Value): Value => Object.fromEntries(Object.entries(value).filter(([, each]) => each !== undefined)) as Value;

/** The type of the model with its numbers: `character varying[]` with the details `10` is a list of texts of ten characters. */
function typeOf(column: Pick<Column, 'type' | 'typeDetails'>): Pick<DescribedColumn, 'type' | 'length' | 'precision' | 'scale' | 'array'> {
    const [, type, lists] = /^(.*?)((?:\[\])*)$/.exec(column.type)!;
    const numbers = (column.typeDetails ?? '').split(',').filter(each => each.trim() !== '').map(Number);
    const isNumber = type === 'numeric' || type === 'decimal';
    const isText = /^(character|character varying|bit|bit varying)$/.test(type);
    return present({
        type,
        length: isText ? numbers[0] : undefined,
        precision: isText ? undefined : numbers[0],
        scale: isNumber ? numbers[1] : undefined,
        array: lists.length > 0 ? lists.length / 2 : undefined,
    });
}

function describeColumn(column: Column, expression: Expression): DescribedColumn {
    return present({
        ...typeOf(column),
        mandatory: !column.nullable,
        default: column.default === undefined ? undefined : expression(column.default),
        identity: column.identity,
        computed: column.generated === undefined ? undefined : expression(column.generated),
    });
}

const describeKey = (key: KeyConstraint): DescribedKey => present({ columns: key.columns, 'nulls-not-distinct': key.nullsNotDistinct });

const describeForeignKey = (key: ForeignKey): DescribedForeignKey => present({
    columns: key.columns, references: { table: key.target, columns: key.targetColumns }, 'on-update': key.onUpdate, 'on-delete': key.onDelete, deferrable: key.deferrable,
});

const describeCheck = (check: CheckConstraint, expression: Expression): DescribedCheck => ({ expression: expression(check.expression) });

/**
 * A column of an index as the model has it, a text: a column of the table, perhaps with an operator class and with
 * what is not plain about its order, or an expression.
 */
function describeIndexColumn(text: string, table: Pick<Table, 'columns'>, expression: Expression): DescribedIndexColumn {
    const [, rest, order, nulls] = /^(.*?)( DESC| ASC)?( NULLS FIRST| NULLS LAST)?$/s.exec(text)!;
    const columnOf = (name: string) => table.columns.find(column => column.name === name || `"${column.name.replace(/"/g, '""')}"` === name)?.name;
    const [, first, collation, operatorClass] = /^(.*?)(?: COLLATE (\S+))?(?: ([A-Za-z_][\w.]*))?$/s.exec(rest)!;
    const ordered = { descending: order === ' DESC' ? true as const : undefined, nulls: nulls === undefined ? undefined : nulls === ' NULLS FIRST' ? 'first' as const : 'last' as const };
    if (columnOf(rest) !== undefined) {
        return present({ column: columnOf(rest)!, ...ordered });
    }
    if (columnOf(first) !== undefined) {
        return present({ column: columnOf(first)!, ...ordered, 'operator-class': operatorClass, collation });
    }
    return present({ expression: expression(rest), ...ordered });
}

const describeIndex = (index: Index, table: Pick<Table, 'columns'>, expression: Expression): DescribedIndex => present({
    columns: index.columns.map(column => describeIndexColumn(column, table, expression)), unique: index.unique, method: index.method,
    condition: index.condition === undefined ? undefined : expression(index.condition), 'nulls-not-distinct': index.nullsNotDistinct,
});

function describeTable(table: Table, expression: Expression): DescribedTable {
    return present({
        columns: named(table.columns, column => describeColumn(column, expression)) ?? {},
        'primary-key': table.primaryKey && { name: table.primaryKey.name, columns: table.primaryKey.columns },
        unique: named(table.uniques, describeKey),
        'foreign-keys': named(table.foreignKeys, describeForeignKey),
        checks: named(table.checks, check => describeCheck(check, expression)),
        indexes: named(table.indexes, index => describeIndex(index, table, expression)),
    });
}

/**
 * The description of the schema that a model holds. `forms` gives the other forms of an expression, where the reader
 * of the database that the model came from knows them; without it an expression has the text of the model alone.
 */
export function describeSchema(model: SchemaModel, forms: FormsOf = text => [text]): SchemaDescription {
    const expression = expressionWith(forms);
    return {
        format: DESCRIPTION_FORMAT,
        covers: [...DESCRIBED_KINDS],
        tables: named(model.tables, table => describeTable(table, expression)) ?? {},
        sequences: named(model.sequences, sequence => ({
            type: sequence.type, increment: Number(sequence.increment), minimum: sequence.min, maximum: sequence.max, cache: Number(sequence.cache), cycle: sequence.cycle,
        })) ?? {},
        enums: named(model.enums, each => ({ labels: each.labels })) ?? {},
        domains: named(model.domains, domain => present({
            ...typeOf(domain), mandatory: !domain.nullable, default: domain.default === undefined ? undefined : expression(domain.default), checks: named(domain.checks, check => describeCheck(check, expression)),
        })) ?? {},
    };
}

/** The description as the text that a script carries and a person reads: the same text for the same schema. */
export function descriptionText(description: SchemaDescription): string {
    return `${JSON.stringify(description, null, 2)}\n`;
}
