import { parseSync } from 'libpg-query';

/**
 * Check constraints as PostgreSQL stores them, read for a value that passes them. Only simple forms are read: a list
 * of values, a comparison with a constant, a range, a length. A value is a candidate: the database has the last word.
 * Call `loadModule()` of libpg-query before reading.
 */

/** The nodes of PostgreSQL's parse tree that a check is read from. */
interface Word { String?: { sval?: string } }
interface Node {
    ColumnRef?: { fields: Word[] };
    TypeCast?: { arg: Node, typeName: { names: Word[] } };
    A_Const?: { ival?: { ival?: number }, fval?: { fval: string }, sval?: { sval?: string } };
    A_Expr?: { kind: string, name: Word[], lexpr: Node, rexpr: Node };
    BoolExpr?: { boolop: string, args: Node[] };
    FuncCall?: { funcname: Word[], args?: Node[] };
    A_ArrayExpr?: { elements?: Node[] };
}

const last = (words: Word[]) => String(words.at(-1)?.String?.sval);

/** The expression of a check as PostgreSQL's parser reads it; nothing when it cannot. */
function parsed(expression: string): Node | undefined {
    try {
        const tree = parseSync(`select ${expression}`) as { stmts: Array<{ stmt: { SelectStmt: { targetList: Array<{ ResTarget: { val: Node } }> } } }> };
        return tree.stmts[0].stmt.SelectStmt.targetList[0].ResTarget.val;
    } catch {
        return undefined;
    }
}

/** The names of the columns that a check names, each once, in the order in which they stand. */
export function columnsOfCheck(expression: string): string[] {
    const names: string[] = [];
    const visit = (node: unknown): void => {
        if (Array.isArray(node)) {
            node.forEach(visit);
        } else if (typeof node === 'object' && node !== null) {
            const fields = (node as Node).ColumnRef?.fields;
            if (fields) {
                names.push(last(fields));
            }
            Object.values(node).forEach(visit);
        }
    };
    visit(parsed(expression));
    return [...new Set(names)];
}

const withoutCast = (node: Node): Node => (node.TypeCast ? withoutCast(node.TypeCast.arg) : node);

const isColumn = (node: Node, column: string) => {
    const fields = withoutCast(node).ColumnRef?.fields;
    return fields !== undefined && last(fields) === column;
};

/** A call of length or char_length on the column. */
function isLength(node: Node, column: string): boolean {
    const call = node.FuncCall;
    return call !== undefined && ['length', 'char_length', 'character_length'].includes(last(call.funcname)) && call.args?.length === 1 && isColumn(call.args[0], column);
}

interface Constant { text?: string, number?: number }

/** A constant: a number, also one that stands as a text with the type of a number, or a text. */
function constant(node: Node): Constant | undefined {
    const value = withoutCast(node).A_Const;
    if (!value) {
        return undefined;
    }
    if (value.ival !== undefined) {
        return { number: value.ival.ival ?? 0 };
    }
    if (value.fval !== undefined) {
        return { number: Number(value.fval.fval) };
    }
    if (value.sval === undefined) {
        return undefined;
    }
    const text = String(value.sval.sval ?? '');
    const type = node.TypeCast ? last(node.TypeCast.typeName.names) : '';
    return /^(int2|int4|int8|numeric|float4|float8)$/.test(type) && /^-?\d+(\.\d+)?$/.test(text) ? { number: Number(text) } : { text };
}

/** What the readable parts of the checks say about a value: the values of a list, and bounds; of the value itself or of its length. */
interface Facts {
    lists: Constant[][];
    value: Bounds;
    length: Bounds;
}

interface Bounds { low?: number, high?: number }

const MIRRORED: Record<string, string> = { '<': '>', '<=': '>=', '>': '<', '>=': '<=', '=': '=' };

/** Narrows the bounds by `subject <operator> bound`, for whole numbers: a value above 2 is at least 3. */
function narrow(bounds: Bounds, operator: string, bound: number): void {
    const low = operator === '>' ? Math.floor(bound) + 1 : operator === '>=' || operator === '=' ? bound : undefined;
    const high = operator === '<' ? Math.ceil(bound) - 1 : operator === '<=' || operator === '=' ? bound : undefined;
    if (low !== undefined) {
        bounds.low = Math.max(bounds.low ?? low, low);
    }
    if (high !== undefined) {
        bounds.high = Math.min(bounds.high ?? high, high);
    }
}

function collect(node: Node, column: string, facts: Facts): void {
    if (node.BoolExpr?.boolop === 'AND_EXPR') {
        node.BoolExpr.args.forEach(each => collect(each, column, facts));
        return;
    }
    const expression = node.A_Expr;
    if (!expression) {
        return;
    }
    const operator = last(expression.name);
    const [left, right] = [expression.lexpr, expression.rexpr];
    if (expression.kind === 'AEXPR_OP_ANY' && operator === '=' && isColumn(left, column)) {
        const values = (withoutCast(right).A_ArrayExpr?.elements ?? []).map(constant);
        if (values.length > 0 && values.every(value => value !== undefined)) {
            facts.lists.push(values as Constant[]);
        }
        return;
    }
    if (expression.kind !== 'AEXPR_OP' || !(operator in MIRRORED)) {
        return;
    }
    // The subject stands on either side: `10 > n` is `n < 10`.
    for (const [subject, other, written] of [[left, right, operator], [right, left, MIRRORED[operator]]] as const) {
        const bound = constant(other);
        if (!bound) {
            continue;
        }
        if (isLength(subject, column) && bound.number !== undefined) {
            narrow(facts.length, written, bound.number);
        } else if (isColumn(subject, column)) {
            if (written === '=') {
                facts.lists.push([bound]);
            } else if (bound.number !== undefined) {
                narrow(facts.value, written, bound.number);
            }
        }
    }
}

const inside = (bounds: Bounds, value: number) => (bounds.low === undefined || value >= bounds.low) && (bounds.high === undefined || value <= bounds.high);

const quoted = (text: string) => `'${text.replace(/'/g, "''")}'`;

/**
 * A value that the checks of a column allow, as a literal of MigQL, or nothing when they tell none: the first value
 * that every list has and that lies inside the bounds; else the lowest number inside the bounds, or the highest when
 * there is no lowest; else a text of the smallest length that the checks ask for. Parts of another form are ignored.
 */
export function valueForChecks(expressions: string[], column: string, facts: { type: string, typeDetails?: string }): string | undefined {
    const read: Facts = { lists: [], value: {}, length: {} };
    for (const expression of expressions) {
        const node = parsed(expression);
        if (node) {
            collect(node, column, read);
        }
    }
    const fits = (value: Constant) => (value.number !== undefined ? inside(read.value, value.number) : inside(read.length, value.text!.length));
    const same = (a: Constant, b: Constant) => a.number === b.number && a.text === b.text;
    if (read.lists.length > 0) {
        const value = read.lists[0].find(each => fits(each) && read.lists.every(list => list.some(other => same(each, other))));
        return value === undefined ? undefined : value.number !== undefined ? String(value.number) : quoted(value.text!);
    }
    const number = read.value.low ?? read.value.high;
    if (number !== undefined) {
        return inside(read.value, number) ? String(number) : undefined;
    }
    const length = read.length.low ?? read.length.high;
    const longest = /^\d+$/.test(facts.typeDetails ?? '') ? Number(facts.typeDetails) : Infinity;
    return length !== undefined && length > 0 && inside(read.length, length) && length <= longest ? quoted('x'.repeat(length)) : undefined;
}

/**
 * The values of a column that the checks of an older release allow and a check of a later one refuses, as literals:
 * what an older version of the application may still write while the later check is not there yet. For lists of
 * values, each value of the older list that the later check does not take; for a range of whole numbers where the
 * older release has no list, the number next to each bound. Nothing, which is not the same as no value, where the
 * checks do not say which values the older version writes: the later check cannot be read, or the older release has
 * neither a list nor the later one a range.
 */
export function valuesRefusedLater(older: string[], later: string, column: string): string[] | undefined {
    const factsOf = (expressions: string[]): Facts | undefined => {
        const read: Facts = { lists: [], value: {}, length: {} };
        for (const expression of expressions) {
            const node = parsed(expression);
            if (!node) {
                return undefined;
            }
            collect(node, column, read);
        }
        return read;
    };
    const [before, after] = [factsOf(older) ?? { lists: [], value: {}, length: {} }, factsOf([later])];
    if (!after) {
        return undefined;
    }
    const same = (a: Constant, b: Constant) => a.number === b.number && a.text === b.text;
    const allowedBy = (facts: Facts) => (value: Constant) => facts.lists.every(list => list.some(other => same(value, other)))
        && (value.number === undefined ? inside(facts.length, value.text!.length) : inside(facts.value, value.number));
    const literal = (value: Constant) => (value.number !== undefined ? String(value.number) : quoted(value.text!));
    if (before.lists.length > 0) {
        return before.lists[0].filter(allowedBy(before)).filter(value => !allowedBy(after)(value)).map(literal);
    }
    if (after.lists.length === 0 && (after.value.low !== undefined || after.value.high !== undefined)) {
        const next = [...(after.value.low === undefined ? [] : [after.value.low - 1]), ...(after.value.high === undefined ? [] : [after.value.high + 1])];
        return next.filter(value => inside(before.value, value)).map(String);
    }
    return undefined;
}
