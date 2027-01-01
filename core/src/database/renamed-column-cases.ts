/**
 * The cases of a renamed column, for every database that MIG-Ace supports.
 *
 * In a rolling upgrade a column is renamed by way of a second column: between the two phases the table has the old
 * and the new name side by side, the older version of the application writes the one, the new version the other,
 * and something in the database, a trigger where the database has one, gives both the same value. How that is done
 * differs from database to database. What must hold does not: after every case both columns hold the same value in
 * every row, and it is the value that the case says.
 *
 * A case names no database. A database package plays the list on a real server, with the statements that its
 * generator writes for the rename, and a test of the tools fails when a package has no such run.
 */

/** What one version of the application writes: a row with its column, or another value for its column in a row. */
export type RenamedColumnWrite =
    | { by: 'older' | 'newer', insert: { id: number, value: string | null } }
    | { by: 'older' | 'newer', update: { id: number, value: string | null } };

/** A write, or two writes of two sessions to the same row: the first holds its transaction open while the second arrives. */
export type RenamedColumnStep = RenamedColumnWrite | { together: [RenamedColumnWrite, RenamedColumnWrite] };

/**
 * What can hang on a column besides its values, its indexes and its constraints, and what the description of the new
 * column does not say. The database's own rename keeps all of it, so the rename by way of a second column must too.
 * A database that does not have one of them leaves it out.
 */
export type RenamedColumnHanging = 'the rights of a role on the column' | 'a comment' | 'a statistics target' | 'an option of the column' | 'a way to store its values'
    | 'a way to compress its values';

export const RENAMED_COLUMN_HANGINGS: RenamedColumnHanging[] = ['the rights of a role on the column', 'a comment', 'a statistics target', 'an option of the column',
    'a way to store its values', 'a way to compress its values'];

/**
 * A kind of column whose values can be equal and not the same: the database calls two values equal that were written
 * differently, or has no equality for the type at all. A rename must carry a value that was written again in another
 * form, as the database's own rename keeps every value as it was written. Each database has its types for these.
 */
export type RenamedColumnKind = 'a decimal number without a fixed scale' | 'a document that is kept as it was written' | 'a document in the form of the database'
    | 'a text under a collation that ignores case' | 'a text of a type that ignores case';

export const RENAMED_COLUMN_KINDS: RenamedColumnKind[] = ['a decimal number without a fixed scale', 'a document that is kept as it was written', 'a document in the form of the database',
    'a text under a collation that ignores case', 'a text of a type that ignores case'];

export interface RenamedColumnCase {
    name: string;
    /** The kind of the column, where it is no plain text. The values of the case are written as texts and read as texts. */
    kind?: RenamedColumnKind;
    /** A kind that a server may lack, such as a type of an extension: a package plays the case where its server has it. */
    whereTheDatabaseHasIt?: boolean;
    /** What the old column has before the rename besides its values. The new column has the same from the phase `start` on. */
    hangs?: RenamedColumnHanging[];
    /** Whether the old column is mandatory. Then the new one is too, and each version still inserts with its own column only. */
    mandatory: boolean;
    /** The rows that the table has before the rename starts, each with the value of the old column. */
    rows: Array<{ id: number, value: string | null }>;
    /** What the two versions do between the phases, in this order. */
    steps: RenamedColumnStep[];
    /** When the values are copied into the new column: before the versions write, or while they do. */
    copy: 'before' | 'during';
    /** Every row afterwards, with the one value that both of its columns hold. */
    expected: Array<{ id: number, value: string | null }>;
    /**
     * The indexes of the old column, each with the name that it has before the rename and the name that the part
     * wants for the index of the new column. The first is an index of the column alone, a second one of the column
     * and the key. Between the phases both columns have their index, so one of the two has a name of MIG-Ace; after
     * the phase finish the indexes of the new column have the wanted names.
     */
    indexes?: Array<{ before: string, wanted: string }>;
}

/** A session of one version of the application. */
export interface RenamedColumnSession {
    begin(): Promise<void>;
    write(write: RenamedColumnWrite): Promise<void>;
    commit(): Promise<void>;
    close(): Promise<void>;
}

/** What a database package gives to play a case on its server. */
export interface RenamedColumnStage {
    /**
     * A table with a key and the old column, mandatory or not, with these rows and these indexes; then the rename,
     * whose part wants the indexes under their wanted names, up to the point where both columns are kept the same.
     */
    prepare(mandatory: boolean, rows: RenamedColumnCase['rows'], indexes?: RenamedColumnCase['indexes'], hangs?: RenamedColumnHanging[], kind?: RenamedColumnKind): Promise<void>;
    /**
     * What hangs on each of the two columns, as the database says it, for each of these: a text for the old column and
     * one for the new one, which are the same where the new column got what the old one has. Nothing for a column that is gone.
     */
    hanging(what: RenamedColumnHanging[]): Promise<Array<{ what: RenamedColumnHanging, older: string | null, newer: string | null }>>;
    /** The phase `finish` of the rename. */
    finish(): Promise<void>;
    /** The names of the indexes of the table, without the one of its key, sorted. */
    indexNames(): Promise<string[]>;
    /** The copy of the values, and what the phase `start` of the rename does after it. */
    copy(): Promise<void>;
    session(): Promise<RenamedColumnSession>;
    /** Every row with the values of its two columns, in the order of the keys. */
    rows(): Promise<Array<{ id: number, older: string | null, newer: string | null }>>;
}

/** A name of 63 bytes, the longest that PostgreSQL takes; other databases take as much or more. */
const LONG_NAME = `ix_renamed_case_${'value_of_the_row_'.repeat(3)}`.slice(0, 63);

/** The rows of a table with many rows: enough for a copy to take several portions on a small server. */
const many = (count: number) => Array.from({ length: count }, (_, index) => ({ id: index + 1, value: `value ${index + 1}` }));

export const RENAMED_COLUMN_CASES: RenamedColumnCase[] = [
    {
        name: 'the older version inserts with the old column only', mandatory: false, copy: 'before',
        rows: [{ id: 1, value: 'a' }],
        steps: [{ by: 'older', insert: { id: 2, value: 'b' } }],
        expected: [{ id: 1, value: 'a' }, { id: 2, value: 'b' }],
    },
    {
        name: 'the new version inserts with the new column only', mandatory: false, copy: 'before',
        rows: [{ id: 1, value: 'a' }],
        steps: [{ by: 'newer', insert: { id: 2, value: 'b' } }],
        expected: [{ id: 1, value: 'a' }, { id: 2, value: 'b' }],
    },
    {
        name: 'each version updates its own column', mandatory: false, copy: 'before',
        rows: [{ id: 1, value: 'a' }, { id: 2, value: 'b' }],
        steps: [
            { by: 'older', update: { id: 1, value: 'c' } }, { by: 'newer', update: { id: 2, value: 'd' } },
            { by: 'newer', update: { id: 1, value: 'e' } }, { by: 'older', update: { id: 2, value: 'f' } },
        ],
        expected: [{ id: 1, value: 'e' }, { id: 2, value: 'f' }],
    },
    {
        name: 'both columns are mandatory', mandatory: true, copy: 'before',
        rows: [{ id: 1, value: 'a' }],
        steps: [{ by: 'older', insert: { id: 2, value: 'b' } }, { by: 'newer', insert: { id: 3, value: 'c' } }, { by: 'newer', update: { id: 1, value: 'd' } }],
        expected: [{ id: 1, value: 'd' }, { id: 2, value: 'b' }, { id: 3, value: 'c' }],
    },
    {
        name: 'a value is set to empty where the column accepts it', mandatory: false, copy: 'before',
        rows: [{ id: 1, value: 'a' }, { id: 2, value: 'b' }],
        steps: [
            { by: 'older', update: { id: 1, value: null } }, { by: 'newer', update: { id: 2, value: null } },
            { by: 'older', insert: { id: 3, value: null } }, { by: 'newer', insert: { id: 4, value: null } },
        ],
        expected: [{ id: 1, value: null }, { id: 2, value: null }, { id: 3, value: null }, { id: 4, value: null }],
    },
    {
        name: 'two sessions write the same row', mandatory: false, copy: 'before',
        rows: [{ id: 1, value: 'a' }],
        steps: [{ together: [{ by: 'older', update: { id: 1, value: 'b' } }, { by: 'newer', update: { id: 1, value: 'c' } }] }],
        expected: [{ id: 1, value: 'c' }],
    },
    {
        name: 'the copy runs while both versions write', mandatory: true, copy: 'during',
        rows: many(3000),
        steps: [
            { by: 'older', update: { id: 5, value: 'older 5' } }, { by: 'newer', update: { id: 2995, value: 'newer 2995' } },
            { by: 'older', insert: { id: 3001, value: 'older 3001' } }, { by: 'newer', insert: { id: 3002, value: 'newer 3002' } },
            { by: 'newer', update: { id: 5, value: 'newer 5' } }, { by: 'older', update: { id: 1500, value: 'older 1500' } },
        ],
        expected: [
            ...many(3000).map(row => (row.id === 5 ? { id: 5, value: 'newer 5' } : row.id === 1500 ? { id: 1500, value: 'older 1500' } : row.id === 2995 ? { id: 2995, value: 'newer 2995' } : row)),
            { id: 3001, value: 'older 3001' }, { id: 3002, value: 'newer 3002' },
        ],
    },
    // A value that is equal and not the same: each version writes one again in another form, and the copy has run before.
    ...([
        ['a decimal number without a fixed scale', ['1.0', '1.00'], ['2.5', '2.50']],
        ['a document that is kept as it was written', ['{"a": 1}', '{"a":1}'], ['[1, 2]', '[1,2]']],
        // The database keeps such a document in one form: a change of its content is what can be written.
        ['a document in the form of the database', ['{"a": 1}', '{"a": 2}'], ['[1, 2]', '[1, 3]']],
        ['a text under a collation that ignores case', ['anna', 'Anna'], ['BOB', 'Bob']],
        ['a text of a type that ignores case', ['anna', 'Anna'], ['BOB', 'Bob']],
    ] as Array<[RenamedColumnKind, [string, string], [string, string]]>).map(([kind, [first, firstAgain], [second, secondAgain]]): RenamedColumnCase => ({
        name: `the column is ${kind}: a value that is written again in another form arrives`, kind, mandatory: false, copy: 'before',
        ...(kind === 'a text of a type that ignores case' ? { whereTheDatabaseHasIt: true } : {}),
        rows: [{ id: 1, value: first }, { id: 2, value: second }],
        steps: [{ by: 'older', update: { id: 1, value: firstAgain } }, { by: 'newer', update: { id: 2, value: secondAgain } }, { by: 'older', insert: { id: 3, value: first } }],
        expected: [{ id: 1, value: firstAgain }, { id: 2, value: secondAgain }, { id: 3, value: first }],
    })),
    // What hangs on the column besides its values: one case for each, so that a failure names what was lost.
    ...RENAMED_COLUMN_HANGINGS.map((hanging): RenamedColumnCase => ({
        name: `the new column gets ${hanging} that the old one has`, hangs: [hanging], mandatory: false, copy: 'before',
        rows: [{ id: 1, value: 'a' }],
        steps: [{ by: 'older', insert: { id: 2, value: 'b' } }, { by: 'newer', insert: { id: 3, value: 'c' } }],
        expected: [{ id: 1, value: 'a' }, { id: 2, value: 'b' }, { id: 3, value: 'c' }],
    })),
    // The names of what a renamed column has. Most often an index keeps its name when the column gets another one.
    ...[
        { name: 'an index of the column keeps its name', indexes: [{ before: 'ix_renamed_case_value', wanted: 'ix_renamed_case_value' }] },
        { name: 'an index of the column gets another name', indexes: [{ before: 'ix_renamed_case_old', wanted: 'ix_renamed_case_new' }] },
        { name: 'an index whose name is as long as a database takes one, 63 bytes, keeps it', indexes: [{ before: LONG_NAME, wanted: LONG_NAME }] },
        {
            name: 'two indexes whose long names differ in their last letter keep them: between the phases a digest tells them apart',
            indexes: [{ before: `${LONG_NAME.slice(0, 62)}a`, wanted: `${LONG_NAME.slice(0, 62)}a` }, { before: `${LONG_NAME.slice(0, 62)}b`, wanted: `${LONG_NAME.slice(0, 62)}b` }],
        },
    ].map((each): RenamedColumnCase => ({
        ...each, mandatory: false, copy: 'before',
        rows: [{ id: 1, value: 'a' }],
        steps: [{ by: 'older', insert: { id: 2, value: 'b' } }, { by: 'newer', insert: { id: 3, value: 'c' } }],
        expected: [{ id: 1, value: 'a' }, { id: 2, value: 'b' }, { id: 3, value: 'c' }],
    })),
];

/** The time that the second of two sessions gets to arrive at the row that the first one holds. */
const ARRIVAL = 150;

/**
 * Plays a case on a stage and returns the rows afterwards. Each version of the application has a session of its own.
 * The caller compares: both columns of every row must hold the expected value.
 */
export async function playRenamedColumnCase(given: RenamedColumnCase, stage: RenamedColumnStage): Promise<Awaited<ReturnType<RenamedColumnStage['rows']>>> {
    await stage.prepare(given.mandatory, given.rows, given.indexes, given.hangs, given.kind);
    if (given.copy === 'before') {
        await stage.copy();
    }
    const sessions = { older: await stage.session(), newer: await stage.session() };
    try {
        const copying = given.copy === 'during' ? stage.copy() : undefined;
        for (const step of given.steps) {
            if ('together' in step) {
                const [first, second] = step.together;
                await sessions[first.by].begin();
                await sessions[first.by].write(first);
                const waiting = sessions[second.by].write(second);
                await new Promise(resolve => setTimeout(resolve, ARRIVAL));
                await sessions[first.by].commit();
                await waiting;
            } else {
                await sessions[step.by].write(step);
            }
        }
        await copying;
    } finally {
        await sessions.older.close();
        await sessions.newer.close();
    }
    return stage.rows();
}
