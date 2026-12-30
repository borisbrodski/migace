import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { bookshopCopy, cleanEnvironment, interrupted, mig, ROOT, temporaryFolder } from './support.js';

const SCRIPT = 'build/migace/migration-script-pg.sql';
const EXPECTED = path.join(ROOT, 'tests/acceptance/expected/bookshop-migration-script-pg.sql');

// M5.1-AC-35
describe('mig, run as a program', () => {
    test('without a command lists the commands; a wrong command ends with exit code 2', () => {
        const folder = temporaryFolder();

        expect(mig([], folder)).toMatchObject({ code: 0, stdout: expect.stringMatching(/^ {2}compile +\S/m) });
        expect(mig(['--version'], folder)).toMatchObject({ code: 0, stdout: fs.readFileSync(path.join(ROOT, 'version.txt'), 'utf8') });
        expect(mig(['comple'], folder)).toMatchObject({ code: 2, stdout: '' });
        expect(mig(['config'], folder)).toMatchObject({ code: 2, stderr: expect.stringMatching(/^mig config: there is no migace\.yaml/) });
    });
});

// M5.1-AC-34, M5.1-AC-35
describe('mig in a copy of the bookshop', () => {
    test('mig config shows the settings and the PostgreSQL in which the tool works', () => {
        const run = mig(['config'], bookshopCopy());

        expect(run.code).toBe(0);
        expect(run.stdout).toMatch(/^dialects +postgresql +migace\.yaml$/m);
        expect(run.stdout).toMatch(/^MIG-Ace proves on PostgreSQL 18\.\d+ \(PGlite \d+\.\d+\.\d+\)\.$/m);
    });

    // M5.1-AC-32
    test('mig compile writes the committed expected script, byte for byte but for the lines about its build, on every system', () => {
        const folder = bookshopCopy();

        const run = mig(['compile'], folder);

        expect(run.stderr).not.toContain(': error: ');
        expect(run.code).toBe(0);
        // Without the lines in which the script says when and from what it was built: they differ from build to build, and the fingerprint leaves them out.
        const written = fs.readFileSync(path.join(folder, SCRIPT), 'utf8');
        const script = written.split('\n').filter(line => !/^-- @migace (release|revision|built|migace|releases) /.test(line)).join('\n');
        if (process.env.ACCEPTANCE_UPDATE === 'yes') {
            fs.writeFileSync(EXPECTED, script);
        }
        expect(script).toBe(fs.readFileSync(EXPECTED, 'utf8'));
        // M7.24-AC-09: the bookshop has a snippet that no release has, so its script comes after its newest release.
        expect(written).toMatch(/\n-- @migace fingerprint s1:[0-9a-f]{64}\n-- @migace release after 1\.2\.1\n-- @migace built \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\n-- @migace migace \S+\n-- @migace releases 1\.1\.0 s1:/);
    });

    // M7.4-AC-03
    test('mig compile gives the fingerprint that the committed expected script carries, on every system', () => {
        const folder = bookshopCopy();

        const run = mig(['compile'], folder);

        const carried = /^-- @migace fingerprint (s1:[0-9a-f]{64})$/m.exec(fs.readFileSync(EXPECTED, 'utf8'))?.[1];
        expect(carried).toBeDefined();
        expect(JSON.parse(fs.readFileSync(path.join(folder, 'build/migace/migration-script-pg.json'), 'utf8')))
            .toEqual({ $schema: '../../.migace/schemas/fingerprint.schema.json', fingerprint: carried, built: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/),
                script: 'migration-script-pg.sql', 'ledger-prefix': 'mig_', format: 3 });
        expect(run.stdout).toContain(`\n  fingerprint ${carried}\n`);
    });

    // M5.1-AC-24
    test('leaves nothing behind: no file outside the script, nothing in the folder of temporary files, also after Ctrl+C', async () => {
        const folder = bookshopCopy();
        const env = cleanEnvironment();
        const before = fs.readdirSync(folder, { recursive: true }).sort();

        expect(mig(['compile'], folder, env).code).toBe(0);
        // Stopped while it starts its database, or later: in no case does anything stay.
        await interrupted(['compile'], folder, env, 300);

        expect(fs.readdirSync(env.TMPDIR)).toEqual([]);
        expect(fs.readdirSync(folder, { recursive: true }).filter(file => !String(file).startsWith('build')).sort()).toEqual(before);
    });
});
