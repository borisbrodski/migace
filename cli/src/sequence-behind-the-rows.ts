import type { Database, SchemaModel } from '@openbrod/migace-core';
import { keyFedBy } from './make/fed-key.js';

/**
 * M7.40-AC-15: a new sequence that is to feed the key of a table with rows has to start behind them. The rows of a
 * proof bring their own keys, so no step of an upgrade ever asks the sequence, and a sequence that starts at 1 was
 * proven. The proof compares instead: the number that the sequence would give next, read from its state without
 * asking for it, with the keys that the table had before the upgrade.
 */

export interface FedKey { sequence: string, table: string, column: string }

/**
 * What was there before an upgrade: the highest key of each table that a sequence of `schema/` feeds which the database
 * did not have yet, and the sequences that it had, by what they are and not by their names: a sequence that the upgrade
 * renames is no new one, and keeps the number that it has reached.
 */
export interface BeforeTheUpgrade { highest: Map<string, bigint>, sequences: Set<string> }

const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;
const place = (key: FedKey) => `${key.table}.${key.column}`;

/** The keys that the sequences of a schema feed. */
export function fedKeys(model: SchemaModel): FedKey[] {
    return model.sequences.flatMap(sequence => {
        const key = keyFedBy(sequence.name, model);
        return key ? [{ sequence: sequence.name, ...key }] : [];
    });
}

/**
 * Asked before the upgrade runs. A sequence that is there already has fed its table all along, and is left alone: the
 * generated rows of a baseline have keys of their own far above it. A table or a column that is not there yet has no key from before.
 */
export async function beforeTheUpgrade(database: Database, schema: string, keys: FedKey[]): Promise<BeforeTheUpgrade> {
    const sequences = new Set((await database.query('select sequencename as name from pg_sequences where schemaname = $1', [schema])).map(row => String(row.name)));
    const highest = new Map<string, bigint>();
    for (const key of keys.filter(each => !sequences.has(each.sequence))) {
        const [{ there }] = await database.query('select exists (select 1 from pg_attribute where attrelid = to_regclass($1) and attname = $2 and not attisdropped) as there',
            [`${quoted(schema)}.${quoted(key.table)}`, key.column]);
        const [found] = there ? await database.query(`select max(${quoted(key.column)})::text as highest from ${quoted(schema)}.${quoted(key.table)}`) : [];
        if (typeof found?.highest === 'string' && /^-?\d+$/.test(found.highest)) {
            highest.set(place(key), BigInt(found.highest));
        }
    }
    const ids = await database.query("select c.oid::text as id from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = $1 and c.relkind = 'S'", [schema]);
    return { highest, sequences: new Set(ids.map(row => String(row.id))) };
}

/**
 * Asked after the upgrade: every new sequence that would give a number at or below a key from before, each as the
 * lines of a failure. A sequence that counts down is left alone.
 */
export async function belowTheRows(database: Database, schema: string, keys: FedKey[], before: BeforeTheUpgrade): Promise<string[][]> {
    const failures: string[][] = [];
    for (const key of keys.filter(each => before.highest.has(place(each)))) {
        const [state] = await database.query(`select to_regclass($1)::oid::text as id, s.last_value::text as last, s.is_called as called, (select seqincrement::text from pg_sequence where seqrelid = to_regclass($1)) as step, `
            + `(select seqstart::text from pg_sequence where seqrelid = to_regclass($1)) as start from ${quoted(schema)}.${quoted(key.sequence)} s`, [`${quoted(schema)}.${quoted(key.sequence)}`]);
        const [last, step] = [BigInt(String(state.last)), BigInt(String(state.step))];
        const next = state.called ? last + step : last;
        const highest = before.highest.get(place(key))!;
        if (step > 0n && highest >= next && !before.sequences.has(String(state.id))) {
            failures.push([
                `✗ the sequence ${key.sequence} would give ${next} next, and ${place(key)} has the key ${highest} from before the upgrade`,
                '  A row that takes its number from the sequence meets a key that exists, at once or when the sequence gets there.',
                `  Set the sequence behind the rows in a part behind the one that creates it, such as "select setval('${key.sequence}', max(${key.column})::bigint) from ${key.table} having max(${key.column}) >= ${state.start}".`,
            ]);
        }
    }
    return failures;
}
