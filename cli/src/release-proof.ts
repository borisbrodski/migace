import type { Database, DatabaseProvider, Plan, PlanPart, PlanSnippet, SchemaModel } from '@openbrod/migace-core';
import { snippetsUpTo } from '@openbrod/migace-migql';
import { runWithTestData, writeScript } from '@openbrod/migace-postgresql';
import type { Project } from './project.js';
import { releasedState, releasesOf } from './released.js';
import { type Baseline, ledgerSnippets, type Proof } from './test-command.js';

/** What the proof of the upgrade from the newest release works on. */
export interface FromReleases {
    proof: Proof;
    project: Project;
    databases: DatabaseProvider;
    baselines: Baseline[];
    /** The plan of the working tree and its script. */
    plan: Plan;
    script: string;
    /** The schema A that `schema/` builds. */
    expected: SchemaModel;
    /** The releases from which another part of the proof upgrades already: a walk of a rolling upgrade starts at each. */
    covered: ReadonlySet<string>;
}

/**
 * One more upgrade for every baseline: from a database as the newest release left it, to the working tree.
 *
 * A baseline is a dump of an old state, and it may be older than a view or a function that a database of today has.
 * The release files keep the snippets and the objects of every release, so the state of the newest release is built
 * from them on the baseline: its snippets with their test data, then its views, functions, procedures and triggers.
 * On that database the script of the working tree runs, and the result is compared with `schema/`.
 *
 * After two release lines there are two newest releases, and each is proven. A release file of the form before does
 * not keep what its release shipped: the upgrade from it is not made, and a note says so.
 */
export async function proveFromReleases(input: FromReleases): Promise<void> {
    const { proof, project } = input;
    const releases = releasesOf(project);
    const noted = new Set<string>();
    for (const release of releases.heads().filter(name => !input.covered.has(name))) {
        for (const baseline of input.baselines) {
            const database = await input.databases.create();
            const label = `at ${release}`;
            try {
                // The baseline was loaded once already, in its own proof, which passed.
                await proof.load(database, baseline, label);
                const ledger = await ledgerSnippets(database, project.settings.get('postgresql.schema'), project.settings.get('ledger.prefix'));
                const upTo = snippetsUpTo(releases.files, release);
                // A baseline that has run more than the release is newer than it: there is no way back to the release.
                if (ledger.some(each => !upTo.has(each.uid))) {
                    continue;
                }
                const state = await releasedState(project, releases, release, new Set(ledger.map(each => each.uid)));
                if (state.lacking) {
                    // Once for a release, with the first thing that its files lack: the way to add it is the same for all.
                    if (!noted.has(release)) {
                        noted.add(release);
                        proof.note(`note: the upgrade from the release ${release} is not proven: ${state.lacking[0]}`);
                    }
                    continue;
                }
                const passed = await upgraded(input, database, baseline, release, state.plan, label);
                if (passed !== undefined) {
                    proof.released(release, passed);
                }
                await proof.dump(database, `release-${release}-from-${baseline.name}`);
            } finally {
                await database.close();
            }
        }
    }
}

/**
 * The upgrade itself, on a database that holds the baseline: to the release, then with the script of the working tree.
 * Nothing when the state of the release cannot be built: a note says so.
 */
async function upgraded(input: FromReleases, database: Database, baseline: Baseline, release: string, state: Plan, label: string): Promise<boolean | undefined> {
    const { proof, project } = input;
    const schema = project.settings.get<string>('postgresql.schema');
    const prefix = project.settings.get<string>('ledger.prefix');
    // The way to the release is the past: its snippets insert their test rows, which are rows that an older version wrote.
    const reached = await runWithTestData(database, writeScript(state), state, schema, prefix);
    if (reached.failure) {
        // The release shipped a part that fails on the rows of this baseline. No database with such rows is at the release:
        // its upgrade failed too. The working tree may hold the repair, and its proof from the baseline has passed.
        proof.note(`note: the upgrade from the release ${release} is not proven: the release cannot be reached from the baseline ${baseline.name}, as the release files have it. `
            + `${reached.failure.label} failed: ${reached.failure.message}`);
        return undefined;
    }
    proof.step(label, `the release ${release} on baseline ${baseline.name}`, true);
    const advanced = await proof.advance(database, label, input.script, input.expected, input.plan,
        { verb: 'migrated', side: 'B', actual: `the release ${release} on baseline ${baseline.name} after the migration`, where: `on a database of the release ${release}` });
    return advanced !== undefined && await proof.again(database, label, input.script, advanced.model) && advanced.covered;
}

/** A released part that the working tree holds in another text, or retired. */
interface Repaired {
    snippet: PlanSnippet;
    part: PlanPart;
}

/** How a part runs, besides its text: the bounds of its rows, its portions and its checks. The checksum of a part leaves them out. */
const howItRuns = (part: PlanPart) => JSON.stringify([part.expectRows?.min, part.expectRows?.max, part.batch, part.verifyBefore, part.verifyAfter]);

/**
 * The parts of a release, as its files have them, at which an installation may be broken that the working tree
 * repairs: a part with another text, or with other bounds, portions or checks; a part that is retired now; the
 * released part that follows a part which the working tree added to the snippet, because such a part prepares what
 * the next one needs; and every part of the snippet behind one of these, because the part that fails is not always
 * the part that was wrong.
 */
export function repairedParts(released: Plan, now: Plan): Repaired[] {
    return released.snippets.flatMap(snippet => {
        const current = now.snippets.find(each => each.uid === snippet.uid);
        if (current === undefined || snippet.retired !== undefined) {
            return [];
        }
        const releasedAs = (part: PlanPart) => snippet.parts.find(each => each.name === part.name || (part.formerNames ?? []).includes(each.name));
        const afterAdded = new Set(current.parts.filter((part, index) => index > 0 && releasedAs(current.parts[index - 1]) === undefined).map(releasedAs));
        const repaired = (part: PlanPart) => {
            const same = current.parts.find(each => releasedAs(each) === part);
            return same !== undefined
                && (current.retired !== undefined || same.retired !== undefined || same.checksum !== part.checksum || howItRuns(same) !== howItRuns(part) || afterAdded.has(part));
        };
        const first = snippet.parts.findIndex(part => part.retired === undefined && repaired(part));
        return first < 0 ? [] : snippet.parts.slice(first).filter(part => part.retired === undefined).map(part => ({ snippet, part }));
    });
}

/** The label of the steps of the upgrade of a broken installation in the report. */
const BROKEN = 'broken';
/** The text by which the failure that the proof made is known. */
const FAILS_HERE = 'The proof lets the part fail here';

/**
 * The plan of a release in which one part fails at one of its steps, whatever the rows are: the steps before it run
 * with the text of the release, and the statement of this one is another, which fails. A part of one step fails at
 * its first statement. What the steps before made stays: a run takes it away when a step fails, and a database in which
 * it could not, or which a script of before broke, is the case that a repair has to work on too.
 */
function failingAt(released: Plan, at: Repaired, step: number): Plan {
    const fails = { sql: `do $fails$ begin raise exception '${FAILS_HERE}'; end $fails$`, outsideTransaction: false };
    const failing: PlanPart = {
        name: at.part.name, checksum: at.part.checksum, verifyBefore: [], verifyAfter: [],
        // The steps name no undo here: what they made stays, as in a database where a failed step could not take it away.
        steps: at.part.steps.length <= 1 ? [fails] : at.part.steps.map((each, index) => (index === step - 1 ? fails : { ...each, undo: undefined })),
    };
    return { ...released, snippets: released.snippets.map(snippet => (snippet === at.snippet ? { ...snippet, parts: snippet.parts.map(part => (part === at.part ? failing : part)) } : snippet)) };
}

/** The steps of a part at which an installation can be broken: each of them, and one for a part that has a single statement or none. */
const stepsOf = (part: PlanPart) => Array.from({ length: Math.max(1, part.steps.length) }, (_, index) => index + 1);

/**
 * One more upgrade for every part of the newest release that the working tree changed or retired: the upgrade of an
 * installation where that part failed.
 *
 * The author repairs a part because it failed somewhere. A database where it failed is not a new one and not one at
 * the release: the parts before ran with the text of the release, and the ledger holds the failed try. So the state
 * is built from the release files on the baseline, with the part failing at its first statement, and the script of
 * the working tree runs on it in full, as on an installation whose application was stopped. The result is compared
 * with `schema/`. A baseline that has run the part cannot have failed there, and gets no such upgrade.
 *
 * A part of several steps gets one such upgrade for each step: the steps before it are done with the text of the
 * release, and what they left is there when the repair starts the part again. A construct that validates in a second
 * step fails there, not at its first statement.
 */
export async function proveBrokenInstallations(input: Omit<FromReleases, 'covered'>): Promise<void> {
    const { project } = input;
    const releases = releasesOf(project);
    for (const release of releases.heads()) {
        // Which parts were repaired is a question to the files alone: a project without one starts no database here.
        const all = await releasedState(project, releases, release, snippetsUpTo(releases.files, release));
        for (const at of all.plan ? repairedParts(all.plan, input.plan) : []) {
            for (const step of stepsOf(at.part)) {
                for (const baseline of input.baselines) {
                    await brokenUpgrade(input, releases, release, baseline, `${at.snippet.name}, part ${at.part.name}`, step, plan => repairedParts(plan, input.plan)
                        .find(each => each.snippet.uid === at.snippet.uid && each.part.name === at.part.name));
                }
            }
        }
    }
}

/**
 * The upgrade of one baseline that failed at one step of one part of the release. `partOf` finds the part in the plan
 * that the baseline needs. `part` is the label of the part, as a failure of a run names it.
 */
async function brokenUpgrade(input: Omit<FromReleases, 'covered'>, releases: ReturnType<typeof releasesOf>, release: string, baseline: Baseline, part: string, step: number,
    partOf: (plan: Plan) => Repaired | undefined): Promise<void> {
    const { proof, project } = input;
    const schema = project.settings.get<string>('postgresql.schema');
    const prefix = project.settings.get<string>('ledger.prefix');
    const database = await input.databases.create();
    try {
        await proof.load(database, baseline, BROKEN);
        const ledger = await ledgerSnippets(database, schema, prefix);
        const upTo = snippetsUpTo(releases.files, release);
        // A baseline that is beyond the release, or that has run the snippet, cannot have failed at the part.
        const state = ledger.some(each => !upTo.has(each.uid)) ? undefined : (await releasedState(project, releases, release, new Set(ledger.map(each => each.uid)))).plan;
        const at = state ? partOf(state) : undefined;
        // The part may have fewer steps in the plan that this baseline needs than in the plan of the whole release.
        if (!state || !at || !stepsOf(at.part).includes(step)) {
            return;
        }
        const where = at.part.steps.length <= 1 ? part : `${part}, step ${step} of ${at.part.steps.length}`;
        const broken = failingAt(state, at, step);
        const reached = await runWithTestData(database, writeScript(broken), broken, schema, prefix);
        if (!reached.failure) {
            // The ledger of the baseline holds the part as done.
            return;
        }
        if (reached.failure.label !== part || !reached.failure.message.includes(FAILS_HERE)) {
            proof.note(`note: a database that is broken at ${where} is not proven: the release ${release} cannot be reached up to that part from the baseline ${baseline.name}, `
                + `as the release files have it. ${reached.failure.label} failed: ${reached.failure.message}`);
            return;
        }
        proof.step(BROKEN, `broken at ${where}: the release ${release} on baseline ${baseline.name}`, true);
        const advanced = await proof.advance(database, BROKEN, input.script, input.expected, input.plan,
            { verb: 'migrated', side: 'B', actual: `a database that is broken at ${where}, after the migration`, where: `on a database that is broken at ${where}`, coverage: 'asked before' });
        proof.broken(where, advanced !== undefined && await proof.again(database, BROKEN, input.script, advanced.model) && advanced.covered);
        await proof.dump(database, `broken-${where.replace(', part ', '-').replace(/, step (\d+) of \d+$/, '-step-$1')}-from-${baseline.name}`);
    } finally {
        await database.close();
    }
}
