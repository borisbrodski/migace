import * as fs from 'node:fs';
import * as path from 'node:path';
import type { DatabaseProvider } from '@migace/core';
import { guardSnippets } from '@migace/migql';
import { type Command, EXIT, type Invocation } from './command.js';
import { compiledOf, count, shownPath } from './compile-command.js';
import { UsageError } from './errors.js';
import { painter } from './paint.js';
import { startOf } from './path.js';
import { PROJECT_OPTIONS, projectOf } from './project.js';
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
            { name: 'dry-run', description: 'Prints the snippets that would be moved. Moves nothing.' },
        ],
        async run(invocation: Invocation) {
            if (invocation.args.length > 0) {
                throw new UsageError('the command takes no argument: the baseline says which snippets are old. The options: --from <baseline>, --dry-run.');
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
            try {
                if (!await new Proof(project, databases, invocation, paint, undefined).load(database, baseline)) {
                    return EXIT.problem;
                }
                ran = new Set((await ledgerSnippets(database, project.settings.get('postgresql.schema'), project.settings.get('ledger.prefix')))
                    .filter(each => RUN_STATES.includes(each.state)).map(each => each.uid));
            } finally {
                await database.close();
            }
            const migrations = project.folder('migrations');
            const moves = compiled.loaded.snippets.filter(each => !each.archived).flatMap(each => {
                const [snippet] = guardSnippets([each]);
                const year = /^\d{4}/.exec(snippet?.name ?? '')?.[0];
                const from = path.join(migrations, each.file);
                return snippet && year && ran.has(snippet.uid) ? [{ from, to: path.join(project.archive, year, path.basename(from)) }] : [];
            });
            const { stdout } = invocation.environment;
            const shown = (file: string) => shownPath(project.settings.folder, file);
            if (moves.length === 0) {
                stdout.write(`\nNo snippet to move: the baseline ${baseline.name} records none of the snippets of ${project.settings.get<string>('migrations')}/.\n`);
                return EXIT.done;
            }
            const taken = moves.find(each => fs.existsSync(each.to));
            if (taken) {
                throw new UsageError(`${shown(taken.to)} exists already. Nothing was moved.`);
            }
            const dry = invocation.options.has('dry-run');
            if (!dry) {
                for (const each of moves) {
                    fs.mkdirSync(path.dirname(each.to), { recursive: true });
                    fs.renameSync(each.from, each.to);
                }
            }
            stdout.write([
                '',
                `${dry ? 'would move' : 'moved'} ${count(moves.length, 'snippet')}, which the baseline ${baseline.name} records as run`,
                ...moves.map(each => `  ${shown(each.from)} -> ${shown(each.to)}`),
                ...(dry ? ['Nothing was moved.'] : []),
                '',
            ].join('\n'));
            return EXIT.done;
        },
    };
}
