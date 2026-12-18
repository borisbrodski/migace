import { describe, expect, test } from 'vitest';
import { withoutChanged } from '../../src/releases/project-guard.js';
import { createMigql } from '../support.js';

const { parse } = createMigql();

async function removed(text: string): Promise<string> {
    return withoutChanged(text, (await parse(text)).parseResult.value);
}

const HEAD = 'migration: 20260518-1000-order-status\nuid: 01JG1D5R8Y3B6F9J2L4N7Q0T3W\n';
const PARTS = '\nparts:\n  - link-status:\n      do: delete from orders   \n';

// M7.1-AC-19: `mig release` removes the line and changes nothing else, not even white space
describe('A snippet file without its "changed"', () => {
    test('has lost the line, and nothing else', async () => {
        expect(await removed(`${HEAD}changed: Old orders stay\n${PARTS}`)).toBe(`${HEAD}${PARTS}`);
    });

    test('has lost every line of a reason that is a block', async () => {
        expect(await removed(`${HEAD}changed: |\n  Old orders stay.\n\n  The others go.\n${PARTS}`)).toBe(`${HEAD}${PARTS}`);
    });

    test('keeps the comments and empty lines around the key', async () => {
        const before = `${HEAD}\n# why\n`;
        const after = `# then the parts\n${PARTS}`;

        expect(await removed(`${before}changed: Old orders stay   # for now\n${after}`)).toBe(`${before}${after}`);
    });

    test('keeps its ends of lines, also those of Windows', async () => {
        const windows = (text: string) => text.replace(/\n/g, '\r\n');

        expect(await removed(windows(`${HEAD}changed: Old orders stay\n${PARTS}`))).toBe(windows(`${HEAD}${PARTS}`));
        expect(await removed(windows(`${HEAD}changed: |\n  Old orders stay.\n  The others go.\n${PARTS}`))).toBe(windows(`${HEAD}${PARTS}`));
    });

    test('ends where the key was the last line, with or without an end of line', async () => {
        const start = `${HEAD}parts:\n  - link-status:\n      do: delete from orders\n`;

        expect(await removed(`${start}changed: Old orders stay\n`)).toBe(start);
        expect(await removed(`${start}changed: Old orders stay`)).toBe(start);
    });

    test('is the same file when it has no such key', async () => {
        expect(await removed(`${HEAD}${PARTS}`)).toBe(`${HEAD}${PARTS}`);
    });

    test('has lost a key that stood alone', async () => {
        expect(await removed(`${HEAD}changed:\n${PARTS}`)).toBe(`${HEAD}${PARTS}`);
        expect(await removed(`${HEAD}changed:   \n${PARTS}`)).toBe(`${HEAD}${PARTS}`);
    });
});
