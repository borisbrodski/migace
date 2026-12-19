import * as fs from 'node:fs';
import * as path from 'node:path';
import type { DatabaseProvider } from '@migace/core';
import { fingerprintOf, writeScript } from '@migace/postgresql';
import { guardSnippets, readReleases, RELEASE_ENDING, type ReleaseFile, slugOf, toRelease, versionProblem, withoutChanged, writeReleaseFile } from '@migace/migql';
import { type Command, EXIT, type Invocation } from './command.js';
import { compiledOf, count, shownPath, writeFile } from './compile-command.js';
import { UsageError } from './errors.js';
import { painter } from './paint.js';
import { PROJECT_OPTIONS, projectOf } from './project.js';

/** What a release takes from outside: the day. A test gives its own. */
export interface ReleaseSources {
    now(): Date;
}

/**
 * `mig release <version>`: writes the file of the release, which lists the snippets that are new or changed with the
 * checksums of their parts, and the fingerprint of the script of the release. It compiles the project and does not prove it; the proof is `mig test`, which the release
 * build runs before. The findings of the guard of released snippets are errors here.
 */
export function releaseCommand(databases: DatabaseProvider, sources: ReleaseSources = { now: () => new Date() }): Command {
    return {
        name: 'release',
        summary: 'Writes the file of a release: its new and changed snippets with the checksums of their parts.',
        usage: 'mig release <version>',
        options: [...PROJECT_OPTIONS, { name: 'dry-run', description: 'Does every check and prints what would be written. Writes and changes no file.' }],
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
            if (existing.includes(version)) {
                throw new UsageError(`the release ${version} has its file already: ${shown(file)}. A release is written once.`);
            }
            const other = existing.find(each => each.toLowerCase() === version.toLowerCase());
            if (other !== undefined) {
                throw new UsageError(`the release ${version} differs from the release ${other} only in upper and lower case. Some file systems cannot hold both files.`);
            }
            const compiled = await compiledOf(project, invocation, painter(project.color), true, 'error');
            if (!compiled) {
                return EXIT.problem;
            }
            const snippets = guardSnippets(compiled.loaded.snippets);
            const listed = toRelease(snippets, readReleases(project.releases).set);
            const fingerprint = fingerprintOf(writeScript(compiled.plan))!;
            const release: ReleaseFile = { release: version, date: dayOf(sources.now()), fingerprint, ...listed };
            const migrations = project.folder('migrations');
            // The snippets that say why they changed: the release records the change, so the line has done its work.
            const changed = compiled.loaded.snippets.filter(each => guardSnippets([each]).some(snippet => listed.changed.has(snippet.uid)))
                .map(each => path.join(migrations, each.file));
            const slugs = new Map(compiled.loaded.snippets.flatMap((each): Array<[string, string]> => {
                const [guarded] = guardSnippets([each]);
                const slug = slugOf(each.snippet);
                return guarded && slug ? [[guarded.uid, slug]] : [];
            }));
            const dry = options.has('dry-run');
            if (!dry) {
                // The release file first: a run that stops after it leaves a project that the guard still passes.
                writeFile(file, writeReleaseFile(release, slugs));
                for (const each of compiled.loaded.snippets) {
                    const snippetFile = path.join(migrations, each.file);
                    if (changed.includes(snippetFile)) {
                        const text = fs.readFileSync(snippetFile, 'utf8');
                        fs.writeFileSync(snippetFile, withoutChanged(text, each.snippet));
                    }
                }
            }
            const name = new Map(snippets.map(each => [each.uid, each.name]));
            const line = (uid: string, parts: Map<string, string>) => `    ${name.get(uid)}, ${count(parts.size, 'part')}`;
            environment.stdout.write([
                `${dry ? 'would write' : 'wrote'} ${shown(file)}`,
                `  fingerprint ${fingerprint}`,
                `  builds on ${release.basedOn.length === 0 ? 'no release: this is the first one' : list(release.basedOn)}`,
                ...(release.snippets.size > 0 ? [`  ${count(release.snippets.size, 'new snippet')}`, ...[...release.snippets].map(([uid, parts]) => line(uid, parts))] : []),
                ...(release.changed.size > 0 ? [
                    `  ${count(release.changed.size, 'changed snippet')}`,
                    ...[...release.changed].flatMap(([uid, entry]) => [line(uid, entry.parts), ...entry.reason.split('\n').map((text, index) => `      ${index === 0 ? 'reason: ' : '        '}${text}`)]),
                ] : []),
                ...(release.snippets.size + release.changed.size === 0 ? ['  no new or changed snippet'] : []),
                ...changed.map(each => `  ${dry ? 'would remove' : 'removed'} "changed:" from ${shown(each)}`),
                ...(dry ? ['Nothing was written.'] : []),
                '',
            ].join('\n'));
            return EXIT.done;
        },
    };
}

/** The day as the release file has it, on the calendar of this computer: `2026-03-20`. */
function dayOf(date: Date): string {
    const two = (number: number) => String(number).padStart(2, '0');
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

function list(names: string[]): string {
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
