import * as fs from 'node:fs';
import * as path from 'node:path';
import type { DatabaseProvider } from '@openbrod/migace-core';
import { haRange, RELEASE_ENDING, type ReleaseFile, statementsOf } from '@openbrod/migace-migql';
import { releasesOf } from './released.js';
import { loadStatements, withoutRestrict } from '@openbrod/migace-postgresql';
import { type Command, EXIT, type Invocation } from './command.js';
import { UsageError } from './errors.js';
import { notIn, rangeWarning } from './ha.js';
import { type Project, PROJECT_OPTIONS, projectOf } from './project.js';
import { PROJECT_FILE, writeProjectSetting } from './settings.js';
import { type Baseline, findBaselines, ledgerSnippets } from './test-command.js';

/**
 * `mig ha-baseline <release>`: names the HA baseline, the oldest release from which a rolling upgrade is proven, and
 * writes it into the project file. Without a release it prints the HA baseline and the releases of the range.
 */
export function haBaselineCommand(databases: DatabaseProvider): Command {
    return {
        name: 'ha-baseline',
        summary: 'Names the oldest release from which a rolling upgrade is proven, or shows it.',
        usage: 'mig ha-baseline [<release>]',
        options: [...PROJECT_OPTIONS],
        async run(invocation: Invocation) {
            const { args, environment } = invocation;
            if (args.length > 1) {
                throw new UsageError('give one release: mig ha-baseline <release>.');
            }
            const project = await projectOf(invocation, databases);
            if (!project.settings.get<boolean>('ha.enabled')) {
                throw new UsageError(`the HA baseline is for a project with ha.enabled: true in ${PROJECT_FILE}.`);
            }
            const files = releasesOf(project).files;
            const shown = (release: string) => `${path.basename(project.releases)}/${release}${RELEASE_ENDING}`;
            const relevant = files.filter(file => file.haRelevant === true).map(file => file.release);
            const [release] = args;
            if (release === undefined) {
                const baseline = project.settings.get<string | undefined>('ha.baseline');
                const range = baseline === undefined ? undefined : haRange(files, baseline);
                environment.stdout.write([
                    `HA baseline: ${baseline ?? 'none'}`,
                    ...(range ? [
                        'mig test makes a walk of a rolling upgrade from each of these releases:',
                        ...range.releases.map(file => `  ${file.release}`),
                        ...leftOut(project, files, range.releases).map(line => line.trimStart()),
                        ...range.undecided.map(each => `${shown(each)} does not say ha-relevant. Set it with: mig release ${each} --ha-relevant, or: mig release ${each} --not-ha-relevant.`),
                    ] : [relevant.length > 0
                        ? `Set it with: mig ha-baseline <release>. The releases with ha-relevant: true: ${relevant.join(', ')}.`
                        : 'No release has ha-relevant: true yet. mig release <version> --ha-relevant writes one.']),
                    '',
                ].join('\n'));
                warn(invocation, project, range?.releases ?? []);
                return EXIT.done;
            }
            const named = files.find(file => file.release === release);
            if (!named) {
                throw new UsageError(`there is no release ${release}: no file ${shown(release)}. `
                    + (relevant.length > 0 ? `The releases with ha-relevant: true: ${relevant.join(', ')}.` : 'mig release <version> --ha-relevant writes one.'));
            }
            if (named.haRelevant !== true) {
                throw new UsageError(`the release ${release} ${named.haRelevant === false ? 'has ha-relevant: false' : 'does not say ha-relevant'}: no instance of it runs when an upgrade starts. `
                    + `The HA baseline is a release with ha-relevant: true. mig release ${release} --ha-relevant changes the key.`);
            }
            for (const baseline of findBaselines(project)) {
                const beyond = notIn(files, release, await ranBy(project, databases, baseline));
                if (beyond.length > 0) {
                    throw new UsageError(`the release ${release} is older than the baseline ${baseline.name} of the dumps, which has run ${beyond.join(', ')}. `
                        + 'The proof starts every walk at the baseline of the dumps, so the HA baseline cannot be older.');
                }
            }
            writeProjectSetting(project.settings.folder, 'ha.baseline', release);
            const range = haRange(files, release).releases;
            environment.stdout.write([`wrote ${PROJECT_FILE}`, `  ha.baseline: ${release}`, `  mig test makes a walk of a rolling upgrade from: ${range.map(file => file.release).join(', ')}`,
                ...leftOut(project, files, range), ''].join('\n'));
            warn(invocation, project, range);
            return EXIT.done;
        },
    };
}

/**
 * What a person would expect a walk for, and gets none: a release that says it can be running and is not in the range,
 * and every release while the project has no baseline of the dumps. The command proves nothing itself; it says what
 * `mig test` will do.
 */
function leftOut(project: Project, files: ReleaseFile[], range: ReleaseFile[]): string[] {
    const inRange = new Set(range.map(file => file.release));
    const outside = files.filter(file => file.haRelevant === true && !inRange.has(file.release)).map(file => file.release);
    const one = outside.length === 1;
    return [
        ...(outside.length === 0 ? [] : [`  no walk from ${outside.join(', ')}: ${one ? 'it has' : 'they have'} ha-relevant: true and ${one ? 'is' : 'are'} older than the HA baseline, or on another release line. `
            + `If no instance of ${one ? 'it' : 'them'} runs any more: mig release ${one ? outside[0] : '<release>'} --not-ha-relevant`]),
        ...(findBaselines(project).length > 0 ? [] : ['  note: the project has no baseline of the dumps, and every walk starts at one. mig baseline <name> makes it.']),
    ];
}

function warn(invocation: Invocation, project: Project, range: ReleaseFile[]): void {
    const warning = rangeWarning(project, { files: range, range });
    if (warning) {
        invocation.environment.stderr.write(warning);
    }
}

/** The snippets that the ledger of a baseline of the dumps records. A dump that cannot be loaded stops the command; `mig test` shows where. */
async function ranBy(project: Project, databases: DatabaseProvider, baseline: Baseline): Promise<Array<{ uid: string, name: string }>> {
    const database = await databases.create();
    try {
        for (const file of baseline.files) {
            await loadStatements(database, statementsOf(withoutRestrict(fs.readFileSync(file, 'utf8'))).map(statement => ({ ...statement, file })));
        }
        return await ledgerSnippets(database, project.settings.get('postgresql.schema'), project.settings.get('ledger.prefix'));
    } catch (error) {
        throw new UsageError(`the baseline ${baseline.name} of the dumps cannot be loaded: ${(error as Error).message}. mig test shows where.`);
    } finally {
        await database.close();
    }
}
