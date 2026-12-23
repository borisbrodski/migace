import * as path from 'node:path';
import type { Plan } from '@openbrod/migace-core';
import { PlanError, readReleases, RELEASE_ENDING, releasedPlan, type ReleaseSet } from '@openbrod/migace-migql';
import { UsageError } from './errors.js';
import type { Project } from './project.js';

/**
 * The state of a release, built from the release files of the project: no folder of snippets, no `schema/` and no
 * history of git is read for it.
 */
export type ReleasedState =
    /** The plan that brings a database to the release: its snippets as they were shipped, and its views, functions, procedures and triggers. */
    | { plan: Plan, lacking?: undefined }
    /** The release files of the form before do not keep what the plan needs: one line for each file and what it lacks. */
    | { plan?: undefined, lacking: string[] };

/**
 * The release files of a project, for the states of its releases. A release file with a problem stops the command:
 * what a release shipped is read from it, and a file that was edited does not say that any more.
 */
export function releasesOf(project: Project): ReleaseSet {
    const releases = readReleases(project.releases);
    if (releases.problems.length > 0) {
        throw new UsageError(releases.problems.map(each => `${path.basename(project.releases)}/${each.file}:${each.line}:${each.column}: error: ${each.message}`).join('\n'));
    }
    return releases.set;
}

/**
 * The state of a release for a database that has run the snippets of `ran`: their text is not needed.
 * A released snippet that this version of MIG-Ace cannot compile stops the command.
 */
export async function releasedState(project: Project, releases: ReleaseSet, release: string, ran: ReadonlySet<string>): Promise<ReleasedState> {
    const shown = (name: string) => `${path.basename(project.releases)}/${name}${RELEASE_ENDING}`;
    let released;
    try {
        released = await releasedPlan(releases, release, {
            ledgerPrefix: project.settings.get('ledger.prefix'), postgresqlVersion: project.version, ha: project.settings.get<boolean>('ha.enabled'),
        }, ran);
    } catch (error) {
        if (!(error instanceof PlanError)) {
            throw error;
        }
        throw new UsageError([`the snippets of the release ${release}, as the release files have them, cannot be compiled:`, ...error.problems.map(problem => `  ${problem}`)].join('\n'), { cause: error });
    }
    if (released.plan) {
        return { plan: released.plan };
    }
    return {
        lacking: released.lacking.map(each => `${shown(each.release)} is of the form before, which does not keep the ${each.what === 'snippets' ? 'snippets' : 'views, functions, procedures and triggers'} of the release. `
            + `Add them from the revision of the release: mig release ${each.release} --at <revision>`),
    };
}
