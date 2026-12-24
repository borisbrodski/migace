import type { Environment } from './environment.js';
import { lsCommand } from './ls-command.js';
import { run } from './runner.js';

export { processEnvironment } from './environment.js';

/**
 * Runs a command line of `mig ls` with that command alone. An editor waits for the language server, so the start
 * loads this in place of all the commands, which bring the generators and the parser of PostgreSQL with them.
 */
export function main(argv: string[], environment: Environment): Promise<number> {
    return run(argv, environment, [lsCommand()]);
}
