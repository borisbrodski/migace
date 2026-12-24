import { type Command, EXIT, type Invocation } from './command.js';
import { UsageError } from './errors.js';

/** Loads the language server and starts it. The code is loaded only here: no other command needs it. */
async function startLanguageServer(): Promise<void> {
    (await import('@openbrod/migace-migql/server')).startServer();
}

/** `mig ls`: the language server of MigQL. An editor starts it and talks to it; nobody types this command. */
export function lsCommand(start: () => Promise<void> = startLanguageServer): Command {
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
            await start();
            // The server ends the process itself when the editor says so.
            return EXIT.done;
        },
    };
}
