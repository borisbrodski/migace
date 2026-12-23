import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { bookshopCopy, mig } from './support.js';

const STATUS = 'migrations/20260518-1000-order-status.migql.yaml';
const edit = (folder: string, change: (text: string) => string) => fs.writeFileSync(path.join(folder, STATUS), change(fs.readFileSync(path.join(folder, STATUS), 'utf8')));
const GUARD = /^migrations\/20260518-1000-order-status\.migql\.yaml:32:5: (warning|error): The part "link-status" of the released snippet 20260518-1000-order-status \(01JG1D5R8Y3B6F9J2L4N7Q0T3W\) differs from what release 1\.2\.1 shipped\. /m;

// M7.1-AC-28
describe('The guard of released snippets, with mig run as a program in a copy of the bookshop', () => {
    test('sees an edit of a released snippet: a warning in mig compile, an error in mig test and in mig release', () => {
        const folder = bookshopCopy();
        edit(folder, text => text.replace('where o.status_id is null', 'where o.status_id is null and o.id > 0'));

        const compiled = mig(['compile'], folder);
        const tested = mig(['test'], folder);
        const released = mig(['release', '1.3.0'], folder);

        expect(compiled.code).toBe(0);
        expect(GUARD.exec(compiled.stderr)?.[1]).toBe('warning');
        expect(tested).toMatchObject({ code: 1, stdout: '' });
        expect(GUARD.exec(tested.stderr)?.[1]).toBe('error');
        expect(released).toMatchObject({ code: 1, stdout: '' });
        expect(GUARD.exec(released.stderr)?.[1]).toBe('error');
        expect(fs.existsSync(path.join(folder, 'releases/1.3.0.yaml'))).toBe(false);
    });

    test('passes the edit once the snippet says why it changed, and the release records it', () => {
        const folder = bookshopCopy();
        edit(folder, text => text.replace('where o.status_id is null', 'where o.status_id is null and o.id > 0').replace(/^(uid: .*\n)/m, '$1changed: Orders without an id never existed\n'));

        const dry = mig(['release', '1.3.0', '--dry-run'], folder);
        const released = mig(['release', '1.3.0'], folder);

        expect(dry.code).toBe(0);
        expect(dry.stdout).toContain(`  would remove "changed:" from ${STATUS}\nNothing was written.\n`);
        expect(released.code).toBe(0);
        expect(fs.readFileSync(path.join(folder, 'releases/1.3.0.yaml'), 'utf8')).toMatch(/\nbased-on: \[ 1\.2\.1 \]\nchecksums:\n {2}\S+: \{ name: 20260907-1000-customer-email, parts: \{ .* \} \}\nchanged:\n {2}01JG1D5R8Y3B6F9J2L4N7Q0T3W:\n {4}name: 20260518-1000-order-status\n {4}parts: \{ .* \}\n {4}reason: Orders without an id never existed\ndigests:\n(?: {2}.+: t1:[0-9a-f]{12}\n)+objects:\n/);
        // M7.11-AC-01: the release keeps the two snippets themselves, the changed one in its new text and without the line of the reason.
        const kept = fs.readFileSync(path.join(folder, 'releases/1.3.0.yaml'), 'utf8').split('\nsnippets:\n')[1];
        expect(kept.split('\n').filter(line => line.startsWith('  - '))).toEqual(['  - migration: 20260518-1000-order-status', '  - migration: 20260907-1000-customer-email']);
        expect(kept).toContain('where o.status_id is null and o.id > 0');
        expect(kept).not.toContain('changed:');
        expect(fs.readFileSync(path.join(folder, STATUS), 'utf8')).not.toContain('changed:');
        expect(mig(['compile'], folder).stderr).not.toMatch(/released snippet/);
    });
});
