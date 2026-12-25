import type { Plan } from '@openbrod/migace-core';
import { loadSnippetTexts } from '../../src/project.js';
import { ReleaseSet } from '../../src/releases/guard.js';
import { type CompileOptions, compileProject } from './plan.js';
import { schemaOfRelease } from './released-objects.js';

/** The plan that brings a database to a release, or what the release files lack for it. */
export interface ReleasedPlan {
    /**
     * The snippets that a database at the release has run, as the releases shipped them, and the views, functions,
     * procedures and triggers of the release. It installs no table: a database comes to a release from a baseline.
     */
    plan?: Plan;
    /** The release files of the form before, each with what it does not keep and the plan needs. With one, there is no plan. */
    lacking: Array<{ release: string, what: 'snippets' | 'objects' }>;
}

/**
 * Builds the plan of a release from the release files alone: no folder of snippets and no `schema/` is read, and no
 * history. `ran` names the snippets that the database has run already: their text is not needed.
 * A released snippet that this version of MIG-Ace cannot compile fails with a `PlanError`.
 */
export async function releasedPlan(releases: ReleaseSet, release: string, options: CompileOptions = {}, ran: ReadonlySet<string> = new Set()): Promise<ReleasedPlan> {
    const records = releases.at(release);
    const file = releases.files.find(each => each.release === release);
    const schema = file && schemaOfRelease(file);
    const lacking: ReleasedPlan['lacking'] = [
        ...[...new Set(records.filter(record => record.text === undefined && !ran.has(record.uid)).map(record => record.release))].map(each => ({ release: each, what: 'snippets' as const })),
        ...(schema ? [] : [{ release, what: 'objects' as const }]),
    ];
    if (lacking.length > 0 || !schema) {
        return { lacking };
    }
    const loaded = await loadSnippetTexts(records.flatMap(record => record.text ?? []));
    // What the release and the releases before it shipped: a release after it says nothing about a database at this one.
    const reached = new ReleaseSet(releases.files.filter(each => releases.upTo(release).includes(each.release)));
    // The way to a release is the past: no rolling upgrade runs its snippets, whatever they take away for a time,
    // and they run in one go, in the form for a stopped application.
    const ranBeforeRolling = new Set(records.map(record => record.uid));
    return { plan: (await compileProject(loaded, { ...options, schemaFolder: undefined, schema, releases: reached, ranBeforeRolling, stopped: true })).plan, lacking };
}
