import * as fs from 'node:fs';
import * as path from 'node:path';
import { type DatabaseProvider, readText, textOf } from '@openbrod/migace-core';
import { fingerprintOf, writeScript } from '@openbrod/migace-postgresql';
import { definitionsOfObjects, guardSnippets, readReleaseFile, readReleases, RELEASE_ENDING, type ReleasedSnippet, type ReleaseFile, releaseObjectsOf, shortChecksum, toRelease, versionProblem, withoutChanged, writeReleaseFile } from '@openbrod/migace-migql';
import { sameChecksum } from '@openbrod/migace-migql';
import { type Command, EXIT, type Invocation } from './command.js';
import type { Environment } from './environment.js';
import { compiledOf, count, shownPath, writeFile } from './compile-command.js';
import { UsageError } from './errors.js';
import { haOf, rangeWarning } from './ha.js';
import { painter } from './paint.js';
import { withProjectsAt } from './path.js';
import { type Project, PROJECT_OPTIONS, projectOf } from './project.js';
import { ensureSchemas, schemaReference, yamlSchemaLine } from './schemas.js';
import { version as toolVersion } from './version.js';

/** What a release takes from outside: the day, and the build of the project as it is after the release. A test gives its own. */
export interface ReleaseSources {
    now(): Date;
    /** The fingerprint of the script of the project, built from its files as they are now; nothing when it does not build. */
    scriptAfter?(project: Project, invocation: Invocation): Promise<string | undefined>;
}

/**
 * The fingerprint of the script that the project gives as its files are, with the guard of released snippets as the
 * release has it. Nothing where the project does not build after the release for a reason of its own, which the
 * release names: a project with rolling upgrades whose first relevant release has no HA baseline yet.
 */
export async function fingerprintOfTheProject(project: Project, invocation: Invocation): Promise<string | undefined> {
    try {
        const compiled = await compiledOf(project, { ...invocation, environment: { ...invocation.environment, stderr: { write: () => true } as unknown as NodeJS.WriteStream } }, painter(project.color), false, 'error');
        return compiled ? fingerprintOf(writeScript(compiled.plan)) : undefined;
    } catch (error) {
        if (!(error instanceof UsageError)) {
            throw error;
        }
        return undefined;
    }
}

/**
 * `mig release <version>`: writes the file of the release, which lists the snippets that are new or changed with the
 * checksums of their parts, holds these snippets and the views, functions, procedures and triggers of `schema/`, and
 * has the fingerprint of the script of the release. It compiles the project and does not prove it; the proof is `mig test`, which the release
 * build runs before. The findings of the guard of released snippets are errors here.
 */
export function releaseCommand(databases: DatabaseProvider, sources: ReleaseSources = { now: () => new Date() }): Command {
    return {
        name: 'release',
        summary: 'Writes the file of a release: its new and changed snippets with the checksums of their parts.',
        usage: 'mig release <version>',
        options: [
            ...PROJECT_OPTIONS,
            { name: 'dry-run', description: 'Does every check and prints what would be written. Writes and changes no file.' },
            { name: HA_RELEVANT, description: 'With ha.enabled: instances of this release can be running when the next upgrade starts. On a release that has its file, changes the key.' },
            { name: NOT_HA_RELEVANT, description: 'With ha.enabled: no instance of this release runs when the next upgrade starts, such as a release for a test environment only.' },
            { name: AT, value: 'revision', description: 'On a release that has its file in the form before: adds the snippets and the views and functions of the release, read from this git revision.' },
        ],
        async run(invocation: Invocation) {
            const { args, environment, options } = invocation;
            if (args.length !== 1) {
                throw new UsageError(`give ${args.length === 0 ? 'the version of the release' : 'one version'}: mig release <version>.`);
            }
            const [version] = args;
            const refused = versionProblem(version);
            if (refused !== undefined) {
                throw new UsageError(refused);
            }
            const project = await projectOf(invocation, databases);
            const shown = (file: string) => shownPath(project.settings.folder, file);
            const file = path.join(project.releases, version + RELEASE_ENDING);
            const existing = fs.existsSync(project.releases) ? fs.readdirSync(project.releases).filter(name => name.endsWith(RELEASE_ENDING)).map(name => name.slice(0, -RELEASE_ENDING.length)) : [];
            const at = options.get(AT) as string | undefined;
            if (at !== undefined) {
                if (!existing.includes(version)) {
                    throw new UsageError(`--${AT} completes the file of a release that exists, and there is no ${shown(file)}. Without --${AT}, mig release writes the release of the working tree.`);
                }
                return await completed(version, at, file, shown(file), project, databases, invocation);
            }
            const ha = project.settings.get<boolean>('ha.enabled');
            const given = givenRelevance(options, ha);
            if (existing.includes(version) && given !== undefined) {
                environment.stdout.write(changeRelevance(file, shown(file), given));
                return EXIT.done;
            }
            if (existing.includes(version)) {
                throw new UsageError(`the release ${version} has its file already: ${shown(file)}. A release is written once.`);
            }
            const other = existing.find(each => each.toLowerCase() === version.toLowerCase());
            if (other !== undefined) {
                throw new UsageError(`the release ${version} differs from the release ${other} only in upper and lower case. Some file systems cannot hold both files.`);
            }
            if (ha && given === undefined && !environment.stdin?.isTTY) {
                throw new UsageError(`with ha.enabled a release says whether its instances can be running when the next upgrade starts. Give --${HA_RELEVANT} or --${NOT_HA_RELEVANT}.`);
            }
            const compiled = await compiledOf(project, invocation, painter(project.color), true, 'error');
            if (!compiled) {
                return EXIT.problem;
            }
            environment.stderr.write(rangeWarning(project, haOf(project)) ?? '');
            const haRelevant = ha ? given ?? await askRelevance(environment, version) : undefined;
            const snippets = guardSnippets(compiled.loaded.snippets);
            const listed = toRelease(snippets, readReleases(project.releases).set);
            const fingerprint = fingerprintOf(writeScript(compiled.plan))!;
            // With rolling upgrades the release keeps the digest of every view, function and procedure: a later upgrade
            // must leave each as it is while instances of this release run.
            const definitions = definitionsOfObjects(compiled.plan.objects);
            // The release keeps what it ships: its snippets as their files have them, and the views, functions, procedures
            // and triggers of schema/. A database of this release can be built again from the release files alone.
            const release: ReleaseFile = {
                release: version, date: dayOf(sources.now()), fingerprint, ...listed,
                ...(haRelevant === undefined ? {} : { haRelevant, definitions }),
                objects: releaseObjectsOf(compiled.plan.objects),
            };
            const migrations = project.folder('migrations');
            // The snippets that say why they changed: the release records the change, so the line has done its work.
            const changed = compiled.loaded.snippets.filter(each => guardSnippets([each]).some(snippet => listed.changed.has(snippet.uid)))
                .map(each => path.join(migrations, each.file));
            const dry = options.has('dry-run');
            if (!dry) {
                // As bytes: a file that is taken back is what it was, whatever it holds.
                const before = new Map(changed.map(each => [each, fs.readFileSync(each)]));
                // The release file first: a run that stops after it leaves a project that the guard still passes.
                writeFile(file, releaseText(project, file, release));
                for (const each of compiled.loaded.snippets) {
                    const snippetFile = path.join(migrations, each.file);
                    if (changed.includes(snippetFile)) {
                        fs.writeFileSync(snippetFile, withoutChanged(textOf(before.get(snippetFile)!, snippetFile), each.snippet));
                    }
                }
                // The script of a release is the script of its commit: what the project builds from the files as they are
                // now must be the script whose fingerprint the release has. A team that builds what it ships from the tag
                // would install another script otherwise, which the next release does not know.
                const after = await (sources.scriptAfter ?? fingerprintOfTheProject)(project, invocation);
                // A project that does not build now says why at its next command: only another script is a defect of the release.
                if (after !== undefined && after !== fingerprint) {
                    fs.rmSync(file);
                    before.forEach((bytes, each) => fs.writeFileSync(each, bytes));
                    environment.stderr.write(`mig release: the files of the release ${version} give another script than the release recorded: the release has ${fingerprint}, `
                        + `and the project builds ${after} now. Every file is as it was before. This is a defect of MIG-Ace. Please report it.\n`);
                    return EXIT.tool;
                }
            }
            const line = (entry: ReleasedSnippet) => `    ${entry.name}, ${count(entry.parts.size, 'part')}`;
            environment.stdout.write([
                `${dry ? 'would write' : 'wrote'} ${shown(file)}`,
                `  fingerprint ${fingerprint}`,
                `  builds on ${release.basedOn.length === 0 ? 'no release: this is the first one' : list(release.basedOn)}`,
                ...(release.snippets.size > 0 ? [`  ${count(release.snippets.size, 'new snippet')}`, ...[...release.snippets.values()].map(line)] : []),
                ...(release.changed.size > 0 ? [
                    `  ${count(release.changed.size, 'changed snippet')}`,
                    ...[...release.changed.values()].flatMap(entry => [line(entry), ...entry.reason.split('\n').map((text, index) => `      ${index === 0 ? 'reason: ' : '        '}${text}`)]),
                ] : []),
                ...(release.snippets.size + release.changed.size === 0 ? ['  no new or changed snippet'] : []),
                ...changed.map(each => `  ${dry ? 'would remove' : 'removed'} "changed:" from ${shown(each)}`),
                ...(haRelevant === true && project.settings.get<string | undefined>('ha.baseline') === undefined
                    ? [`  note: the project has no HA baseline yet. Set it with: mig ha-baseline ${version}`] : []),
                ...(dry ? ['Nothing was written.'] : []),
                '',
            ].join('\n'));
            return EXIT.done;
        },
    };
}

const AT = 'at';
const HA_RELEVANT = 'ha-relevant';
const NOT_HA_RELEVANT = 'not-ha-relevant';

/**
 * `mig release <version> --at <revision>`: completes a release file of the form before, which has checksums only.
 * The snippets and the views, functions, procedures and triggers are read from the project at the revision that the
 * user names; nothing looks for the revision. Every snippet must give the checksums that the file records, and every
 * view and function the digest, where the file has digests: only then the revision is the release, and the file is
 * written again with what it shipped. Nothing else of it changes.
 */
async function completed(version: string, at: string, file: string, shown: string, project: Project, databases: DatabaseProvider, invocation: Invocation): Promise<number> {
    const { stdout, stderr } = invocation.environment;
    const read = readReleaseFile(readText(file));
    if (!read.file) {
        throw new UsageError(`${shown} cannot be read: ${read.problems[0]?.message ?? 'it is no release file'}`);
    }
    const release = read.file;
    if (release.texts !== undefined) {
        stdout.write(`${shown} keeps its snippets and its views, functions, procedures and triggers already.\n`);
        return EXIT.done;
    }
    return await withProjectsAt([at], project, invocation, databases, async ([then]) => {
        // The project at the revision is history: the guard of released snippets is not asked.
        const compiled = await compiledOf(then.project, then.invocation, painter(project.color), false, 'off', then.revision.name);
        if (!compiled) {
            return EXIT.problem;
        }
        const snippets = new Map(guardSnippets(compiled.loaded.snippets).map(each => [each.uid, each]));
        const problems: string[] = [];
        const texts = new Map<string, string>();
        for (const [uid, record] of [...release.snippets, ...release.changed]) {
            const snippet = snippets.get(uid);
            const named = `${record.name} (${uid})`;
            const parts = new Map(snippet?.parts.map(part => [part.name, part.checksum]));
            const wrong = [...record.parts].find(([part, checksum]) => !parts.has(part) || !sameChecksum(checksum, parts.get(part)!))?.[0] ?? [...parts.keys()].find(part => !record.parts.has(part));
            if (!snippet) {
                problems.push(`the revision has no snippet ${named}, which ${shown} records`);
            } else if (snippet.name !== record.name) {
                problems.push(`the snippet ${named} has the name ${snippet.name} at the revision`);
            } else if (wrong !== undefined) {
                problems.push(`the snippet ${named} gives another checksum for the part "${wrong}" than ${shown} records`);
            } else {
                texts.set(uid, snippet.text!);
            }
        }
        const digests = new Map(compiled.plan.objects.map(object => [`${object.kind} ${object.identity}`, shortChecksum(object.checksum)]));
        for (const [name, digest] of release.definitions ?? []) {
            if (digests.get(name) !== digest) {
                problems.push(digests.has(name) ? `the ${name} has another definition than ${shown} records` : `the revision has no ${name}, which ${shown} records`);
            }
        }
        if (problems.length > 0) {
            stderr.write([`mig release: the revision ${then.revision.name} is not the release ${version}:`, ...problems.map(problem => `  ${problem}`),
                'Nothing was changed. Give the revision at which the release was made, such as its tag.', ''].join('\n'));
            return EXIT.problem;
        }
        const objects = releaseObjectsOf(compiled.plan.objects);
        const dry = invocation.options.has('dry-run');
        if (!dry) {
            writeFile(file, releaseText(project, file, { ...release, texts, objects }));
        }
        stdout.write([
            `${dry ? 'would complete' : 'completed'} ${shown} from ${then.revision.name} at ${then.revision.short}`,
            `  ${count(texts.size, 'snippet')}`,
            ...[...release.snippets, ...release.changed].map(([, record]) => `    ${record.name}, ${count(record.parts.size, 'part')}`),
            `  ${objects.length} view${objects.length === 1 ? '' : 's'}, function${objects.length === 1 ? '' : 's'}, procedure${objects.length === 1 ? '' : 's'} or trigger${objects.length === 1 ? '' : 's'}`,
            ...(dry ? ['Nothing was written.'] : []),
            '',
        ].join('\n'));
        return EXIT.done;
    });
}

/** What the two options say about the release, or nothing without them. They are for a project with rolling upgrades. */
function givenRelevance(options: Invocation['options'], ha: boolean): boolean | undefined {
    const relevant = options.has(HA_RELEVANT);
    const not = options.has(NOT_HA_RELEVANT);
    if (!relevant && !not) {
        return undefined;
    }
    if (!ha) {
        throw new UsageError(`--${relevant ? HA_RELEVANT : NOT_HA_RELEVANT} is for a project with ha.enabled: true in migace.yaml.`);
    }
    if (relevant && not) {
        throw new UsageError(`give one of --${HA_RELEVANT} and --${NOT_HA_RELEVANT}, not both.`);
    }
    return relevant;
}

async function askRelevance(environment: Environment, version: string): Promise<boolean> {
    const stdin = environment.stdin!;
    let answer = (await stdin.ask(`Can instances of the release ${version} be running when the next upgrade starts? (yes/no) `)).trim().toLowerCase();
    while (!['yes', 'y', 'no', 'n'].includes(answer)) {
        answer = (await stdin.ask('Answer yes or no. ')).trim().toLowerCase();
    }
    return answer.startsWith('y');
}

/** Changes the key `ha-relevant` of a release file that exists, and nothing else of it. Returns what the command says. */
export function changeRelevance(file: string, shown: string, relevant: boolean): string {
    const text = readText(file);
    const read = readReleaseFile(text);
    if (!read.file) {
        throw new UsageError(`${shown} cannot be read: ${read.problems[0]?.message ?? 'it is no release file'}`);
    }
    if (read.file.haRelevant === relevant) {
        return `${shown} has ha-relevant: ${relevant} already.\n`;
    }
    const line = `ha-relevant: ${relevant}`;
    // The key stands before the releases that this one builds on. A file from before has none yet.
    const changed = /^ha-relevant: .*$/m.test(text) ? text.replace(/^ha-relevant: .*$/m, line) : text.replace(/^based-on:/m, `${line}\nbased-on:`);
    writeFile(file, changed);
    return `changed ${shown}\n  ${line}\n`;
}

/** The day as the release file has it, on the calendar of this computer: `2026-03-20`. */
function dayOf(date: Date): string {
    const two = (number: number) => String(number).padStart(2, '0');
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

function list(names: string[]): string {
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/**
 * The text of a release file, with the line by which an editor finds its schema behind the line that says who wrote the
 * file. The schemas are written when the project lacks one.
 */
function releaseText(project: Project, file: string, release: ReleaseFile): string {
    const text = writeReleaseFile(release);
    const schema = schemaReference(project.settings.folder, path.dirname(file), 'release');
    if (schema === undefined) {
        return text;
    }
    ensureSchemas(project.settings.folder, toolVersion());
    const head = text.indexOf('\n') + 1;
    return `${text.slice(0, head)}${yamlSchemaLine(schema)}${text.slice(head)}`;
}
