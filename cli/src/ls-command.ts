import type { DatabaseProvider } from '@openbrod/migace-core';
import { type Command, EXIT, type Invocation } from './command.js';
import type { Environment } from './environment.js';
import { UsageError } from './errors.js';

/** How long the server is left alone after it has read its project, before the findings of the project are loaded. */
const PAUSE_BEFORE_THE_FINDINGS = 250;

/**
 * Loads the language server and starts it. The server talks over the standard input and output of the process unless
 * it is given two streams. It answers as soon as it is started. What only the plan of a project finds needs the
 * generators and the parser of PostgreSQL. Loading them keeps the process busy, so it waits until the server has read
 * its project and has had a moment for the first questions of the editor; a file that is open by then is compiled at
 * once. The names of tables and columns come with them: they need the generators too, and a database, which starts when
 * a snippet is open, in a thread of its own. `databases` is for a test; the program loads its own.
 */
export async function startLanguageServer(environment: Environment, input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream, databases?: DatabaseProvider): Promise<void> {
    const { startServer, whenReady } = await import('@openbrod/migace-migql/server');
    const server = startServer(input, output);
    void whenReady(server)
        .then(() => new Promise(resolve => setTimeout(resolve, PAUSE_BEFORE_THE_FINDINGS)))
        .then(() => Promise.all([import('./ls-findings.js'), import('./ls-names.js'), import('@openbrod/migace-postgresql')]))
        .then(([{ ProjectsOfAnEditor, showProjectFindings }, { NamesOfAnEditor, showNames }, { PGLITE, workerDatabases }]) => {
            const projects = new ProjectsOfAnEditor(databases ?? PGLITE, environment);
            // The names first: they read the project for a moment and then work in the thread of their database, while
            // the findings of mig compile are worked out in this one. In the other order the names wait for the whole compile.
            // The database has a thread of its own because in this one it would keep the server from answering while it starts.
            showNames(server, new NamesOfAnEditor(databases ?? workerDatabases(), projects));
            showProjectFindings(server, projects);
        })
        .catch((error: unknown) => server.shared.lsp.Connection?.console.error(`MIG-Ace could not load the findings of mig compile: ${error instanceof Error ? error.stack ?? error.message : String(error)}`));
}

/** `mig ls`: the language server of MigQL. An editor starts it and talks to it; nobody types this command. */
export function lsCommand(start: (environment: Environment) => Promise<void> = startLanguageServer): Command {
    return {
        name: 'ls',
        summary: 'Starts the language server of MigQL for an editor.',
        usage: 'mig ls --stdio',
        options: [
            { name: 'stdio', description: 'Talks to the editor over the standard input and output. The only way there is.' },
            // The library of the language server reads it from the command line itself.
            { name: 'clientProcessId', value: 'pid', description: 'The process of the editor. The server ends when that process is gone. VS Code gives it.' },
        ],
        async run(invocation: Invocation) {
            if (!invocation.options.has('stdio')) {
                throw new UsageError('the language server talks to an editor over its standard input and output. An editor starts it with: mig ls --stdio');
            }
            await start(invocation.environment);
            // The server ends the process itself when the editor says so.
            return EXIT.done;
        },
    };
}
