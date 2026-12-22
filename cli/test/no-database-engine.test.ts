import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { bookshopCopy, mig } from './support.js';

// In this file the database engine cannot be loaded: a command that loads it fails.
vi.mock('@electric-sql/pglite', () => {
    throw new Error('The database engine was loaded.');
});
vi.mock('@electric-sql/pglite-tools/pg_dump', () => {
    throw new Error('The dump tool of the database engine was loaded.');
});

// M9.1-AC-08, M7.4-AC-05
describe('A command that starts no database', () => {
    test('does not load the database engine: mig --version, mig --help, mig config, mig compile and mig release --dry-run', async () => {
        const folder = bookshopCopy();

        const version = await mig(['--version']);
        const help = await mig(['--help']);
        const config = await mig(['config'], { cwd: folder });
        const compiled = await mig(['compile'], { cwd: folder });
        const release = await mig(['release', '1.3.0', '--dry-run'], { cwd: folder });

        expect(version.code).toBe(0);
        expect(help.code).toBe(0);
        expect(config).toMatchObject({ code: 0, stderr: '' });
        expect(config.stdout).toMatch(/^MIG-Ace proves on PostgreSQL 18\.\d+ \(PGlite \d+\.\d+\.\d+\)\.$/m);
        expect(compiled.code).toBe(0);
        expect(fs.existsSync(path.join(folder, 'build/migace/migration-script-pg.sql'))).toBe(true);
        expect(release.code).toBe(0);
        expect(release.stdout).toContain('would write releases/1.3.0.yaml');
    });

    test('the test notices a command that does load it: mig test starts a database', async () => {
        const { code, stderr } = await mig(['test'], { cwd: bookshopCopy() });

        expect(code).toBe(3);
        // The test runner wraps the error of the module that could not be loaded.
        expect(stderr).toContain('mig test: an error of MIG-Ace itself.');
        expect(stderr).toMatch(/error when mocking a module/);
    });
});
