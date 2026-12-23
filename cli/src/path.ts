import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Database, DatabaseProvider, Plan, SchemaModel } from '@openbrod/migace-core';
import { type ReleaseSet, snippetsUpTo } from '@openbrod/migace-migql';
import { writeScript } from '@openbrod/migace-postgresql';
import type { Invocation } from './command.js';
import { planOf } from './compile-command.js';
import { UsageError } from './errors.js';
import type { Painter } from './paint.js';
import { type Project, projectOf } from './project.js';
import { releasedState } from './released.js';
import { filesAt, resolveRevision, type Revision } from './revision.js';
import { type Baseline, findBaselines, ledgerSnippets, type Proof } from './test-command.js';

/**
 * An upgrade path through the history of a project: one database, on which the script of each step runs in turn.
 * A step is a release, read from the release files, or the project at a git revision. `mig test --path` replays a
 * path to the working tree; `mig baseline --release` and `mig baseline --at` take one step.
 */

/** The project as it was at a revision, in a folder of its own. */
export interface ProjectAt {
    revision: Revision;
    /** The temporary folder with the files of the project at the revision. */
    folder: string;
    project: Project;
    invocation: Invocation;
}

/** The label of a step in the report. A long name of a revision is cut; the first line of the step has it in full. */
const labelOf = (name: string) => (name.length > 10 ? `${name.slice(0, 9)}…` : name);

/**
 * Reads the project at every revision out of git, runs the action, and removes the folders again, whatever happens.
 * A revision that git does not know, or at which the project did not exist, is a usage error before anything runs.
 * The baselines are those of the working tree: their folder is not read from a revision.
 */
export async function withProjectsAt<T>(names: string[], working: Project, invocation: Invocation, databases: DatabaseProvider,
    action: (projects: ProjectAt[]) => Promise<T>): Promise<T> {
    const { env } = invocation.environment;
    const folders: string[] = [];
    const remove = () => folders.splice(0).forEach(folder => fs.rmSync(folder, { recursive: true, force: true }));
    const stop = () => {
        remove();
        process.exit(130);
    };
    process.once('SIGINT', stop);
    try {
        const revisions = names.map(name => resolveRevision(working.settings.folder, name, env));
        const projects: ProjectAt[] = [];
        for (const revision of revisions) {
            const folder = fs.mkdtempSync(path.join(invocation.environment.temporary, 'migace-revision-'));
            folders.push(folder);
            filesAt(working.settings.folder, revision, folder, env, [working.settings.get<string>('baselines')]);
            if (!fs.existsSync(path.join(folder, 'migace.yaml'))) {
                throw new UsageError(`the revision ${revision.name} has no migace.yaml in the project folder: the project did not exist then.`);
            }
            const at: Invocation = { ...invocation, options: new Map([...invocation.options, ['project', folder]]) };
            projects.push({ revision, folder, project: await projectOf(at, databases), invocation: at });
        }
        return await action(projects);
    } finally {
        process.off('SIGINT', stop);
        remove();
    }
}

/** The one baseline that a path starts from: the only one, or the one that `--from` names. */
export function startOf(project: Project, from: string | undefined, none: string): Baseline {
    const baselines = findBaselines(project);
    if (baselines.length === 0) {
        throw new UsageError(none);
    }
    if (from !== undefined) {
        const named = baselines.find(baseline => baseline.name === from);
        if (!named) {
            throw new UsageError(`there is no baseline "${from}". The baselines: ${baselines.map(baseline => baseline.name).join(', ')}.`);
        }
        return named;
    }
    if (baselines.length > 1) {
        throw new UsageError(`the project has several baselines: ${baselines.map(baseline => baseline.name).join(', ')}. Name the one to start from: --from <baseline>.`);
    }
    return baselines[0];
}

/** What a step left behind, for the steps after it. */
export interface Stepped {
    label: string;
    script: string;
    model: SchemaModel;
    covered: boolean;
}

/**
 * One step of a path: builds the expected schema of the project at the revision, runs its script on the database
 * with the test data of the snippets that are new for it, and compares the result with the expected schema.
 * Nothing when the step failed; its report is written.
 */
export async function stepAt(proof: Proof, database: Database, at: ProjectAt, paint: Painter, place: { step: number, steps: number }): Promise<Stepped | undefined> {
    const { revision, project } = at;
    const label = labelOf(revision.name);
    // The guard of released snippets is not applied: a project at a revision is history.
    const plan = await planOf(project, at.invocation, paint, true, 'off', revision.name);
    if (!plan) {
        return undefined;
    }
    const expected = await proof.expected(project, { label, text: `step ${place.step} of ${place.steps}: ${revision.name} at ${revision.short}` });
    if (!expected) {
        return undefined;
    }
    return await stepWith(proof, database, label, plan, expected, project, {
        expected: `${project.settings.get<string>('schema')}/ at ${revision.name}`, step: place.step, project: `the project at ${revision.name}`, newer: 'this revision',
    });
}

/** The run and the comparison of a step, for a project at a revision and for the working tree. */
export async function stepWith(proof: Proof, database: Database, label: string, plan: Plan, expected: { model: SchemaModel }, project: Project,
    texts: { expected: string, step: number, project: string, newer: string }): Promise<Stepped | undefined> {
    const schema = project.settings.get<string>('postgresql.schema');
    const prefix = project.settings.get<string>('ledger.prefix');
    // An archived snippet is a snippet of the project, though the script has left it out.
    const known = new Set([...plan.snippets, ...(plan.archived ?? [])].map(snippet => snippet.uid));
    const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;
    const ran = await database.query(`select uid, name from ${quoted(schema)}.${quoted(`${prefix}snippet`)} order by name`);
    const lost = ran.find(row => !known.has(String(row.uid)));
    if (lost) {
        proof.step(label, 'migrated: stopped', false, [
            `the database has run the snippet ${String(lost.name)}, which ${texts.project} does not have.`,
            `  The database is newer than ${texts.newer}: a path goes forward in history.`,
        ]);
        return undefined;
    }
    const script = writeScript(plan);
    const advanced = await proof.advance(database, label, script, expected.model, plan,
        { verb: 'migrated', side: 'B', actual: `the database after step ${texts.step}`, expected: texts.expected, where: 'on the database of the path' }, project);
    return advanced ? { label, script, ...advanced } : undefined;
}

/**
 * One step of a path to a release, from the release files: runs the snippets as the releases shipped them, with their
 * test data, and brings the views, functions, procedures and triggers to those of the release. No `schema/` of the
 * release exists, so its tables are not compared. Nothing when the step failed; its report is written.
 */
export async function stepAtRelease(proof: Proof, database: Database, project: Project, releases: ReleaseSet, release: string, place: { step: number, steps: number }):
    Promise<Stepped | undefined> {
    const label = labelOf(release);
    const text = `step ${place.step} of ${place.steps}: the release ${release}`;
    const ledger = await ledgerSnippets(database, project.settings.get('postgresql.schema'), project.settings.get('ledger.prefix'));
    const state = await releasedState(project, releases, release, new Set(ledger.map(each => each.uid)));
    if (state.lacking) {
        proof.step(label, text, false, state.lacking.map(line => `✗ ${line}`));
        return undefined;
    }
    proof.step(label, text, true);
    const has = snippetsUpTo(releases.files, release);
    const lost = ledger.find(each => !has.has(each.uid));
    if (lost) {
        proof.step(label, 'migrated: stopped', false, [
            `the database has run the snippet ${lost.name}, which the release ${release} does not have.`,
            '  The database is newer than this release: a path goes forward in history.',
        ]);
        return undefined;
    }
    const script = writeScript(state.plan);
    const advanced = await proof.advance(database, label, script, undefined, state.plan, { verb: 'migrated', side: 'B', actual: `the database after step ${place.step}`, where: 'on the database of the path' });
    return advanced ? { label, script, ...advanced } : undefined;
}

/** The name of the dump of a step: its number and its revision, with what cannot stand in a file name replaced. */
export function dumpName(step: number, name: string): string {
    return `${step}-${name.replace(/[^A-Za-z0-9._-]+/g, '-')}`;
}
