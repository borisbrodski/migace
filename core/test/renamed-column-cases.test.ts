import { describe, expect, test } from 'vitest';
import { playRenamedColumnCase, RENAMED_COLUMN_CASES, RENAMED_COLUMN_HANGINGS, RENAMED_COLUMN_KINDS, type RenamedColumnHanging, type RenamedColumnStage, type RenamedColumnWrite } from '../src/index.js';

/**
 * A table with the two columns of a rename, as a model in memory: a write of one version sets its column, and the
 * rule of the trigger sets the other. A session that has begun holds its rows until it commits, and a write of
 * another session to such a row waits.
 */
function modelStage(): RenamedColumnStage & { log: string[] } {
    const rows = new Map<number, { older: string | null, newer: string | null }>();
    const log: string[] = [];
    const held = new Map<number, Promise<void>>();
    let mandatory = false;
    let hangs: RenamedColumnHanging[] = [];
    let names: string[] = [];
    let wanted: string[] = [];
    const apply = (write: RenamedColumnWrite) => {
        const mine = write.by;
        const other = mine === 'older' ? 'newer' : 'older';
        if ('insert' in write) {
            const { id, value } = write.insert;
            const row = { older: null as string | null, newer: null as string | null };
            row[mine] = value;
            // On insert the trigger takes the new column when it has a value, and the old one otherwise.
            if (row.newer !== null) {
                row.older = row.newer;
            } else {
                row.newer = row.older;
            }
            if (mandatory && (row.older === null || row.newer === null)) {
                throw new Error(`null value in the row ${id}`);
            }
            rows.set(id, row);
        } else {
            const row = rows.get(write.update.id)!;
            if (row[mine] !== write.update.value) {
                row[mine] = write.update.value;
                row[other] = write.update.value;
            }
        }
    };
    return {
        log,
        async prepare(isMandatory, given, indexes = [], hanging = []) {
            mandatory = isMandatory;
            hangs = hanging;
            given.forEach(row => rows.set(row.id, { older: row.value, newer: null }));
            // Between the phases the old column has its indexes under their names, and the new one under names of the model.
            names = [...indexes.map(index => index.before), ...indexes.map((_, at) => `model_n_${at}`)].sort();
            wanted = indexes.map(index => index.wanted).sort();
            log.push(`prepare ${given.length}`);
        },
        async finish() {
            names = wanted;
            log.push('finish');
        },
        indexNames: async () => names,
        // The model has what hangs on a column as a word: the new column has it when the old one was given it.
        hanging: async what => what.map(hanging => ({ what: hanging, older: hangs.includes(hanging) ? hanging : null, newer: hangs.includes(hanging) ? hanging : null })),
        async copy() {
            log.push('copy starts');
            for (const row of rows.values()) {
                await Promise.resolve();
                if (row.newer !== row.older) {
                    row.newer = row.older;
                }
            }
            log.push('copy ends');
        },
        async session() {
            let release: (() => void) | undefined;
            let inTransaction = false;
            const mine = new Set<number>();
            return {
                async begin() {
                    inTransaction = true;
                    log.push('begin');
                },
                async write(write) {
                    const id = 'insert' in write ? write.insert.id : write.update.id;
                    if (!mine.has(id) && held.has(id)) {
                        log.push(`${write.by} waits for row ${id}`);
                        await held.get(id);
                    }
                    apply(write);
                    log.push(`${write.by} wrote row ${id}`);
                    if (inTransaction) {
                        mine.add(id);
                        held.set(id, new Promise(resolve => { release = resolve; }));
                    }
                },
                async commit() {
                    log.push('commit');
                    inTransaction = false;
                    [...mine].forEach(id => held.delete(id));
                    mine.clear();
                    release?.();
                },
                async close() { /* nothing to close */ },
            };
        },
        async rows() {
            return [...rows].map(([id, row]) => ({ id, ...row })).sort((a, b) => a.id - b.id);
        },
    };
}

// M7.12-AC-09
describe('The cases of a renamed column, which every database must pass', () => {
    test('are the seven of the specification about the values, five about a value that is equal and not the same, six about what hangs on the column, and four about the names of an index, each with a name of its own', () => {
        expect(new Set(RENAMED_COLUMN_CASES.map(each => each.name)).size).toBe(22);
        // M7.32-AC-17: one case for each thing that hangs on a column, so that a failure names what was lost.
        expect(RENAMED_COLUMN_CASES.filter(each => each.hangs !== undefined).map(each => each.hangs)).toEqual(RENAMED_COLUMN_HANGINGS.map(hanging => [hanging]));
        expect(RENAMED_COLUMN_CASES.filter(each => each.indexes === undefined && each.hangs === undefined && each.kind === undefined).map(each => each.name)).toEqual([
            'the older version inserts with the old column only',
            'the new version inserts with the new column only',
            'each version updates its own column',
            'both columns are mandatory',
            'a value is set to empty where the column accepts it',
            'two sessions write the same row',
            'the copy runs while both versions write',
        ]);
    });

    // M7.39-AC-03: the trigger and the copy ask whether a value was written again, not whether it means something else.
    test('have a column of each kind whose values can be equal and not the same, and in each the older version writes such a value', () => {
        const ofAKind = RENAMED_COLUMN_CASES.filter(each => each.kind !== undefined);

        expect(ofAKind.map(each => each.kind)).toEqual(RENAMED_COLUMN_KINDS);
        expect(RENAMED_COLUMN_KINDS).toEqual(['a decimal number without a fixed scale', 'a document that is kept as it was written', 'a document in the form of the database',
            'a text under a collation that ignores case', 'a text of a type that ignores case']);
        expect(ofAKind.map(each => each.name)).toEqual(RENAMED_COLUMN_KINDS.map(kind => `the column is ${kind}: a value that is written again in another form arrives`));
        for (const given of ofAKind) {
            const before = new Map(given.rows.map(row => [row.id, row.value]));
            const again = given.steps.flatMap(step => ('update' in step ? [step] : [])).filter(step => before.get(step.update.id) !== step.update.value);
            expect(again.map(step => step.by).sort(), given.name).toEqual(['newer', 'older']);
        }
        // What a database may lack is said by the case, so that a package leaves out that case and no other.
        expect(ofAKind.filter(each => each.whereTheDatabaseHasIt).map(each => each.kind)).toEqual(['a text of a type that ignores case']);
    });

    test('name no database: a case is rows, writes of the two versions, and the values that both columns hold afterwards', () => {
        const text = JSON.stringify(RENAMED_COLUMN_CASES);

        expect(text).not.toMatch(/select|insert into|update \w+ set|postgres|trigger/i);
        expect(RENAMED_COLUMN_CASES.every(each => each.expected.length > 0 && each.steps.length > 0)).toBe(true);
        expect(RENAMED_COLUMN_CASES.filter(each => each.mandatory).map(each => each.name)).toContain('both columns are mandatory');
        expect(RENAMED_COLUMN_CASES.filter(each => each.copy === 'during').map(each => each.name)).toEqual(['the copy runs while both versions write']);
    });

    test.each(RENAMED_COLUMN_CASES.map(each => [each.name, each] as const))('hold for the rule of the trigger: %s', async (_, given) => {
        const rows = await playRenamedColumnCase(given, modelStage());

        expect(rows).toEqual(given.expected.map(row => ({ id: row.id, older: row.value, newer: row.value })));
    });
});

describe('Playing a case of a renamed column', () => {
    test('prepares the table, copies before the writes unless the case says otherwise, and gives every version a session of its own', async () => {
        const stage = modelStage();

        await playRenamedColumnCase(RENAMED_COLUMN_CASES[2], stage);

        expect(stage.log.slice(0, 3)).toEqual(['prepare 2', 'copy starts', 'copy ends']);
        expect(stage.log.slice(3).every(line => / wrote row \d$/.test(line))).toBe(true);
    });

    test('starts the copy and lets the versions write while it runs', async () => {
        const stage = modelStage();
        const during = RENAMED_COLUMN_CASES.find(each => each.copy === 'during')!;

        await playRenamedColumnCase(during, stage);

        const [start, end] = [stage.log.indexOf('copy starts'), stage.log.indexOf('copy ends')];
        expect(stage.log.slice(start + 1, end).filter(line => / wrote row /.test(line)).length).toBeGreaterThan(0);
    });

    test('lets the second of two sessions wait for the first: the first begins, writes and commits only after the second has started its write', async () => {
        const stage = modelStage();
        const together = RENAMED_COLUMN_CASES.find(each => each.name === 'two sessions write the same row')!;

        await playRenamedColumnCase(together, stage);

        expect(stage.log.slice(3)).toEqual(['begin', 'older wrote row 1', 'newer waits for row 1', 'commit', 'newer wrote row 1']);
    });

    // M7.24-AC-05
    test('the list has the cases of the names of an index: one that stays, one that changes, one of 63 bytes, and two that differ in their last letter alone', async () => {
        const named = RENAMED_COLUMN_CASES.filter(each => each.indexes !== undefined);

        expect(named.map(each => each.indexes!.map(index => (index.before === index.wanted ? 'stays' : 'changes')).join(', '))).toEqual(['stays', 'changes', 'stays', 'stays, stays']);
        expect(Buffer.byteLength(named[2].indexes![0].wanted, 'utf8')).toBe(63);
        const [one, other] = named[3].indexes!.map(index => index.wanted);
        expect([Buffer.byteLength(one, 'utf8'), one.slice(0, 62), one === other]).toEqual([63, other.slice(0, 62), false]);
        for (const given of named) {
            const stage = modelStage();
            await playRenamedColumnCase(given, stage);
            expect(await stage.indexNames()).toHaveLength(2 * given.indexes!.length);
            await stage.finish();
            expect(await stage.indexNames()).toEqual(given.indexes!.map(index => index.wanted).sort());
        }
    });
});
