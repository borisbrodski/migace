import * as fs from 'node:fs';
import { PGLITE } from '@migace/postgresql';
import { type Command, EXIT, type Option } from './command.js';
import { compileCommand } from './compile-command.js';
import { configCommand } from './config-command.js';
import type { Environment } from './environment.js';
import { UsageError } from './errors.js';

export type { Command, Invocation, Option } from './command.js';
export { EXIT } from './command.js';

export { processEnvironment } from './environment.js';

const HELP: Option = { name: 'help', description: 'Shows what the command does and its options.' };

const notBuilt = (name: string, summary: string): Command => ({
    name, summary, usage: `mig ${name}`, options: [], notBuilt: true,
    run: () => {
        throw new UsageError('this command is not built yet.');
    },
});

export const COMMANDS: Command[] = [
    compileCommand(PGLITE),
    configCommand(PGLITE),
    notBuilt('test', 'Proves the migrations of the project: baselines, migration, comparison, install.'),
    notBuilt('baseline', 'Makes a baseline: a dump of the schema of now, with its ledger and test rows.'),
    notBuilt('make', 'Writes a snippet from the difference between the schema files and the migrations.'),
    notBuilt('release', 'Freezes the snippets of a release.'),
    notBuilt('archive', 'Moves the snippets of old releases out of the way.'),
    notBuilt('ls', 'Lists the snippets and their state.'),
];

/** Runs one command line. The result is the exit code. */
export async function main(argv: string[], environment: Environment, commands: Command[] = COMMANDS): Promise<number> {
    const [first, ...rest] = argv;
    if (first === undefined || first === '--help') {
        environment.stdout.write(overview(commands));
        return EXIT.done;
    }
    if (first === '--version') {
        environment.stdout.write(`${version()}\n`);
        return EXIT.done;
    }
    const command = commands.find(each => each.name === first);
    if (!command) {
        environment.stderr.write(`mig: there is no command "${first}". The commands: ${commands.map(each => each.name).join(', ')}.\n`);
        return EXIT.usage;
    }
    try {
        const { options, args } = parse(command, rest);
        if (options.has('help')) {
            environment.stdout.write(help(command));
            return EXIT.done;
        }
        return await command.run({ environment, options, args });
    } catch (error) {
        return failed(command, error, environment);
    }
}

function failed(command: Command, error: unknown, environment: Environment): number {
    if (error instanceof UsageError) {
        environment.stderr.write(`mig ${command.name}: ${error.message}\n`);
        return EXIT.usage;
    }
    const trace = error instanceof Error ? error.stack ?? `${error.name}: ${error.message}` : String(error);
    environment.stderr.write(`mig ${command.name}: an error of MIG-Ace itself. Please report it.\n${trace}\n`);
    return EXIT.tool;
}

/** The options and the other arguments of a command line, `--name value` or `--name=value`. */
function parse(command: Command, argv: string[]): { options: Map<string, string | true>, args: string[] } {
    const known = [...command.options, HELP];
    const options = new Map<string, string | true>();
    const args: string[] = [];
    for (let index = 0; index < argv.length; index++) {
        const arg = argv[index];
        if (!arg.startsWith('--')) {
            args.push(arg);
            continue;
        }
        const [written, attached] = arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg, undefined];
        const option = known.find(each => `--${each.name}` === written);
        if (!option) {
            throw new UsageError(`there is no option "${written}". The options of ${command.name}: ${known.map(each => `--${each.name}`).join(', ')}.`);
        }
        if (!option.value) {
            options.set(option.name, true);
            continue;
        }
        const value = attached ?? argv[++index];
        if (value === undefined || (attached === undefined && value.startsWith('--'))) {
            throw new UsageError(`the option "${written}" needs a value: ${written} <${option.value}>.`);
        }
        options.set(option.name, value);
    }
    return { options, args };
}

function overview(commands: Command[]): string {
    const width = Math.max(...commands.map(command => command.name.length));
    return [
        'mig: provable schema migrations for PostgreSQL and Hibernate.',
        '',
        'Usage: mig <command> [options]',
        '',
        'Commands:',
        ...commands.map(command => `  ${command.name.padEnd(width)}  ${command.summary}${command.notBuilt ? ' Not built yet.' : ''}`),
        '',
        'Options:',
        '  --help     Shows this text, or with a command what the command does.',
        '  --version  Shows the version of MIG-Ace.',
        '',
    ].join('\n');
}

function help(command: Command): string {
    const options = [...command.options, HELP];
    const written = options.map(option => `--${option.name}${option.value ? ` <${option.value}>` : ''}`);
    const width = Math.max(...written.map(text => text.length));
    return [
        `Usage: ${command.usage} [options]`,
        '',
        command.summary + (command.notBuilt ? ' Not built yet.' : ''),
        '',
        'Options:',
        ...options.map((option, index) => `  ${written[index].padEnd(width)}  ${option.description}`),
        '',
    ].join('\n');
}

function version(): string {
    return (JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
}
