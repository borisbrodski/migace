import { readReleases } from '@openbrod/migace-migql';
import type { ScriptAbout } from '@openbrod/migace-postgresql';
import type { Invocation, Option } from './command.js';
import type { Project } from './project.js';
import { revisionOfTheWorkingTree } from './revision.js';
import { version } from './version.js';

/** The option that says which revision a script was built from, for a build that has no git: a copy of the sources, an archive. */
export const REVISION: Option = {
    name: 'revision', value: 'text',
    description: 'The revision of the project that the script names as its source. Default: the commit of the git repository around the project folder, where there is one.',
};

/**
 * What a script says about itself beside its fingerprint: the release whose script it is, the revision of the
 * project, the time of the build, the version of MIG-Ace, the releases that the project has before it, and the name
 * of the project. None of this is part of the fingerprint.
 */
export function aboutOf(project: Project, invocation: Invocation, fingerprint: string): ScriptAbout {
    const files = readReleases(project.releases).set.files;
    // A release without a change of the schema has the script of the release before it: the one that no other is built on is the newest.
    const newestOf = (list: typeof files) => {
        const below = new Set(list.flatMap(file => file.basedOn));
        return list.filter(file => !below.has(file.release)).at(-1)?.release;
    };
    const own = newestOf(files.filter(file => file.fingerprint === fingerprint));
    const newest = newestOf(files);
    const release = own ?? (newest === undefined ? undefined : `after ${newest}`);
    const revision = (invocation.options.get(REVISION.name) as string | undefined) ?? revisionOfTheWorkingTree(project.settings.folder, invocation.environment.env);
    const releases = files.filter(file => file.release !== own && file.fingerprint !== undefined).map(file => ({ release: file.release, fingerprint: file.fingerprint! }));
    const name = project.settings.get<string>('name');
    return {
        ...(name === undefined ? {} : { name }),
        ...(release === undefined ? {} : { release }), ...(revision === undefined ? {} : { revision }),
        built: timeOfTheBuild(invocation), version: version(), ...(releases.length === 0 ? {} : { releases }),
    };
}

/**
 * The time of the build, to the second, in UTC. A build that is to give the same files twice names its time in
 * SOURCE_DATE_EPOCH, the seconds since 1970, as the builds of many tools do.
 */
function timeOfTheBuild(invocation: Invocation): string {
    const given = invocation.environment.env.SOURCE_DATE_EPOCH;
    const time = given !== undefined && /^\d+$/.test(given) ? new Date(Number(given) * 1000) : (invocation.environment.now ?? (() => new Date()))();
    return `${time.toISOString().slice(0, 19)}Z`;
}
