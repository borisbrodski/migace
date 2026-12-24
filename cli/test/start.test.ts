import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test, vi } from 'vitest';
import { nodeProblem } from '../bin/node-version.mjs';
import { start } from '../src/start.js';

const VERSION = fs.readFileSync(fileURLToPath(new URL('../../version.txt', import.meta.url)), 'utf8').trim();

// M9.1-AC-08
describe('The start of the command', () => {
    test('answers --version itself, without loading the commands', async () => {
        const load = vi.fn();
        let written = '';

        const code = await start(['--version'], { load, write: text => { written += text; } });

        expect(code).toBe(0);
        expect(written).toBe(`${VERSION}\n`);
        expect(load).not.toHaveBeenCalled();
    });

    test('loads the commands for everything else, and gives their exit code', async () => {
        const seen: string[][] = [];
        const load = vi.fn(async () => ({ main: async (argv: string[]) => { seen.push(argv); return 7; }, processEnvironment: () => ({}) as never }));

        expect(await start(['compile', '--version'], { load, write: () => undefined })).toBe(7);
        expect(await start([], { load, write: () => undefined })).toBe(7);

        expect(seen).toEqual([['compile', '--version'], []]);
    });

    // M8.1-AC-13: an editor waits for the language server, so it starts without the other commands.
    test('loads the language server alone for mig ls, and the commands for everything else', async () => {
        const loaded: Array<string | undefined> = [];
        const load = vi.fn(async (command?: string) => {
            loaded.push(command);
            return { main: async () => 0, processEnvironment: () => ({}) as never };
        });

        await start(['ls', '--stdio'], { load, write: () => undefined });
        await start(['compile'], { load, write: () => undefined });
        await start([], { load, write: () => undefined });

        expect(loaded).toEqual(['ls', 'compile', undefined]);
    });

    test('mig ls of the package works without the other commands: it knows its own options, and says how an editor starts it', async () => {
        const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
        try {
            expect(await start(['ls'])).toBe(2);
            expect(await start(['ls', '--port', '7'])).toBe(2);
            expect(stderr.mock.calls.map(call => String(call[0]))).toEqual([
                'mig ls: the language server talks to an editor over its standard input and output. An editor starts it with: mig ls --stdio\n',
                'mig ls: there is no option "--port". The options of ls: --stdio, --clientProcessId, --help.\n',
            ]);
        } finally {
            stderr.mockRestore();
        }
    });

    test('with the commands of the package, mig --help lists them', async () => {
        const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
        try {
            expect(await start(['--help'])).toBe(0);
            expect(stdout.mock.calls.map(call => String(call[0])).join('')).toMatch(/^ {2}compile +Writes the migration script/m);
        } finally {
            stdout.mockRestore();
        }
    });
});

// M9.1-AC-07
describe('A Node that is too old', () => {
    test.each(['21.7.3', '20.11.1', '18.20.4', '12.22.0', '8.0.0'])('Node %s gets one sentence that names the version that MIG-Ace needs', version => {
        expect(nodeProblem(version)).toBe(`MIG-Ace needs Node 22 or newer. This is Node ${version}.`);
    });

    test.each(['22.0.0', '22.22.2', '24.15.0', '26.1.0', '100.0.0'])('Node %s is new enough', version => {
        expect(nodeProblem(version)).toBeUndefined();
    });

    test('the two files that an old Node has to read are written in the language that it knows', () => {
        for (const file of ['../bin/mig.mjs', '../bin/node-version.mjs']) {
            const code = fs.readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8').split('\n').filter(line => !line.trim().startsWith('//')).join('\n');

            expect(code, file).not.toMatch(/\?\.|\?\?|\bawait\b|\basync\b|=>|\bconst\b|\blet\b|`/);
        }
    });

    test('the command checks the Node before it loads anything else', () => {
        const bin = fs.readFileSync(fileURLToPath(new URL('../bin/mig.mjs', import.meta.url)), 'utf8');

        expect(bin.match(/^import .*$/gm)).toEqual(["import { nodeProblem } from './node-version.mjs';"]);
        expect(bin.indexOf('nodeProblem(process.versions.node)')).toBeLessThan(bin.indexOf("import('../out/start.js')"));
    });
});
