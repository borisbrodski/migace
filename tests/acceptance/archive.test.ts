import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { bookshopCopy, mig } from './support.js';

const TABLES = 'schema/101-generated.sql';

// M7.3-AC-14
describe('The archive, with mig run as a program in a copy of the bookshop', () => {
    test('a baseline of now, mig archive, a new snippet of mig make, and the proof', () => {
        const folder = bookshopCopy();
        const snippets = () => (fs.readdirSync(folder, { recursive: true }) as string[]).map(file => file.split(path.sep).join('/')).filter(file => file.endsWith('.migql.yaml')).sort();

        // The bookshop is released as it is: only a released snippet goes into the archive.
        expect(mig(['release', '1.3.0'], folder).code).toBe(0);
        // The baseline moves to now: every snippet of the bookshop is in it.
        expect(mig(['baseline', 'now'], folder).code).toBe(0);
        fs.rmSync(path.join(folder, 'baselines/1.0.0'), { recursive: true });
        const archived = mig(['archive'], folder);
        expect(archived.stderr).not.toContain(': error: ');
        expect(archived.code).toBe(0);
        expect(archived.stdout).toContain('moved 10 snippets, which the baseline now records as run\n');
        expect(snippets().every(file => /^archive\/2026\/2026\d{4}-\d{4}-/.test(file))).toBe(true);
        expect(snippets()).toHaveLength(10);

        // The work goes on: a new column, and mig make writes its snippet into migrations/.
        const tables = fs.readFileSync(path.join(folder, TABLES), 'utf8');
        fs.writeFileSync(path.join(folder, TABLES), tables.replace('  status_id   bigint        not null,', '  status_id   bigint        not null,\n  note        varchar(200),'));
        const made = mig(['make', '--batch'], folder);
        expect(made.stderr).not.toContain(': error: ');
        expect(made.code).toBe(0);
        const written = snippets().filter(file => file.startsWith('migrations/'));
        expect(written).toHaveLength(1);
        expect(fs.readFileSync(path.join(folder, written[0]), 'utf8')).toContain('note');

        const tested = mig(['test'], folder);
        expect(tested.stderr).not.toContain(': error: ');
        expect(tested.stdout).toMatch(/^now +migrated: 1 snippet, 1 part +ok$/m);
        expect(tested.stdout).toMatch(/^Proven with 1 baseline\.$/m);
        expect(tested.code).toBe(0);

        // The script has the new snippet only, and names the archived ones.
        const script = fs.readFileSync(path.join(folder, 'build/migace/migration-script-pg.sql'), 'utf8');
        expect(script.match(/^-- snippet /gm)).toHaveLength(1);
        expect(script).toContain('select pg_temp.migace_archived(');
        // The release files still watch the archived snippets.
        expect(mig(['release', '1.4.0', '--dry-run'], folder).stdout).toContain('  1 new snippet\n');
    });
});
