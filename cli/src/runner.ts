import { type Command, EXIT, type Option } from './command.js';
import type { Environment } from './environment.js';
import { UsageError } from './errors.js';
import { version } from './version.js';

const HELP: Option = { name: 'help', description: 'Shows what the command does and its options.' };

/** A command that the website describes and that is not built yet: it is listed, and says so when it is called. */
export const notBuilt = (name: string, summary: string): Command => ({
    name, summary, usage: `mig ${name}`, options: [], notBuilt: true,
    run: () => {
        throw new UsageError('this command is not built yet.');
    },
});

/** Runs one command line with the commands that are given. The result is the exit code. */
export async function run(argv: string[], environment: Environment, commands: Command[]): Promise<number> {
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
    // A file that is not UTF-8, or that the system does not let the tool read, is a matter of the project, as a wrong setting is: the message says which file and what to do.
    // By its name: the start of a command loads nothing that it does not need, and this error is of the reader of files.
    if (error instanceof UsageError || (error instanceof Error && (error.name === 'NotUtf8' || error.name === 'FileNotRead'))) {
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
