import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { bookshopCopy, mig } from '../../cli/test/support.js';

const COMMITTED = fileURLToPath(new URL('bookshop-migration-script-pg.json', import.meta.url));

// M7.4-AC-08
describe('The fingerprint of the bookshop', () => {
    /**
     * The script of an unchanged project changed: every project gets a new fingerprint with this version of MIG-Ace,
     * and an application refuses to start until the new script ran once. If that is meant, write the new value with
     * GENERATOR_TEST=generate, commit it, and say so in the release notes.
     */
    test('is the committed one: a change of MIG-Ace that changes the script of a project is made on purpose', async () => {
        const folder = bookshopCopy();

        const { code } = await mig(['compile'], { cwd: folder });
        const written = fs.readFileSync(path.join(folder, 'build/migace/migration-script-pg.json'), 'utf8');
        if (process.env.GENERATOR_TEST === 'generate') {
            fs.writeFileSync(COMMITTED, written);
        }

        expect(code).toBe(0);
        expect(written).toBe(fs.readFileSync(COMMITTED, 'utf8'));
    });
});
