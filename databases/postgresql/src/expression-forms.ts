import type { Database, FormsOf, SchemaModel, Table } from '@openbrod/migace-core';
import { indexColumns } from './schema-reader.js';

/**
 * The forms of an expression (M7.29-AC-18). PostgreSQL does not keep what an author wrote: it keeps a tree and prints
 * it. And it reads its own print back into another tree for some expressions, whose print is another text; from then
 * on the text stays. A check `place in ('HALL', 'CELLAR')` on a `varchar` is
 * `ANY ((ARRAY['HALL'::character varying, …])::text[])` after an install and
 * `ANY (ARRAY[('HALL'::character varying)::text, …])` after a dump and a load. Both are the same check.
 *
 * So an expression of a table is sent through its database until its text stays: a table of the session with the
 * columns of the real one gets the expression, as a check, as the condition of an index or as a default, and the
 * catalog is asked what it has become. The real table is not touched, and the table of the session is gone afterwards.
 * An expression that cannot be read alone keeps its text: nothing is known about its other forms.
 */

/** `generated` is the expression of a computed column; `index` the columns and expressions of an index, as its definition lists them. */
export type ExpressionKind = 'check' | 'condition' | 'default' | 'generated' | 'index';

/** Every form of an expression, by the columns of its table, its kind and its first text. The forms do not depend on the database that is asked. */
const KNOWN = new Map<string, string[]>();
/** How often an expression is read back at most. */
const ROUNDS = 4;

const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;
const SCRATCH = 'migace_forms';

const keyOf = (table: Table, kind: ExpressionKind, text: string, column = '') =>
    JSON.stringify([table.columns.map(each => [each.name, each.type, each.typeDetails ?? '']), kind, column, text]);

/** One trip of an expression through the table of the session: the text that the catalog has for it afterwards. */
async function readBack(database: Database, kind: ExpressionKind, text: string, column: string): Promise<string> {
    const scratch = `pg_temp.${SCRATCH}`;
    if (kind === 'check') {
        await database.send(`alter table ${scratch} add constraint migace_form check (${text})`);
        const [row] = await database.query(`select pg_get_expr(c.conbin, c.conrelid) as text from pg_constraint c where c.conrelid = '${scratch}'::regclass and c.conname = 'migace_form'`);
        await database.send(`alter table ${scratch} drop constraint migace_form`);
        return String(row.text);
    }
    if (kind === 'condition') {
        await database.send(`create index migace_form on ${scratch} (${quoted(column)}) where ${text}`);
        const [row] = await database.query("select pg_get_expr(i.indpred, i.indrelid) as text from pg_index i where i.indexrelid = 'pg_temp.migace_form'::regclass");
        await database.send('drop index pg_temp.migace_form');
        return String(row.text);
    }
    if (kind === 'generated') {
        // The table of the session has the column as a plain one: the expression is tried on a column of its type beside it.
        const [{ type }] = await database.query(`select format_type(a.atttypid, a.atttypmod) as type from pg_attribute a where a.attrelid = '${scratch}'::regclass and a.attname = $1`, [column]);
        await database.send(`alter table ${scratch} add column migace_form ${String(type)} generated always as (${text}) stored`);
        const [row] = await database.query(`select pg_get_expr(d.adbin, d.adrelid) as text from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
            where d.adrelid = '${scratch}'::regclass and a.attname = 'migace_form'`);
        await database.send(`alter table ${scratch} drop column migace_form`);
        return String(row.text);
    }
    if (kind === 'index') {
        // `column` is the access method here. The text is the list of the index, and comes back as the list of its definition.
        await database.send(`create index migace_form on ${scratch} using ${column} (${text})`);
        const [row] = await database.query("select pg_get_indexdef('pg_temp.migace_form'::regclass) as text");
        await database.send('drop index pg_temp.migace_form');
        return indexColumns(String(row.text)).join(', ');
    }
    await database.send(`alter table ${scratch} alter column ${quoted(column)} set default ${text}`);
    const [row] = await database.query(`select pg_get_expr(d.adbin, d.adrelid) as text from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
        where d.adrelid = '${scratch}'::regclass and a.attname = $1`, [column]);
    await database.send(`alter table ${scratch} alter column ${quoted(column)} drop default`);
    return String(row.text);
}

/**
 * The model with every check, every condition of an index and every default of its tables, and the query of every
 * view and materialized view, in the form in which the text stays. Every form on the way is kept, for the description of a schema.
 */
/** What beside its text tells one expression of a table from another: the column of a default and of a computed column, the method of an index. */
const keyed = (each: { kind: ExpressionKind, column: string }) => (each.kind === 'check' || each.kind === 'condition' ? '' : each.column);

export async function withStayingExpressions(database: Database, schema: string, model: SchemaModel): Promise<SchemaModel> {
    const tables: Table[] = [];
    for (const table of model.tables) {
        const wanted: Array<{ kind: ExpressionKind, text: string, column: string }> = [
            ...table.checks.map(check => ({ kind: 'check' as const, text: check.expression, column: '' })),
            ...(table.columns.length === 0 ? [] : table.indexes.flatMap(index => (index.condition === undefined ? [] : [{ kind: 'condition' as const, text: index.condition, column: table.columns[0].name }]))),
            ...table.columns.flatMap(column => (column.default === undefined ? [] : [{ kind: 'default' as const, text: column.default, column: column.name }])),
            ...table.columns.flatMap(column => (column.generated === undefined ? [] : [{ kind: 'generated' as const, text: column.generated, column: column.name }])),
            // An index of plain columns has nothing that could be read another way.
            ...table.indexes.flatMap(index => (index.columns.some(each => each.includes('(')) ? [{ kind: 'index' as const, text: index.columns.join(', '), column: index.method }] : [])),
        ];
        const unknown = wanted.filter(each => !KNOWN.has(keyOf(table, each.kind, each.text, keyed(each))));
        if (unknown.length > 0) {
            await database.send(`drop table if exists pg_temp.${SCRATCH}; create temp table ${SCRATCH} (like ${quoted(schema)}.${quoted(table.name)})`);
            try {
                for (const each of unknown) {
                    const forms = [each.text];
                    try {
                        for (let round = 0; round < ROUNDS; round++) {
                            const next = await readBack(database, each.kind, forms.at(-1)!, each.column);
                            if (forms.includes(next)) {
                                break;
                            }
                            forms.push(next);
                        }
                    } catch {
                        // An expression that this database cannot read alone: its text is all that is known, and the scratch table starts anew.
                        await database.send(`drop table if exists pg_temp.${SCRATCH}; create temp table ${SCRATCH} (like ${quoted(schema)}.${quoted(table.name)})`);
                    }
                    KNOWN.set(keyOf(table, each.kind, each.text, keyed(each)), forms);
                }
            } finally {
                await database.send(`drop table if exists pg_temp.${SCRATCH}`);
            }
        }
        const staying = (kind: ExpressionKind, text: string, column = '') => KNOWN.get(keyOf(table, kind, text, column))?.at(-1) ?? text;
        tables.push({
            ...table,
            columns: table.columns.map(column => ({
                ...column,
                ...(column.default === undefined ? {} : { default: staying('default', column.default, column.name) }),
                ...(column.generated === undefined ? {} : { generated: staying('generated', column.generated, column.name) }),
            })),
            checks: table.checks.map(check => ({ ...check, expression: staying('check', check.expression) })),
            indexes: table.indexes.map(index => ({
                ...index,
                // The list of an index is read back as a whole, and cut into its columns as the reader cuts a definition.
                ...(index.columns.some(each => each.includes('(')) ? { columns: indexColumns(` USING x (${staying('index', index.columns.join(', '), index.method)})`) } : {}),
                ...(index.condition === undefined ? {} : { condition: staying('condition', index.condition) }),
            })),
        });
    }
    // The query of a view and of a materialized view has such expressions too. It is sent through a view of the session.
    const columns = JSON.stringify(model.tables.map(table => [table.name, table.columns.map(each => [each.name, each.type, each.typeDetails ?? ''])]));
    const stayingQuery = async (definition: string): Promise<string> => {
        const key = JSON.stringify(['view', columns, definition]);
        if (!KNOWN.has(key)) {
            const forms = [definition];
            try {
                for (let trip = 1; trip <= ROUNDS; trip++) {
                    await database.send(`create or replace temp view ${SCRATCH}_view as ${forms.at(-1)!.replace(/;\s*$/, '')}`);
                    const [row] = await database.query(`select pg_get_viewdef('pg_temp.${SCRATCH}_view'::regclass, true) as text`);
                    // A view cannot be replaced by one with other columns: it goes before the next form is tried.
                    await database.send(`drop view pg_temp.${SCRATCH}_view`);
                    if (forms.includes(String(row.text))) {
                        break;
                    }
                    forms.push(String(row.text));
                }
            } catch {
                // A query that cannot be read alone here, such as one that names a table outside the search path: its text is all that is known.
                await database.send(`drop view if exists pg_temp.${SCRATCH}_view`).catch(() => undefined);
            }
            KNOWN.set(key, forms);
        }
        return KNOWN.get(key)!.at(-1)!;
    };
    const views = [];
    for (const view of model.views) {
        views.push({ ...view, definition: await stayingQuery(view.definition) });
    }
    const materializedViews = [];
    for (const view of model.materializedViews) {
        materializedViews.push({ ...view, definition: await stayingQuery(view.definition) });
    }
    return { ...model, tables, views, materializedViews };
}

/** A column of an index without what says its order, which is no part of its expression. */
const withoutOrder = (column: string) => column.replace(/( DESC| ASC)?( NULLS FIRST| NULLS LAST)?$/, '');

/**
 * Every form of the expressions that were read so far, by the form that stays: what the description of a schema needs,
 * so that a database which has an expression in its first form agrees as one that has it in its last. The list of an
 * index is known as a whole; here each of its columns has its forms. A text that was never read has itself alone.
 */
export function formsOfWhatWasRead(): FormsOf {
    const byTheFormThatStays = new Map<string, string[]>();
    // Two expressions can end in the same form, one read from an install and one from a load: the forms of both count.
    const add = (forms: string[]) => {
        const stays = forms.at(-1)!;
        byTheFormThatStays.set(stays, [...new Set([...(byTheFormThatStays.get(stays) ?? []), ...forms].filter(form => form !== stays)), stays]);
    };
    for (const [key, forms] of KNOWN) {
        const [first, kind] = JSON.parse(key) as [unknown, string];
        if (first === 'view') {
            continue;
        }
        if (kind === 'index') {
            const lists = forms.map(form => indexColumns(` USING x (${form})`).map(withoutOrder));
            lists.at(-1)!.forEach((column, at) => add(lists.map(list => list[at] ?? column)));
        } else {
            add(forms);
        }
    }
    return text => byTheFormThatStays.get(text) ?? [text];
}
