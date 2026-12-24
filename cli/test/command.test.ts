import { PGLITE } from '@openbrod/migace-postgresql';
import { describe, expect, test } from 'vitest';
import { lsCommand } from '../src/ls-command.js';
import { COMMANDS, type Command, notBuilt } from '../src/main.js';
import { mig } from './support.js';

const NAMES = ['compile', 'config', 'test', 'baseline', 'make', 'release', 'archive', 'ha-baseline', 'schemas', 'ls'];

// M5.1-AC-02
describe('mig without a command and mig --help', () => {
    test.each([[[]], [['--help']]])('list the commands with one line each: %j', async args => {
        const { code, stdout, stderr } = await mig(args);

        expect(code).toBe(0);
        expect(stderr).toBe('');
        for (const name of NAMES) {
            expect(stdout).toMatch(new RegExp(`^  ${name} +\\S.*$`, 'm'));
        }
        expect(stdout).toMatch(/^Usage: mig <command> \[options\]$/m);
    });

    test('mig <command> --help describes the command and its options', async () => {
        const { code, stdout } = await mig(['compile', '--help']);

        expect(code).toBe(0);
        expect(stdout).toMatch(/^Usage: mig compile \[options\]$/m);
        expect(stdout).toMatch(/^ {2}--output <file> +\S/m);
        expect(stdout).toMatch(/^ {2}--project <folder> +\S/m);
    });

    test('mig --version prints the version of the package', async () => {
        expect(await mig(['--version'])).toEqual({ code: 0, stdout: expect.stringMatching(/^\d+\.\d+\.\d+(-dev)?\n$/), stderr: '' });
    });
});

// M5.1-AC-03
describe('A command or an option that does not exist', () => {
    test('ends with exit code 2, names the command and lists the commands', async () => {
        const { code, stdout, stderr } = await mig(['compiel']);

        expect(code).toBe(2);
        expect(stdout).toBe('');
        expect(stderr).toBe(`mig: there is no command "compiel". The commands: ${NAMES.join(', ')}.\n`);
    });

    test('ends with exit code 2, names the option and lists the options of the command', async () => {
        const { code, stderr } = await mig(['config', '--frob']);

        expect(code).toBe(2);
        expect(stderr).toBe('mig config: there is no option "--frob". The options of config: --project, --color, --help.\n');
    });

    test('an option without its value is an error of the same kind', async () => {
        const { code, stderr } = await mig(['compile', '--output']);

        expect(code).toBe(2);
        expect(stderr).toBe('mig compile: the option "--output" needs a value: --output <file>.\n');
    });
});

// M5.1-AC-04
describe('A command that is not built yet', () => {
    const commands = [...COMMANDS, notBuilt('later', 'Does what the manual promises.')];

    test('is listed as such, ends with exit code 2 and says so', async () => {
        const name = 'later';
        const { code, stdout, stderr } = await mig([name], { commands });
        expect((await mig([], { commands })).stdout).toMatch(/^ {2}later +Does what the manual promises\. Not built yet\.$/m);

        expect(code).toBe(2);
        expect(stdout).toBe('');
        expect(stderr).toBe(`mig ${name}: this command is not built yet.\n`);
    });
});

// M5.1-AC-05, M5.1-AC-06
describe('An error of the tool itself', () => {
    test('shows its stack trace on standard error and ends with exit code 3', async () => {
        const broken: Command = {
            name: 'broken', summary: 'Fails.', usage: 'mig broken', options: [],
            run: () => {
                throw new TypeError('a value is missing');
            },
        };

        const { code, stdout, stderr } = await mig(['broken'], { commands: [...COMMANDS, broken] });

        expect(code).toBe(3);
        expect(stdout).toBe('');
        expect(stderr).toMatch(/^mig broken: an error of MIG-Ace itself\. Please report it\.\nTypeError: a value is missing\n {4}at /);
    });
});

describe('The environment of the program', () => {
    test('is the one of this process', async () => {
        const { processEnvironment } = await import('../src/environment.js');

        const environment = processEnvironment();

        expect(environment).toMatchObject({ cwd: process.cwd(), env: process.env, platform: process.platform });
        environment.stdout.write('');
        environment.stderr.write('');
        expect(typeof environment.stdout.write).toBe('function');
    });
});

// M8.1-AC-06
describe('mig ls', () => {
    test('with --stdio starts the language server once, and leaves the end of the process to it', async () => {
        let started = 0;
        const commands = [lsCommand(PGLITE, () => { started++; return Promise.resolve(); })];

        expect(await mig(['ls', '--stdio'], { commands })).toEqual({ code: 0, stdout: '', stderr: '' });
        expect(started).toBe(1);
        // VS Code names its own process to every language server it starts.
        expect(await mig(['ls', '--stdio', '--clientProcessId=4711'], { commands })).toEqual({ code: 0, stdout: '', stderr: '' });
        expect(started).toBe(2);
        started = 1;
        expect((await mig(['ls'], { commands })).code).toBe(2);
        expect(started).toBe(1);
    });

    test('without --stdio says how an editor starts the language server, and ends with exit code 2', async () => {
        expect(await mig(['ls'])).toEqual({
            code: 2, stdout: '',
            stderr: 'mig ls: the language server talks to an editor over its standard input and output. An editor starts it with: mig ls --stdio\n',
        });
    });
});
