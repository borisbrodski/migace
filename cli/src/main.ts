import { PGLITE } from '@openbrod/migace-postgresql';
import type { Command } from './command.js';
import { archiveCommand } from './archive-command.js';
import { baselineCommand } from './baseline-command.js';
import { compileCommand } from './compile-command.js';
import { configCommand } from './config-command.js';
import { haBaselineCommand } from './ha-baseline-command.js';
import { haCommand } from './ha-enable-command.js';
import { lsCommand } from './ls-command.js';
import { makeCommand } from './make-command.js';
import { releaseCommand } from './release-command.js';
import { run } from './runner.js';
import { schemasCommand } from './schemas-command.js';
import { testCommand } from './test-command.js';
import type { Environment } from './environment.js';

export type { Command, Invocation, Option } from './command.js';
export { EXIT } from './command.js';
export { notBuilt } from './runner.js';

export { processEnvironment } from './environment.js';

export const COMMANDS: Command[] = [
    compileCommand(PGLITE),
    configCommand(PGLITE),
    testCommand(PGLITE),
    baselineCommand(PGLITE),
    makeCommand(PGLITE),
    releaseCommand(PGLITE),
    archiveCommand(PGLITE),
    haBaselineCommand(PGLITE),
    haCommand(PGLITE),
    schemasCommand(PGLITE),
    lsCommand(),
];

/** Runs one command line. The result is the exit code. */
export function main(argv: string[], environment: Environment, commands: Command[] = COMMANDS): Promise<number> {
    return run(argv, environment, commands);
}
