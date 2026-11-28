import type { PlanPart } from '@migace/core';
import { parseSync } from 'libpg-query';
import type { SchemaFolder, SchemaObject, SchemaStatement } from './schema-folder.js';

/**
 * Snippets do not use the views, functions and procedures of `schema/`: these objects are brought up to date
 * after the snippets, so a snippet would meet whatever version the database happens to have. The names that a
 * part uses are found with PostgreSQL's parser in what the part sends: its statements, conditions and checks.
 */

type Node = unknown;

interface Names {
    relations: string[];
    functions: string[];
    /** A do block was met: its code is a text that the parser does not read. */
    textCode: boolean;
}

/** The names of relations and functions in a statement. Names with a schema in front are not those of the project. */
export function namesIn(sql: string): Names {
    const names: Names = { relations: [], functions: [], textCode: false };
    let tree: Node;
    try {
        tree = parseSync(sql);
    } catch {
        return names;
    }
    // A relation is a RangeVar, also where the tree stores it without its name, as the table of a delete.
    // A call of a function has a funcname and a funcformat, also as the call of a procedure.
    const walk = (node: Node): void => {
        if (Array.isArray(node)) {
            node.forEach(walk);
            return;
        }
        if (node === null || typeof node !== 'object') {
            return;
        }
        const fields = node as Record<string, unknown>;
        if (typeof fields.relname === 'string' && !fields.schemaname) {
            names.relations.push(fields.relname);
        }
        if (Array.isArray(fields.funcname) && 'funcformat' in fields) {
            const parts = (fields.funcname as Array<{ String?: { sval: string } }>).map(part => part.String?.sval ?? '');
            if (parts.length === 1) {
                names.functions.push(parts[0]);
            }
        }
        if ('DoStmt' in fields) {
            names.textCode = true;
        }
        Object.values(fields).forEach(walk);
    };
    walk(tree);
    return names;
}

/** What a part sends to the database: its statements, and its conditions and checks as queries. */
function sqlOf(part: PlanPart): string[] {
    const conditions = [part.when, ...part.verifyBefore, ...part.verifyAfter].filter(condition => condition !== undefined);
    return [...part.steps.map(step => step.sql), ...conditions.map(condition => `select (${condition.sql})`)];
}

/** The objects of the schema folder that a part uses, as "view v_order_totals", in the order they are met. */
export function objectsUsedBy(part: PlanPart, objects: SchemaObject[]): { uses: string[], textCode: boolean } {
    const uses: string[] = [];
    let textCode = false;
    for (const sql of sqlOf(part)) {
        const names = namesIn(sql);
        textCode ||= names.textCode;
        const found = [
            ...names.relations.map(name => objects.find(object => object.kind === 'view' && object.name === name)),
            ...names.functions.map(name => objects.find(object => (object.kind === 'function' || object.kind === 'procedure') && object.name === name)),
        ];
        for (const object of found) {
            if (object && !uses.includes(`${object.kind} ${object.name}`)) {
                uses.push(`${object.kind} ${object.name}`);
            }
        }
    }
    return { uses, textCode };
}

/**
 * An index, a default or a constraint in the install statements that uses a function of the schema folder.
 * The install runs these statements before the objects, and no snippet can create them.
 */
export function limits(schema: SchemaFolder): string[] {
    const functions = new Set(schema.objects.filter(object => object.kind === 'function').map(object => object.name));
    return schema.install.flatMap(statement => {
        const used = [...new Set(namesIn(statement.sql).functions.filter(name => functions.has(name)))];
        const what = whatIsCreated(statement);
        return what ? used.map(name => `schema/${statement.file}:${statement.line}: ${what} uses the function ${name} of schema/. ` +
            'This version cannot create it: the install runs it before the functions, and a snippet cannot use them (question 68).') : [];
    });
}

/** "the index ix", "the table orders" for a statement that creates or changes one. */
function whatIsCreated(statement: SchemaStatement): string | undefined {
    const tree = parseSync(statement.sql) as unknown as { stmts: Array<{ stmt: Record<string, Record<string, unknown>> }> };
    const [type, body] = Object.entries(tree.stmts[0].stmt)[0];
    switch (type) {
        case 'IndexStmt': return `the index ${String(body.idxname)}`;
        case 'CreateStmt':
        case 'AlterTableStmt': return `the table ${String((body.relation as { relname: string }).relname)}`;
        default: return undefined;
    }
}
