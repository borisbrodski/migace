import type { Database, DatabaseProvider, Plan, SchemaModel } from '@openbrod/migace-core';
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
                if (!await proof.load(database, baseline, label)) {
                    proof.released(release, false);
                    continue;
                }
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
                proof.released(release, await upgraded(input, database, baseline, release, state.plan, label));
                await proof.dump(database, `release-${release}-from-${baseline.name}`);
            } finally {
                await database.close();
            }
        }
    }
}

/** The upgrade itself, on a database that holds the baseline: to the release, then with the script of the working tree. */
async function upgraded(input: FromReleases, database: Database, baseline: Baseline, release: string, state: Plan, label: string): Promise<boolean> {
    const { proof, project } = input;
    const schema = project.settings.get<string>('postgresql.schema');
    const prefix = project.settings.get<string>('ledger.prefix');
    // The way to the release is the past: its snippets insert their test rows, which are rows that an older version wrote.
    const reached = await runWithTestData(database, writeScript(state), state, schema, prefix);
    if (reached.failure) {
        return proof.stopped(label, `the release ${release} on baseline ${baseline.name}`, reached.failure, baseline.name, `on the way from the baseline ${baseline.name} to the release ${release}`);
    }
    proof.step(label, `the release ${release} on baseline ${baseline.name}`, true);
    const advanced = await proof.advance(database, label, input.script, input.expected, input.plan,
        { verb: 'migrated', side: 'B', actual: `the release ${release} on baseline ${baseline.name} after the migration`, where: `on a database of the release ${release}` });
    return advanced !== undefined && await proof.again(database, label, input.script, advanced.model) && advanced.covered;
}
