import { arrayCastsAsReloaded } from './array-casts.js';
import type {
    CheckConstraint, IdentityOptions, Column, Domain, EnumType, ForeignKey, Index, MaterializedView, MaterializedViewColumn, Routine, SchemaModel, SchemaReader, Sequence,
    Table, Trigger, View,
} from '@openbrod/migace-core';
import * as catalog from './catalog-queries.js';

type Row = Record<string, unknown>;

/** Runs one query and returns its rows. This is all the reader needs from a connection. */
export type Query = (sql: string, parameters?: unknown[]) => Promise<Row[]>;

/** The objects of one kind that the model does not read, and so no comparison sees. */
export interface NotCompared {
    kind: string;
    names: string[];
}

/** Several lists in one: every kind once, in the order of the kinds, with the names of all lists sorted. */
export function mergeNotCompared(lists: NotCompared[][]): NotCompared[] {
    const kinds: readonly string[] = catalog.NOT_COMPARED_KINDS;
    return kinds.flatMap(kind => {
        const names = [...new Set(lists.flat().filter(each => each.kind === kind).flatMap(each => each.names))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        return names.length > 0 ? [{ kind, names }] : [];
    });
}

export interface ReadOptions {
    /** The schema to read. Nothing outside it becomes part of the model, except the list of extensions. */
    schema: string;
    /** Tables whose name starts with this prefix are the ledger of MIG-Ace and are left out. Default: `mig_`. */
    ledgerPrefix?: string;
}

const ACTIONS: Record<string, string> = { a: 'no action', r: 'restrict', c: 'cascade', n: 'set null', d: 'set default' };
const IDENTITIES: Record<string, Column['identity']> = { a: 'always', d: 'by default' };

/** Reads the catalog of a PostgreSQL database into the schema model. */
export class PostgresqlSchemaReader implements SchemaReader {

    private readonly ledgerPrefix: string;

    constructor(private readonly query: Query, private readonly options: ReadOptions) {
        this.ledgerPrefix = options.ledgerPrefix ?? 'mig_';
    }

    /**
     * PostgreSQL writes a name with its schema when the schema is not in the search path.
     * The schema is therefore put into the search path while the catalog is read. The model
     * of a schema is then the same, whatever the connection was set to.
     */
    async read(): Promise<SchemaModel> {
        const [setting] = await this.query("select current_setting('search_path') as path");
        await this.query("select set_config('search_path', $1, false)", [`"${this.options.schema.replace(/"/g, '""')}"`]);
        try {
            return await this.readCatalog();
        } finally {
            if (setting) {
                await this.query("select set_config('search_path', $1, false)", [text(setting.path)]);
            }
        }
    }

    /** The objects of the schema of a kind that the model does not read, by kind in a fixed order. Objects of an extension are left out. */
    async notCompared(): Promise<NotCompared[]> {
        const groups: NotCompared[] = [];
        for (const row of await this.query(catalog.NOT_COMPARED, [this.options.schema])) {
            const last = groups.at(-1);
            if (last && last.kind === row.kind) {
                last.names.push(text(row.name));
            } else {
                groups.push({ kind: text(row.kind), names: [text(row.name)] });
            }
        }
        return groups;
    }

    private async readCatalog(): Promise<SchemaModel> {
        const inSchema = (sql: string) => this.query(sql, [this.options.schema]);
        const ofApplication = (row: Row) => !text(row.table ?? row.name).startsWith(this.ledgerPrefix);
        const tableRows = (await inSchema(catalog.TABLES)).filter(ofApplication);
        const columns = (await inSchema(catalog.COLUMNS)).filter(ofApplication);
        const constraints = (await inSchema(catalog.CONSTRAINTS)).filter(ofApplication);
        const indexes = (await inSchema(catalog.INDEXES)).filter(ofApplication);
        // A trigger of MIG-Ace keeps the two columns of a rename the same between the phases of a rolling upgrade. It and
        // its function carry the prefix of the ledger and are no part of the schema; the pair of columns is.
        // The trigger has a sign before the prefix, with which its name sorts behind those of the application: it fires last.
        const ofMigAce = (row: Row) => text(row.name).replace(/^~/, '').startsWith(this.ledgerPrefix);
        const allTriggers = (await inSchema(catalog.TRIGGERS)).filter(ofApplication);
        const triggers = allTriggers.filter(row => !ofMigAce(row));
        const synced = allTriggers.filter(ofMigAce).map(row => ({ table: text(row.table), arguments: row.arguments ? list(row.arguments) : [] }))
            .filter(each => each.arguments.length === 2).map(each => ({ table: each.table, from: each.arguments[0], to: each.arguments[1] }));
        const of = (rows: Row[], table: unknown) => rows.filter(row => row.table === table);

        return {
            tables: tableRows.map((row): Table => {
                const own = of(constraints, row.name);
                const keys = (kind: string) => own.filter(each => each.kind === kind)
                    .map(each => ({ name: text(each.name), ...optional('comment', textOrNothing(each.comment)), definition: text(each.definition), columns: list(each.columns), ...(each.nulls_equal === true ? { nullsNotDistinct: true as const } : {}) }));
                return {
                    name: text(row.name),
                    ...optional('comment', textOrNothing(row.comment)),
                    ...(row.partitioned === true ? { partitioned: true as const } : {}),
                    ...(row.partition === true ? { partition: true as const } : {}),
                    columns: of(columns, row.name).map(column),
                    ...(keys('p').length > 0 ? { primaryKey: keys('p')[0] } : {}),
                    uniques: keys('u'),
                    foreignKeys: own.filter(each => each.kind === 'f').map(foreignKey),
                    checks: own.filter(each => each.kind === 'c').map(each => ({ name: text(each.name), definition: besideTheExpression(text(each.definition)), ...optional('comment', textOrNothing(each.comment)), expression: text(each.expression), columns: list(each.columns) })),
                    indexes: of(indexes, row.name).map(index),
                    triggers: of(triggers, row.name).map(trigger),
                };
            }),
            sequences: (await inSchema(catalog.SEQUENCES)).map(sequence),
            views: (await inSchema(catalog.VIEWS)).map((row): View => ({
                name: text(row.name), definition: text(row.definition), ...optional('comment', textOrNothing(row.comment)),
            })),
            materializedViews: (await inSchema(catalog.MATERIALIZED_VIEWS)).map((row): MaterializedView => ({
                name: text(row.name),
                columns: row.columns ? JSON.parse(text(row.columns)) as MaterializedViewColumn[] : [],
                definition: text(row.definition),
                indexes: of(indexes, row.name).map(index),
                ...optional('comment', textOrNothing(row.comment)),
            })),
            routines: (await inSchema(catalog.ROUTINES)).filter(row => !ofMigAce(row)).map(routine),
            enums: (await inSchema(catalog.ENUMS)).map((row): EnumType => ({ name: text(row.name), labels: list(row.labels), ...optional('comment', textOrNothing(row.comment)) })),
            domains: (await inSchema(catalog.DOMAINS)).map(domain),
            extensions: (await this.query(catalog.EXTENSIONS)).map(row => ({ name: text(row.name) })),
            ...(synced.length > 0 ? { synced } : {}),
        };
    }
}

function column(row: Row): Column {
    return {
        name: text(row.name),
        ...typeOf(text(row.type)),
        nullable: row.nullable === true,
        ...optional('default', textOrNothing(row.default)),
        ...optional('identity', IDENTITIES[text(row.identity)]),
        ...(row.identity_options ? { identityOptions: JSON.parse(text(row.identity_options)) as IdentityOptions } : {}),
        ...optional('generated', textOrNothing(row.generated)),
        ...(row.virtual === true ? { virtual: true as const } : {}),
        ...optional('comment', textOrNothing(row.comment)),
    };
}

/** `character varying(100)` is the type `character varying` with the details `100`. */
function typeOf(formatted: string): { type: string, typeDetails?: string } {
    const withDetails = /^([^(]*)\(([^)]*)\)(.*)$/.exec(formatted);
    return withDetails ? { type: withDetails[1] + withDetails[3], typeDetails: withDetails[2] } : { type: formatted };
}

function foreignKey(row: Row): ForeignKey {
    return {
        name: text(row.name),
        columns: list(row.columns),
        target: text(row.target),
        targetColumns: list(row.target_columns),
        onUpdate: ACTIONS[text(row.on_update)],
        onDelete: ACTIONS[text(row.on_delete)],
        ...(row.deferrable === true ? { deferrable: row.deferred === true ? 'initially deferred' as const : 'initially immediate' as const } : {}),
        ...optional('comment', textOrNothing(row.comment)),
        definition: text(row.definition),
    };
}

function index(row: Row): Index {
    return {
        name: text(row.name),
        unique: row.unique === true,
        method: text(row.method),
        columns: indexColumns(text(row.definition)),
        ...optional('condition', textOrNothing(row.condition)),
        ...(row.nulls_equal === true ? { nullsNotDistinct: true as const } : {}),
        definition: aroundTheColumns(text(row.definition), textOrNothing(row.condition)),
        ...optional('comment', textOrNothing(row.comment)),
    };
}

/** Where the parenthesis that opens at `start` closes. */
function closingOf(text: string, start: number): number {
    let depth = 0;
    for (let at = start; at < text.length; at++) {
        depth += text[at] === '(' ? 1 : text[at] === ')' ? -1 : 0;
        if (depth === 0) {
            return at;
        }
    }
    return text.length - 1;
}

/** The definition of a check with `…` in place of its expression: what stands beside it, such as NOT VALID and NO INHERIT. */
function besideTheExpression(definition: string): string {
    const start = definition.indexOf('(');
    return `${definition.substring(0, start)}(…)${definition.substring(closingOf(definition, start) + 1)}`;
}

/**
 * The definition of an index from its method on, with `…` in place of its columns and without its condition: INCLUDE,
 * NULLS NOT DISTINCT, the options of WITH, and what a later version of PostgreSQL prints there.
 */
function aroundTheColumns(definition: string, condition: string | undefined): string {
    const from = definition.indexOf(' USING ') + 1;
    const start = definition.indexOf('(', from);
    const behind = definition.substring(closingOf(definition, start) + 1);
    const where = condition === undefined ? -1 : behind.lastIndexOf(' WHERE ');
    return `${definition.substring(from, start)}(…)${where < 0 ? behind : behind.substring(0, where)}`;
}

/**
 * The columns or expressions of an index, as PostgreSQL writes them in the definition of the index:
 * `CREATE INDEX … USING btree (customer_id, created_at DESC)`. This form keeps the order and the operator class.
 */
export function indexColumns(definition: string): string[] {
    const start = definition.indexOf('(', definition.indexOf(' USING '));
    const parts: string[] = [];
    let depth = 0;
    let current = '';
    for (const character of definition.substring(start)) {
        depth += character === '(' ? 1 : character === ')' ? -1 : 0;
        if (depth === 0) {
            break;
        }
        if (character === ',' && depth === 1) {
            parts.push(current.trim());
            current = '';
        } else if (!(character === '(' && depth === 1 && current === '')) {
            current += character;
        }
    }
    return [...parts, current.trim()];
}

/** The bits of `pg_trigger.tgtype`. */
const ROW = 1, BEFORE = 2, INSERT = 4, DELETE = 8, UPDATE = 16, TRUNCATE = 32, INSTEAD = 64;

function trigger(row: Row): Trigger {
    const type = Number(row.type);
    const events = [[INSERT, 'insert'], [DELETE, 'delete'], [UPDATE, 'update'], [TRUNCATE, 'truncate']] as const;
    const condition = /\bWHEN \((.*)\) EXECUTE\b/s.exec(text(row.definition));
    return {
        name: text(row.name),
        timing: type & INSTEAD ? 'instead of' : type & BEFORE ? 'before' : 'after',
        events: events.filter(([bit]) => type & bit).map(([, name]) => name),
        level: type & ROW ? 'row' : 'statement',
        function: text(row.function),
        ...optional('condition', condition ? `(${condition[1]})` : undefined),
        ...optional('comment', textOrNothing(row.comment)),
    };
}

function sequence(row: Row): Sequence {
    return {
        name: text(row.name), type: text(row.type), start: text(row.start), increment: text(row.increment),
        min: text(row.min), max: text(row.max), cache: text(row.cache), cycle: row.cycle === true,
        ...optional('comment', textOrNothing(row.comment)),
        ...optional('ownedBy', textOrNothing(row.owned_by)),
    };
}

function routine(row: Row): Routine {
    const kind = row.kind === 'p' ? 'procedure' : 'function';
    return {
        kind,
        name: text(row.name),
        arguments: text(row.arguments),
        ...(kind === 'function' ? optional('returns', textOrNothing(row.returns)) : {}),
        language: text(row.language),
        body: text(row.body),
        ...optional('comment', textOrNothing(row.comment)),
    };
}

function domain(row: Row): Domain {
    const checks = row.checks ? JSON.parse(text(row.checks)) as Array<{ name: string, definition: string }> : [];
    return {
        name: text(row.name),
        type: text(row.type),
        nullable: row.nullable === true,
        ...optional('default', textOrNothing(row.default)),
        ...optional('comment', textOrNothing(row.comment)),
        checks: checks.map((check): CheckConstraint => ({ name: check.name, expression: arrayCastsAsReloaded(check.definition.replace(/^CHECK \((.*)\)$/s, '$1')) })),
    };
}

function text(value: unknown): string {
    return value === null || value === undefined ? '' : String(value);
}

function textOrNothing(value: unknown): string | undefined {
    return value === null || value === undefined ? undefined : String(value);
}

/** A list that the query returned as JSON text. */
function list(value: unknown): string[] {
    return value ? JSON.parse(text(value)) as string[] : [];
}

/** A property that is left out of the model when the database has no value for it. */
function optional<K extends string, V>(name: K, value: V | null | undefined): { [key in K]?: V } {
    return (value === null || value === undefined ? {} : { [name]: value }) as { [key in K]?: V };
}
