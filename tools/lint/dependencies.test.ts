import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const lock = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../package-lock.json', import.meta.url)), 'utf8')) as { packages: Record<string, unknown> };

// M4.4-AC-29
describe('The dependencies', () => {
    test('contain no binaries of PostgreSQL', () => {
        expect(Object.keys(lock.packages).filter(name => /embedded-postgres|postgresql-binar/.test(name))).toEqual([]);
    });
});
