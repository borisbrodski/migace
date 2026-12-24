import type { Environment } from './environment.js';
import { version } from './version.js';

/** The commands, as `main.ts` has them. They are loaded only when a command line needs them. */
interface Commands {
    main(argv: string[], environment: Environment): Promise<number>;
    processEnvironment(): Environment;
}

/** What the start takes from outside. A test gives its own. */
export interface StartSources {
    /** Loads what a command line needs, by its first word: the language server alone for `ls`, the commands for everything else. */
    load(command?: string): Promise<Commands>;
    write(text: string): void;
}

const SOURCES: StartSources = { load: command => (command === 'ls' ? import('./ls-main.js') : import('./main.js')), write: text => process.stdout.write(text) };

/**
 * Runs one command line of the program and gives its exit code. `mig --version` is answered here, without loading
 * the commands: a pipeline asks for the version often, and the commands bring the parser and the generators with them.
 */
export async function start(argv: string[], sources: StartSources = SOURCES): Promise<number> {
    if (argv.length === 1 && argv[0] === '--version') {
        sources.write(`${version()}\n`);
        return 0;
    }
    const { main, processEnvironment } = await sources.load(argv[0]);
    return main(argv, processEnvironment());
}
