import * as fs from 'node:fs';
import * as path from 'node:path';
import type { DatabaseProvider } from '@openbrod/migace-core';
import { guardSnippets, readReleases } from '@openbrod/migace-migql';
import { type Command, EXIT, type Invocation } from './command.js';
import { compiledOf, count, shownPath } from './compile-command.js';
import { UsageError } from './errors.js';
import { painter } from './paint.js';
import type { UnsettledSign } from '@openbrod/migace-migql';
import { startOf } from './path.js';
import { PROJECT_OPTIONS, projectOf } from './project.js';
import { ACCEPT_UNSETTLED, signsOf, unsettledNote, unsettledStop } from './settled.js';
import { ledgerSnippets, Proof, RUN_STATES } from './test-command.js';

/**
 * `mig archive`: moves the snippets that no database can still need out of `migrations/`, into the archive folder,
 * sorted by the year of their time stamp. Which snippets are old is not chosen by hand: they are the snippets that
 * the ledger of the baseline records as run. The baseline stands at the oldest version in production, so every
 * database has run them. An archived snippet is still read, and it is no longer in the script.
 */
export function archiveCommand(databases: DatabaseProvider): Command {
    return {
        name: 'archive',
        summary: 'Moves the snippets that the baseline records as run into the archive; the script leaves them out.',
        usage: 'mig archive',
        options: [
            ...PROJECT_OPTIONS,
            { name: 'from', value: 'baseline', description: 'The baseline that says which snippets are old, where the project has several.' },
            { name: 'dry-run', description: 'Prints the snippets that would be moved, and the signs that the baseline is not at a settled state. Moves nothing.' },
            ACCEPT_UNSETTLED,
        ],
        async run(invocation: Invocation) {
            if (invocation.args.length > 0) {
                throw new UsageError('the command takes no argument: the baseline says which snippets are old. The options: --from <baseline>, --dry-run, --accept-unsettled.');
            }
            const project = await projectOf(invocation, databases);
            const baseline = startOf(project, invocation.options.get('from') as string | undefined,
                'there is no baseline. The snippets that the baseline records as run are the ones to archive; mig baseline makes one.');
            const paint = painter(project.color);
            const compiled = await compiledOf(project, invocation, paint);
            if (!compiled) {
                return EXIT.problem;
            }
            const database = await databases.create();
            let ran: Set<string>;
            let signs: UnsettledSign[];
            try {
                if (!await new Proof(project, databases, invocation, paint, undefined).load(database, baseline)) {
                    return EXIT.problem;
                }
                ran = new Set((await ledgerSnippets(database, project.settings.get('postgresql.schema'), project.settings.get('ledger.prefix')))
                    .filter(each => RUN_STATES.includes(each.state)).map(each => each.uid));
                signs = await signsOf(project, database);
            } finally {
                await database.close();
            }
            const dry = invocation.options.has('dry-run');
            // The snippets that leave the script are those of the baseline: a baseline in the middle of a series of corrections is the wrong line.
            if (signs.length > 0 && !dry && !invocation.options.has(ACCEPT_UNSETTLED.name)) {
                invocation.environment.stderr.write(unsettledStop(baseline.name, signs));
                return EXIT.problem;
            }
            const migrations = project.folder('migrations');
            // In a project with releases only a released snippet goes into the archive. A project without release files has no such rule.
            const released = new Set(readReleases(project.releases).set.uids());
            const recorded = compiled.loaded.snippets.filter(each => !each.archived).flatMap(each => {
                const [snippet] = guardSnippets([each]);
                const year = /^\d{4}/.exec(snippet?.name ?? '')?.[0];
                const from = path.join(migrations, each.file);
                return snippet && year && ran.has(snippet.uid)
                    ? [{ from, to: path.join(project.archive, year, path.basename(from)), unreleased: released.size > 0 && !released.has(snippet.uid) }] : [];
            });
            const moves = recorded.filter(each => !each.unreleased);
            const left = recorded.filter(each => each.unreleased);
            const { stdout } = invocation.environment;
            const shown = (file: string) => shownPath(project.settings.folder, file);
            const taken = moves.find(each => fs.existsSync(each.to));
            if (taken) {
                throw new UsageError(`${shown(taken.to)} exists already. Nothing was moved.`);
            }
            if (!dry) {
                for (const each of moves) {
                    fs.mkdirSync(path.dirname(each.to), { recursive: true });
                    fs.renameSync(each.from, each.to);
                }
            }
            stdout.write([
                '',
                ...unsettledNote(baseline.name, signs),
                ...(moves.length === 0 ? [] : [
                    `${dry ? 'would move' : 'moved'} ${count(moves.length, 'snippet')}, which the baseline ${baseline.name} records as run`,
                    ...moves.map(each => `  ${shown(each.from)} -> ${shown(each.to)}`),
                ]),
                ...(left.length === 0 ? [] : [
                    `${dry ? 'would leave' : 'left'} ${count(left.length, 'snippet')}, which the baseline ${baseline.name} records as run and no release lists`,
                    ...left.map(each => `  ${shown(each.from)}`),
                ]),
                ...(moves.length > 0 ? (dry ? ['Nothing was moved.'] : [])
                    : [left.length > 0 ? 'No snippet to move.' : `No snippet to move: the baseline ${baseline.name} records none of the snippets of ${project.settings.get<string>('migrations')}/.`]),
                '',
            ].join('\n'));
            return EXIT.done;
        },
    };
}
