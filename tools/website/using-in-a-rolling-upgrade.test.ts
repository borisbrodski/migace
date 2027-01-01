import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { docsPages } from './pages.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

// M7.40-AC-13
describe('A change of a type with using, on the page of zero downtime', () => {
    test('the page says that the build refuses it in a project with rolling upgrades, why, and the way that holds no lock, in the words of the build', () => {
        const page = docsPages().find(each => each.url === '/docs/zero-downtime/')?.text ?? '';
        const section = page.slice(page.indexOf('\n## Locks: the second thing that stops a shop\n'));

        expect(section).toContain('a change of a type with `using`');
        expect(section).toContain('It counts as a change of the type whatever the type is afterwards');
        expect(section).toContain('Change the values with `update … batch`, which works in portions and holds no such lock.');
        expect(fs.readFileSync(path.join(ROOT, 'migql/generators/postgresql/plan.ts'), 'utf8')).toContain("'Change the values with update … batch, which works in portions and holds no such lock.'");
    });
});
