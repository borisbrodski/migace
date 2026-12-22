import type { Column, PlanSnippet, SchemaModel, Table } from '@openbrod/migace-core';

/**
 * The context of every question to an LLM: a text of the schema with its comments, what matters most first, as long
 * as the budget allows. It holds the facts of the schema only, never a row of a database or a value of an author.
 */

/** The descriptions after the schema: of the snippets being written, and of earlier ones that touched the tables, newest first. */
export interface ContextDescriptions {
    writing: string[];
    earlier: Array<{ name: string, doc: string }>;
}

/** Four characters to a token; a quarter of the context is kept free for the answer. */
const CHARACTERS_PER_TOKEN = 4;
const SHARE_FOR_THE_QUESTION = 3 / 4;

const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** A column as a question describes it: `- name: character varying(100), not empty. The full name`; with `defaults`, its default too. */
export function columnLine(column: Column, defaults = false): string {
    return `- ${column.name}: ${column.type}${column.typeDetails ? `(${column.typeDetails})` : ''}, ${column.nullable ? 'may be empty' : 'not empty'}` +
        `${defaults && column.default !== undefined ? `, default ${column.default}` : ''}${column.comment ? `. ${column.comment}` : ''}`;
}

function tableText(table: Table): string {
    return [
        `Table ${table.name}${table.comment ? `: ${table.comment}` : ''}`,
        ...table.columns.map(column => columnLine(column, true)),
        ...(table.primaryKey ? [`- primary key ${table.primaryKey.name}: ${table.primaryKey.columns.join(', ')}`] : []),
        ...table.uniques.map(unique => `- unique ${unique.name}: ${unique.columns.join(', ')}`),
        ...table.checks.map(check => `- check ${check.name}: ${check.expression}`),
        ...table.foreignKeys.map(key => `- foreign key ${key.name}: ${key.columns.join(', ')} references ${key.target} (${key.targetColumns.join(', ')})`),
    ].join('\n');
}

/** The tables in the order of choice 2: those of the question, their neighbours by foreign keys step by step, then the rest by name. */
function tableOrder(model: SchemaModel, focus: string[]): Table[] {
    const byTable = new Map(model.tables.map(table => [table.name, table]));
    const neighbours = (name: string) => [
        ...(byTable.get(name)?.foreignKeys.map(key => key.target) ?? []),
        ...model.tables.filter(table => table.foreignKeys.some(key => key.target === name)).map(table => table.name),
    ];
    const order = focus.filter(name => byTable.has(name));
    for (let step = order; step.length > 0;) {
        step = [...new Set(step.flatMap(neighbours))].filter(name => byTable.has(name) && !order.includes(name)).sort(byName);
        order.push(...step);
    }
    order.push(...[...byTable.keys()].filter(name => !order.includes(name)).sort(byName));
    return order.map(name => byTable.get(name)!);
}

/**
 * The context for the tables of a question. Tables are left out from the end, whole; the tables of the question are
 * always in, and `over` says when they alone are longer than the budget.
 */
export function schemaContext(model: SchemaModel, focus: string[], descriptions: ContextDescriptions, budget: number): { text: string, over: boolean } {
    const room = Math.floor(budget * SHARE_FOR_THE_QUESTION) * CHARACTERS_PER_TOKEN;
    const blocks = ['The schema of the database:'];
    let used = blocks[0].length;
    const fits = (text: string) => used + text.length + 2 <= room;
    const add = (text: string) => {
        blocks.push(text);
        used += text.length + 2;
    };
    const tables = tableOrder(model, focus);
    const left: string[] = [];
    for (const table of tables) {
        const text = tableText(table);
        if (focus.includes(table.name) || (left.length === 0 && fits(text))) {
            add(text);
        } else {
            left.push(table.name);
        }
    }
    const over = used > room;
    const types = [
        ...[...model.enums].sort((a, b) => byName(a.name, b.name)).map(each => `Enum ${each.name}: ${each.labels.join(', ')}`),
        ...[...model.domains].sort((a, b) => byName(a.name, b.name)).map(each => `Domain ${each.name}: ${each.type}${each.checks.map(check => `, ${check.expression}`).join('')}`),
    ].join('\n');
    if (types !== '' && left.length === 0 && fits(types)) {
        add(types);
    }
    if (left.length > 0) {
        blocks.push(`Not shown: ${left.length} tables (${left.slice(0, 2).join(', ')}${left.length > 2 ? ', …' : ''}).`);
        return { text: blocks.join('\n\n'), over };
    }
    for (const [title, lines] of [
        ['The snippets that are being written:', descriptions.writing.map(doc => `- ${doc}`)],
        ['Earlier snippets on these tables, newest first:', descriptions.earlier.map(each => `- ${each.name}: ${each.doc}`)],
    ] as const) {
        // A description that does not fit is left out; the shorter ones after it may still fit.
        let block: string = title;
        for (const line of lines) {
            if (fits(`${block}\n${line}`)) {
                block = `${block}\n${line}`;
            }
        }
        if (block !== title) {
            add(block);
        }
    }
    return { text: blocks.join('\n\n'), over };
}

/** The descriptions of the snippets that touched the tables, newest first: a statement or a test row names one of them. */
export function earlierDescriptions(snippets: PlanSnippet[], tables: string[]): Array<{ name: string, doc: string }> {
    const names = tables.map(table => new RegExp(`(^|[^\\w"])"?${table.replace(/[^\w]/g, '\\$&')}"?(?![\\w])`, 'i'));
    return snippets.filter(snippet => snippet.doc !== undefined && (
        snippet.parts.some(part => part.steps.some(step => names.some(name => name.test(step.sql))))
        || (snippet.testData ?? []).some(row => tables.includes(row.table))))
        .map(snippet => ({ name: snippet.name, doc: snippet.doc! }))
        .sort((a, b) => byName(b.name, a.name));
}

/**
 * The context of the questions of one command: built with the budget of `llm.context-length`, and warned about once
 * when the tables of a question alone are longer than that.
 */
export function contextBuilder(budget: number, warn: (text: string) => void): (model: SchemaModel, focus: string[], descriptions: ContextDescriptions) => string {
    let warned = false;
    return (model, focus, descriptions) => {
        const context = schemaContext(model, focus, descriptions, budget);
        if (context.over && !warned) {
            warn(`the context of the LLM is longer than llm.context-length, ${budget} tokens`);
            warned = true;
        }
        return context.text;
    };
}
