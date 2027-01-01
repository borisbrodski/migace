import { AstUtils } from 'langium';
import type { DataType, Expression, RanCondition, Select } from '../../src/generated/ast.js';
import { isFormerNamesEntry, isSnippet, isUidEntry } from '../../src/generated/ast.js';
import { isArchived } from '../../src/model/snippet.js';
import { isConditionName } from '../../src/references/names.js';
import { type TypeSpec, typeSpecOf } from '../../src/actions/parameters.js';
import { knownStandardName, knownType } from '../../src/types.js';
import { mainFunction } from '../../src/functions.js';
import { name, text } from './names.js';

/** Functions of the statement language that PostgreSQL spells differently. All others keep their name. */
const FUNCTIONS: Record<string, (args: string[]) => string> = {
    days: args => `make_interval(days => ${args.join(', ')})`,
};

export function expression(node: Expression): string {
    const not = (negated: boolean) => (negated ? ' not' : '');
    switch (node.$type) {
        case 'BinaryExpression': return `${expression(node.left)} ${node.operator.toLowerCase()} ${expression(node.right)}`;
        case 'NotExpression': return `not ${expression(node.operand)}`;
        case 'NegativeExpression': return `-${expression(node.operand)}`;
        case 'IsNullExpression': return `${expression(node.operand)} is${not(node.negated)} null`;
        case 'InExpression': return `${expression(node.operand)}${not(node.negated)} in ` +
            `(${node.query ? select(node.query) : node.values.map(expression).join(', ')})`;
        case 'BetweenExpression': return `${expression(node.operand)}${not(node.negated)} between ` +
            `${expression(node.low)} and ${expression(node.high)}`;
        case 'LikeExpression': return `${expression(node.operand)}${not(node.negated)} like ${expression(node.pattern)}`;
        case 'ParenExpression': return `(${expression(node.expression)})`;
        case 'SubqueryExpression': return `(${select(node.query)})`;
        case 'ExistsExpression': return `exists (${select(node.query)})`;
        case 'CaseExpression': return [
            'case',
            ...(node.subject ? [expression(node.subject)] : []),
            ...node.branches.map(branch => `when ${expression(branch.condition)} then ${expression(branch.result)}`),
            ...(node.otherwise ? [`else ${expression(node.otherwise)}`] : []),
            'end',
        ].join(' ');
        case 'CastExpression': return `cast(${expression(node.expression)} as ${dataType(node.type)})`;
        case 'NextValueExpression': return `nextval(${text(name(node.sequence))})`;
        case 'CurrentValue': return node.value.toLowerCase();
        case 'FunctionCall': return functionCall(node.name, node.star ? ['*'] : node.arguments.map(expression));
        case 'ColumnRef': return `${name(node.table)}.${name(node.column)}`;
        // In a condition a name stands for its definition under `let`. Everywhere else it is a column.
        case 'NameRef': return isConditionName(node) && node.target.ref
            ? `(${expression(node.target.ref.condition)})`
            : name(node.target.$refText);
        case 'ColumnExists': return columnQuestion(node.table, node.column, '');
        case 'ColumnNullable': return columnQuestion(node.table, node.column, ` and${not(!node.negated)} a.attnotnull`);
        case 'ColumnHasType': return columnQuestion(node.table, node.column, ` and format_type(a.atttypid, a.atttypmod) = ${text(catalogType(node.type))}`);
        case 'TableExists': return relationExists(node.table, ['r', 'p']);
        case 'TableHasRows': return tableHasRows(node.table);
        case 'IndexExists': return relationExists(node.index, ['i', 'I']);
        case 'SequenceExists': return relationExists(node.sequence, ['S']);
        case 'ConstraintExists': return 'exists (select 1 from pg_constraint k join pg_class c on c.oid = k.conrelid ' +
            `join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = ${text(node.table)} and k.conname = ${text(node.constraint)})`;
        case 'RanCondition': return ranCondition(node);
        case 'StringLiteral': return text(node.value);
        case 'NumberLiteral': return node.$cstNode?.text ?? String(node.value);
        case 'DateLiteral': return `date ${text(node.value)}`;
        case 'NullLiteral': return 'null';
        case 'BooleanLiteral': return String(node.value);
        default: throw new Error(`${node.$type} cannot be generated for PostgreSQL yet.`);
    }
}

/*
 * The questions of the part API read the catalogue of the schema of the run. A run sets the search path to that
 * schema, so it is current_schema(); a relation of the same name in another schema does not change the answer.
 */

function relationExists(written: string, kinds: string[]): string {
    return 'exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace ' +
        `where n.nspname = current_schema() and c.relname = ${text(written)} and c.relkind in (${kinds.map(text).join(', ')}))`;
}

function columnQuestion(table: string, column: string, condition: string): string {
    return 'exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace ' +
        `where n.nspname = current_schema() and c.relname = ${text(table)} and a.attname = ${text(column)} and a.attnum > 0 and not a.attisdropped${condition})`;
}

/** A function of the script reads the table, so that a table that does not exist gives false. */
function tableHasRows(table: string): string {
    return `pg_temp.migace_has_rows(${text(table)})`;
}

/** A type as PostgreSQL's format_type writes it: `character varying(20)`, `numeric(10,2)`, `timestamp(3) without time zone`. */
function catalogType(type: DataType): string {
    const spec = typeSpec(type);
    const known = spec.quoted ? undefined : knownStandardName(spec.name);
    if (!known) {
        return typeText(spec);
    }
    if (spec.parameters.length === 0) {
        return known;
    }
    const [first, ...rest] = known.split(' ');
    return /^time/.test(known)
        ? [`${first}(${spec.parameters.join(',')})`, ...rest].join(' ')
        : `${known}(${spec.parameters.join(',')})`;
}

/** Asks the ledger whether a part ran on this database. The script brings the function with it. */
function ranCondition(node: RanCondition): string {
    const part = node.part.ref;
    const uid = part ? AstUtils.getContainerOfType(part, isSnippet)?.entries.find(isUidEntry)?.value : undefined;
    if (!part || !uid) {
        throw new Error(`The part "${node.part.$refText}" of a "ran" condition is not known, or its snippet has no uid.`);
    }
    if (node.release) {
        throw new NeedsReleaseFiles(`"ran ${node.part.$refText} from ${node.release}" needs the checksums of a release file. A condition cannot read them yet; write the condition without "from".`);
    }
    // Every database that the project supports has run an archived snippet: the answer is known without the ledger.
    if (isArchived(AstUtils.getContainerOfType(part, isSnippet))) {
        return 'true';
    }
    // The ledger may hold the rows of the part under a name it had before.
    const names = [part.name, ...part.entries.filter(isFormerNamesEntry).flatMap(entry => entry.names)];
    return `pg_temp.migace_ran(${text(uid)}, array[${names.map(text).join(', ')}])`;
}

/** A condition that asks for the version of a part that a release shipped. */
export class NeedsReleaseFiles extends Error { }

export function select(query: Select): string {
    return `select ${query.items.map(expression).join(', ')} from ${name(query.table)}` +
        (query.alias ? ` ${name(query.alias)}` : '') +
        (query.condition ? ` where ${expression(query.condition)}` : '');
}

export function dataType(type: DataType): string {
    return typeText(typeSpec(type));
}

export function typeSpec(type: DataType): TypeSpec {
    return typeSpecOf(type);
}

export function typeText(type: TypeSpec): string {
    return typeName(type) + (type.parameters.length > 0 ? `(${type.parameters.join(', ')})` : '');
}

/** A type that MigQL knows has the same name in PostgreSQL. Every other type is a type of the schema with an exact name. */
export function typeName(type: TypeSpec): string {
    // One name means another type in quotes than without them: "char" is the type of one byte of PostgreSQL's catalogs, char is character(1).
    return knownTypeOf(type) ?? (type.quoted && type.name === 'char' ? '"char"' : name(type.name));
}

/** The type of the list of MigQL, if it is one. A type name in quotes is always a type of the schema. */
export function knownTypeOf(type: TypeSpec): string | undefined {
    return type.quoted ? undefined : knownType(type.name);
}

/**
 * The aliases of MigQL that PostgreSQL has as functions of its own. An alias generates, on each database, the function
 * that is nearest to its name; every other alias generates the function of its main name.
 */
const OWN_FUNCTIONS = new Set(['substr', 'char_length']);

/** The function of PostgreSQL that a written name of a MigQL function generates, or nothing for a name that is no function of MigQL. */
export function generatedFunction(written: string): string | undefined {
    const name = written.toLowerCase();
    return OWN_FUNCTIONS.has(name) && mainFunction(name) !== undefined ? name : mainFunction(name);
}

function functionCall(written: string, args: string[]): string {
    // A name that is no function of MigQL has an error of its own and keeps its name.
    const called = generatedFunction(written) ?? written.toLowerCase();
    const special = FUNCTIONS[called];
    return special ? special(args) : `${called}(${args.join(', ')})`;
}
