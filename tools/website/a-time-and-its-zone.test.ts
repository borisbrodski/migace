import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { docsPages } from './pages.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const textOf = (url: string) => docsPages().find(page => page.url === url)?.text ?? '';

// M7.39-AC-07
describe('A time and its zone, on the pages of data parts and of generated snippets', () => {
    test('the page of data parts says which zone a run takes, how a statement names another, and what the two commands do', () => {
        const page = textOf('/docs/data-migrations/');
        const section = page.slice(page.indexOf('\n## Times and their zone\n'), page.indexOf('\n## Data parts are tested on data\n'));

        expect(section).toContain("using created_at at time zone 'Europe/Berlin'");
        expect(section).toContain('`mig make` asks for that zone when a column changes between the two types');
        expect(section).toContain('`mig compile` warns at a part of MigQL');
        expect(fs.readFileSync(path.join(ROOT, 'migql/generators/postgresql/plan.ts'), 'utf8')).toContain('PostgreSQL converts with the time zone of the run: UTC, or the one of postgresql.time-zone.');
    });

    test('the page of generated snippets has the todo with the words with which it starts', () => {
        const todos = fs.readFileSync(path.join(ROOT, 'cli/src/make/todos.ts'), 'utf8');

        expect(todos).toContain("starts: 'Say in which time zone the times of'");
        expect(textOf('/docs/generated-snippets/')).toContain('| `Say in which time zone the times of …` |');
    });
});
