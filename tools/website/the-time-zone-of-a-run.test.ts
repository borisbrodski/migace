import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { docsPages } from './pages.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const textOf = (url: string) => docsPages().find(page => page.url === url)?.text ?? '';

// M7.39-AC-06
describe('The time zone of a run, on the pages', () => {
    test('Running migrations says why a run has a zone of its own, which one, and how a project names another', () => {
        const page = textOf('/docs/running-migrations/');
        const section = page.slice(page.indexOf('\n## One time zone, whoever runs the script\n'), page.indexOf('\n## Limits\n'));

        expect(section).toContain('It is `UTC`, unless the project names another one');
        expect(section).toContain('postgresql:\n  time-zone: Europe/Berlin');
        expect(section).toContain('A run says once when the session came with another zone.');
        expect(fs.readFileSync(path.join(ROOT, 'cli/src/settings.ts'), 'utf8')).toContain("export const TIME_ZONE = 'postgresql.time-zone';");
        expect(fs.readFileSync(path.join(ROOT, 'databases/postgresql/src/script.ts'), 'utf8')).toContain("export const RUN_TIME_ZONE = 'UTC';");
    });

    test('Configuration has the setting, with its default and the link to the section', () => {
        expect(textOf('/docs/configuration/')).toContain('| `postgresql.time-zone` | The time zone that a run sets for its session, such as `Europe/Berlin`. Default: `UTC`.');
        expect(textOf('/docs/configuration/')).toContain('(/docs/running-migrations/#one-time-zone-whoever-runs-the-script)');
    });
});
