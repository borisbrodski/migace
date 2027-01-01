import { beforeTheUpgrade, belowTheRows, fedKeys } from './sequence-behind-the-rows.js';
import { cannotMakeText, laterChecks, refusedRowsText, writeAsTheOlderVersion } from './checks-of-the-phase-finish.js';
import { descriptionFor, type MissingDescription } from './rename-description.js';
import { checksToAsk, compare, type Database, type DatabaseProvider, type DeleteStopped, deletesStopped, differencesText, type Incompatibility, type Plan, type PlanPart, type PlanSnippet, type SchemaModel, stillWorks } from '@openbrod/migace-core';
import { definitionsOf, type ReleaseFile, type ReleaseSet, shortChecksum, snippetsUpTo } from '@openbrod/migace-migql';
import { applied, checksThatHoldWhenEmpty, insertTestRows, probeValues, readModel, runPhase, runWithTestData, takenAway, type WrittenRow, writeScript } from '@openbrod/migace-postgresql';
import { count } from './compile-command.js';
import type { Ha } from './ha.js';
import type { Project } from './project.js';
import { repairedParts } from './release-proof.js';
import { releasedState, releasesOf } from './released.js';
import { type Baseline, ledgerSnippets, type Proof } from './test-command.js';
import { droppedColumns, lostValuesText, probeRowsBehind } from './values-between-the-phases.js';

/** What the proof of the rolling upgrades of a project works on. */
export interface RollingUpgrades {
    proof: Proof;
    project: Project;
    databases: DatabaseProvider;
    ha: Ha;
    baselines: Baseline[];
    /** The plan of the working tree and its script, with phases. */
    plan: Plan;
    script: string;
    /** The schema A that `schema/` builds. */
    expected: SchemaModel;
}

/**
 * The proof of the rolling upgrades: one walk for every release of the range, from every baseline of the dumps.
 * An instance of such a release can be running when the upgrade starts, so a database can be finished at it.
 *
 * A walk brings a baseline to the release, with the snippets as the release files have them and with the views,
 * functions, procedures and triggers of the release, and keeps the schema of that state. Then the script runs its phase `start`, and after every part the kept schema is compared with the schema
 * of now: an application of the release must still work. Then the script runs its phase `finish`, and the result is
 * compared with `schema/`. A walk is made once: a release with the same state and the same snippets after it as
 * another one has the result of that walk.
 */
export async function proveRollingUpgrades(input: RollingUpgrades): Promise<void> {
    const { proof, ha } = input;
    const releases = releasesOf(input.project);
    const made: Made = new Map();
    for (const baseline of input.baselines) {
        for (const release of ha.range) {
            const passed = await walk(input, baseline, release, releases, made, `ha ${release.release}`);
            if (passed !== undefined) {
                proof.walked(passed);
            }
        }
    }
    const without = ha.range.filter(release => definitionsOf(release) === undefined).map(release => release.release);
    if (without.length > 0) {
        proof.note(`note: the release file${without.length === 1 ? '' : 's'} of ${without.join(', ')} ${without.length === 1 ? 'records' : 'record'} no views and functions. `
            + `Whether those of ${without.length === 1 ? 'this release' : 'these releases'} are still as they were is not checked.`);
    }
}

/** The walks that were made, by what they started from: the baseline of the dumps and the state of the release. */
type Made = Map<string, { release: string, passed: boolean }>;

const nameOf = (object: { kind: string, identity: string }) => `${object.kind} ${object.identity}`;

/** Whether the walk passed; nothing for a release that has the result of a walk that was made already. */
async function walk(input: RollingUpgrades, baseline: Baseline, release: ReleaseFile, releases: ReleaseSet, made: Made, label: string): Promise<boolean | undefined> {
    const { proof, project, ha } = input;
    const schema = project.settings.get<string>('postgresql.schema');
    const prefix = project.settings.get<string>('ledger.prefix');
    const name = release.release;
    const started = Date.now();
    const database = await input.databases.create();
    let dump = false;
    try {
        if (!await proof.load(database, baseline, label)) {
            return false;
        }
        const upTo = snippetsUpTo(ha.files, name);
        const ledger = await ledgerSnippets(database, schema, prefix);
        const beyond = ledger.filter(each => !upTo.has(each.uid)).map(each => each.name);
        if (beyond.length > 0) {
            return proof.step(label, `at ${name}: the baseline ${baseline.name} is newer`, false, [
                `the baseline ${baseline.name} has run ${beyond.join(', ')}, which the release ${name} does not have.`,
                '  Every walk starts at the baseline of the dumps. Move the HA baseline: mig ha-baseline <release>.',
            ]);
        }
        const state = await releasedState(project, releases, name, new Set(ledger.map(each => each.uid)));
        if (state.lacking) {
            return proof.step(label, `at ${name}: the release files lack what it shipped`, false, state.lacking.map(line => `✗ ${line}`));
        }
        const key = JSON.stringify([baseline.name, state.plan.snippets.map(snippet => [snippet.uid, snippet.parts.map(each => each.checksum)]),
            state.plan.objects.map(object => [object.kind, object.identity, object.checksum])]);
        const same = made.get(key);
        if (same) {
            proof.step(label, `the walk from ${same.release}`, same.passed);
            return undefined;
        }
        dump = true;
        const passed = await walked(input, database, baseline, release, state.plan, label, started);
        if (passed !== undefined) {
            made.set(key, { release: name, passed });
        }
        return passed;
    } finally {
        if (dump) {
            await proof.dump(database, `ha-${name}-from-${baseline.name}`);
        }
        await database.close();
    }
}

/**
 * The walk itself, on a database that holds the baseline: to the release, through the phase `start`, through the phase `finish`.
 * Nothing when the state of the release cannot be built and the working tree says why: a note names what stands in.
 */
async function walked(input: RollingUpgrades, database: Database, baseline: Baseline, release: ReleaseFile, state: Plan, label: string, started: number): Promise<boolean | undefined> {
    const { proof, project, script } = input;
    const schema = project.settings.get<string>('postgresql.schema');
    const prefix = project.settings.get<string>('ledger.prefix');
    const name = release.release;
    const where = `in the walk from the release ${name}`;
    // The way to the release is the past: the script of the state runs without a phase, as with the application stopped.
    // Its snippets insert their test rows, as in the proof without phases: these are rows that an older version wrote.
    const reached = await runWithTestData(database, writeScript(state), state, schema, prefix);
    if (reached.failure) {
        // The release shipped a part that fails on these rows. Where the working tree repaired that part, the author knows it:
        // a database with such rows never got to the release, and the upgrade of a broken one is proven on its own.
        if (repairedParts(state, input.plan).some(each => `${each.snippet.name}, part ${each.part.name}` === reached.failure!.label)) {
            proof.note(`note: the walk from the release ${name} is not made: the state of the release cannot be built on the baseline ${baseline.name}, as the release files have it. `
                + `${reached.failure.label} failed: ${reached.failure.message}. The working tree changed or retired this part, so its upgrade failed wherever the rows are like these, `
                + `and no such database is at the release. The upgrade of a database that is broken at this part stands in for the walk: the steps "broken at ${reached.failure.label}" of this report.`);
            return undefined;
        }
        const hint = `The state of the release ${name} cannot be built on the baseline ${baseline.name}: a part that the release shipped fails there, and the working tree has that part as it was shipped. `
            + 'Rows that show a mistake of a release belong to its repair: to the test data of the part that is changed for it, or of a new snippet that repairs the rows. '
            + `They do not belong to the baseline or to an older snippet. If no instance of ${name} runs any more: mig release ${name} --not-ha-relevant`;
        return proof.stopped(label, `at ${name}`, { ...reached.failure, hint }, baseline.name, `on the way from the baseline ${baseline.name} to the release ${name}`);
    }
    const before = await applied(database, schema, prefix);
    await finishedAt(database, schema, prefix, release.fingerprint!);
    proof.step(label, `at ${name}: baseline ${baseline.name}, ${count(before.snippets, 'snippet')}, ${count(before.parts, 'part')}`, true);
    const covered = proof.step(label, `test data up to ${name}: ${reached.tables.length > 0 ? reached.tables.join(', ') : 'no rows'}`, reached.coverage.length === 0,
        reached.coverage.flatMap(problem => problem.split('\n').map((line, index) => (index === 0 ? `✗ ${line}` : line))), reached.notes.map(note => `  note: ${note}`));
    const there = new Set((await ledgerSnippets(database, schema, prefix)).map(each => each.uid));

    const kept = await readModel(database, schema, prefix);
    // The keys that the release has, for the sequences that the upgrade creates: asked now, before the walk writes rows of its own.
    const fed = fedKeys(input.expected);
    const keysOfTheRelease = fed.length > 0 ? await beforeTheUpgrade(database, schema, fed) : undefined;
    // What the release writes into a column that the upgrade drops: a value before the phase start, and two between the phases.
    const columnsOfTheRelease = new Set(kept.tables.flatMap(table => table.columns.map(column => `${table.name}.${column.name}`)));
    const probes = await probeValues(database, schema, prefix, droppedColumns(kept, input.expected), (table, column) => columnsOfTheRelease.has(`${table}.${column}`));
    const stopped = (phase: 'start' | 'finish', failure: Parameters<Proof['stopped']>[2], rows: WrittenRow[]) => {
        const passed = proof.stopped(label, phase, failure, baseline.name, where, rows);
        probeRowsBehind(failure, probes.tables).forEach(line => proof.note(line));
        return passed;
    };
    const broken: Array<{ part: string, findings: Incompatibility[] }> = [];
    const noted = new Set<string>();
    const known = new Set<string>();
    // A rename that says nothing about its new column builds the column alone. What the old column has would be lost.
    const undescribed = new Map<string, NonNullable<PlanPart['renameWithoutDescription']>>(input.plan.snippets.flatMap(snippet => snippet.parts.flatMap(part =>
        (part.renameWithoutDescription ? [[`${snippet.name}, part ${part.name}`, part.renameWithoutDescription] as const] : []))));
    const lost: Array<{ part: string, missing: MissingDescription }> = [];
    const dryStart = await proof.dryRun(database, script, 'start', input.project);
    const start = await runPhase(database, script, schema, prefix, 'start', async part => {
        if (!part.includes(', part ')) {
            return;
        }
        const now = await readModel(database, schema, prefix);
        // The statements of one part can come in more than one group: the table before the first of them counts.
        const rename = lost.some(each => each.part === part) ? undefined : undescribed.get(part);
        // The phase start leaves the old column as it is, with all that it has: the table behind the first statements of the part shows it.
        const table = rename && now.tables.find(each => each.name === rename.table);
        const missing = rename && table && await descriptionFor(table, rename);
        if (missing) {
            lost.push({ part, missing });
        }
        // A new check on columns that the release before does not write: whether it holds for its rows, the database says.
        const holdWhenEmpty = await checksThatHoldWhenEmpty(database, schema, checksToAsk(kept, now));
        const findings = stillWorks(kept, now, 'older', { holdWhenEmpty }).filter(finding => !known.has(JSON.stringify(finding)));
        findings.forEach(finding => known.add(JSON.stringify(finding)));
        if (findings.length > 0) {
            broken.push({ part, findings });
        }
        // A note, and no failure: many applications never delete a row that something refers to.
        for (const stopped of deletesStopped(kept, now).filter(each => !noted.has(`${each.table}.${each.foreignKey}`))) {
            noted.add(`${stopped.table}.${stopped.foreignKey}`);
            proof.note(deleteStoppedText(stopped, part, name));
        }
        await probes.afterPart(part);
    });
    if (start.failure) {
        return stopped('start', start.failure, reached.written);
    }
    if (!await proof.agrees(label, dryStart, false)) {
        return false;
    }
    if (lost.length > 0) {
        return proof.step(label, 'start: a rename does not describe its new column', false, lost.flatMap(({ part, missing }) => [
            `✗ ${part}: ${missing.message}`,
            ...(missing.newColumn ? ['  What the column has before this part, as the list that the part lacks:', '      new-column:', ...missing.newColumn.map(item => `        - ${item}`)] : []),
        ]));
    }
    // Both findings of the phase start are reported: what a part took away for a time, and what an older instance lost for good.
    const nothingMissed = await nothingTakenAway(input, database, 'start', name, label);
    const works = broken.length === 0 || proof.step(label, `start: ${name} no longer works`, false, [
        ...broken.flatMap(({ part, findings }) => [
            `✗ ${part}: an application of the release ${name} no longer works after this part`,
            ...findings.map(finding => `    ${finding.rule}: ${finding.message}`),
        ]),
        `  Instances of the release ${name} run during the phase start. A part that takes from them what they use belongs in the phase finish: add "phase: finish" to it.`,
    ]);
    if (!works || !nothingMissed) {
        return false;
    }
    const first = await applied(database, schema, prefix);
    proof.step(label, `start: ${count(first.snippets, 'snippet')}, ${count(first.parts, 'part')}; ${name} still works`, true);
    await probes.writeBetween();
    // A check that comes in the phase finish: what the older version may still write and the check refuses is written now, as that version writes it.
    const later = laterChecks(kept, await readModel(database, schema, prefix), input.expected);
    later.filter(check => check.values === undefined).forEach(check => proof.note(cannotMakeText(check, name)));
    const ofTheOlderVersion = await writeAsTheOlderVersion(database, schema, (table, column) => columnsOfTheRelease.has(`${table}.${column}`), later);
    // The rows that this walk wrote: those of the way to the release, and those of the new version between the phases.
    const written = [...reached.written];
    if (!await newVersionWorks(input, database, input.plan.snippets.filter(snippet => !there.has(snippet.uid)), name, label, written)) {
        return false;
    }
    if (!objectsKept(input, release, label)) {
        return false;
    }

    const dryFinish = await proof.dryRun(database, script, 'finish', input.project);
    const finish = await runPhase(database, script, schema, prefix, 'finish', part => probes.afterPart(part));
    if (finish.failure) {
        const passed = stopped('finish', finish.failure, written);
        refusedRowsText(finish.failure, ofTheOlderVersion, name).forEach(line => proof.note(line));
        return passed;
    }
    if (!await proof.agrees(label, dryFinish, false)) {
        return false;
    }
    const nothingMissedAtFinish = await nothingTakenAway(input, database, 'finish', name, label);
    const second = await applied(database, schema, prefix);
    const differences = compare(input.expected, await readModel(database, schema, prefix));
    if (differences.length > 0) {
        return proof.step(label, `finish: ${count(differences.length, 'difference')}`, false, [
            'A and the finished schema differ',
            `  expected: ${project.settings.get<string>('schema')}/; actual: the baseline ${baseline.name} at the release ${name}, after the phases start and finish`,
            ...differencesText(differences).trimEnd().split('\n').map(line => `  ${line}`),
        ]);
    }
    proof.step(label, `finish: ${count(second.snippets, 'snippet')}, ${count(second.parts, 'part')}; A = finished`, true);
    const below = keysOfTheRelease ? await belowTheRows(database, schema, fed, keysOfTheRelease) : [];
    if (below.length > 0) {
        return proof.step(label, `finish: ${count(below.length, 'sequence')} below the rows`, false, below.flat());
    }
    const lostValues = await probes.lost();
    if (lostValues.length > 0) {
        return proof.step(label, `finish: ${name} loses values that it writes`, false, lostValuesText(lostValues, name));
    }
    // A missing test row on the way to the release fails the walk; its other steps were still reported.
    return covered && nothingMissedAtFinish && proof.step(label, `proven from ${name} in ${((Date.now() - started) / 1000).toFixed(1)} s`, true);
}

/**
 * A run drops the views, functions and procedures that use a column before the part that drops the column or gives
 * it another type, and brings back what `schema/` has at its end. With the application stopped that is a gap nobody
 * sees. In a rolling upgrade the application runs during both phases and would miss them. The build of the script
 * reports what `schema/` shows; here the run itself says what it took away, also of what only the release had.
 */
async function nothingTakenAway(input: RollingUpgrades, database: Database, phase: 'start' | 'finish', release: string, label: string): Promise<boolean> {
    const { proof, project } = input;
    const gone = await takenAway(database, project.settings.get<string>('postgresql.schema'), project.settings.get<string>('ledger.prefix'));
    return gone.length === 0 || proof.step(label, `${phase}: views or functions go for a time`, false, [
        ...gone.map(each => `✗ ${each.snippet}, part ${each.part}: the ${each.what} ${each.names} go before this part, in the walk from the release ${release}`),
        `  The application runs during the phase ${phase} and would miss them: a run brings back what ${project.settings.get<string>('schema')}/ has only at its end.`,
        '  Change the column in a way that leaves them, such as a new column next to the old one, or take them out of schema/ a release earlier.',
    ]);
}

/**
 * Between the two phases the new version of the application runs too. Two things show that it works there. What
 * `schema/` has must be in the database after the phase `start`, by the rules of `stillWorks`, seen from the new
 * version. And the test rows of the snippets that came after the release must be accepted, written as the new
 * version writes them: with the columns that `schema/` has, and without the ones that only the older version knows.
 */
/**
 * Which columns a test row gets a value for when a walk writes it between the phases, as the new version writes it.
 * The columns of `schema/`, and not the ones that only the older version knows. And `fill: all` means the columns of
 * the snippet of the row: a column that a later snippet added is left empty where it may be empty, as a row was that
 * the application wrote before that snippet. `had` is what each snippet had when its rows were written in an upgrade;
 * of a snippet that is not in it, every column of `schema/` is written.
 * A table that schema/ does not have is written by no row of the new version; if an entry names one, the database answers.
 */
export function writtenByTheNewVersion(expected: SchemaModel, had: ReadonlyMap<string, ReadonlySet<string>>): (table: string, column: string, of: PlanSnippet) => boolean {
    const tables = new Map(expected.tables.map(table => [table.name, new Map(table.columns.map(column => [column.name, column]))]));
    return (table, column, of) => {
        const columns = tables.get(table);
        if (columns === undefined) {
            return true;
        }
        const wanted = columns.get(column);
        if (wanted === undefined) {
            return false;
        }
        const own = had.get(of.uid);
        return own === undefined || own.has(`${table}.${column}`) || !wanted.nullable;
    };
}

async function newVersionWorks(input: RollingUpgrades, database: Database, later: Plan['snippets'], release: string, label: string, written: WrittenRow[]): Promise<boolean> {
    const { proof, project, expected } = input;
    const schema = project.settings.get<string>('postgresql.schema');
    const prefix = project.settings.get<string>('ledger.prefix');
    const misfits = stillWorks(expected, await readModel(database, schema, prefix), 'newer');
    const rows = await insertTestRows(database, schema, later, writtenByTheNewVersion(expected, proof.columnsOfSnippets), expected);
    written.push(...rows.written);
    if (misfits.length === 0 && !rows.refused) {
        return proof.step(label, `start: the new version works; test data: ${rows.tables.length > 0 ? rows.tables.join(', ') : 'no rows'}`, true);
    }
    const refused = rows.refused;
    return proof.step(label, 'start: the new version does not work yet', false, [
        ...(misfits.length === 0 ? [] : [
            `✗ ${project.settings.get<string>('schema')}/ does not fit the database after the phase start, in the walk from the release ${release}`,
            ...misfits.map(finding => `    ${finding.rule}, ${finding.object}: ${finding.message}`),
        ]),
        ...(refused === undefined ? [] : [
            `✗ ${refused.label}, table ${refused.table}: the new version could not write this row before finish, in the walk from the release ${release}`,
            ...(refused.statement ?? '').split('\n').filter(line => line.length > 0).map(line => `    ${line}`),
            `    ERROR: ${refused.message}`,
        ]),
        '  Instances of the new version run from the phase start on, before the phase finish. What schema/ has must be there after start: a part that brings it is of the phase start.',
        '  What only the older version has must not stop a write of the new one: a mandatory column that schema/ no longer has loses that rule in the phase start.',
    ]);
}

/**
 * Makes the database one that is finished at a release: its state of an upgrade names the fingerprint of the script
 * of the release. The script that brought it here is not the one of the release, which nobody kept.
 */
async function finishedAt(database: Database, schema: string, prefix: string, fingerprint: string): Promise<void> {
    await database.query(`update "${schema.replace(/"/g, '""')}"."${prefix}meta" set value = 'finished ' || $1 where key = 'phase'`, [fingerprint]);
}

/**
 * An existing view or function is never changed in a project with rolling upgrades: instances of the release use it
 * while the upgrade runs, and it exists once. So every view and function that the release records must have its
 * definition still, or be gone from `schema/`: then it stays until the phase `finish` drops it.
 */
function objectsKept(input: RollingUpgrades, release: ReleaseFile, label: string): boolean {
    // A release that was made without rolling upgrades records no digests: they follow from the objects that its file keeps.
    const definitions = definitionsOf(release);
    if (definitions === undefined || definitions.size === 0) {
        return true;
    }
    const now = new Map(input.plan.objects.map(object => [nameOf(object), shortChecksum(object.checksum)]));
    const changed = [...definitions].filter(([name, digest]) => now.has(name) && now.get(name) !== digest).map(([name]) => name);
    const text = `views and functions of ${release.release}`;
    if (changed.length === 0) {
        return input.proof.step(label, `${text}: as they were`, true);
    }
    return input.proof.step(label, `${text}: ${changed.length} changed`, false, [
        ...changed.map(name => `✗ ${name} has another definition than in the release ${release.release}`),
        `  In a project with rolling upgrades an existing view or function is not changed: instances of the release ${release.release} use it while the upgrade runs.`,
        '  The change needs a new name: a new view or function next to the old one, which goes when no release uses it any more.',
    ]);
}

/** What a walk says of a foreign key that stops a delete of the older version: a note at the part that brought it. */
export function deleteStoppedText(stopped: DeleteStopped, part: string, release: string): string {
    const key = `the foreign key ${stopped.table}.${stopped.foreignKey}`;
    return `note: ${part}: ${key} refers to ${stopped.target} with "on delete ${stopped.onDelete}". From this part on, an application of the release ${release} cannot delete a row of `
        + `${stopped.target} that a row of ${stopped.table} refers to: ${stopped.newTable ? `it does not know ${stopped.table} and cannot delete there first` : 'it does not know the reference'}. `
        + `"on delete cascade" or "on delete set null" lets it. If the application never deletes such a row, nothing is to do.`;
}
