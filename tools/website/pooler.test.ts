import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { docsPages } from './pages.js';

const CHART = fileURLToPath(new URL('../../clients/kubernetes/chart/migace/templates/_resources.tpl', import.meta.url));

const pages = docsPages();
const textOf = (url: string) => pages.find(page => page.url === url)?.text.replace(/\s+/g, ' ') ?? '';

/** The two sentences about a pooler, which a reader meets where they look first. */
const THE_APPLICATION_MAY = 'Where PgBouncer or another pooler stands before the database, the application may use it, and the migration does not.';
const THE_ADDRESS_ITSELF = 'The init container, the Job and the runner of a host take the address of PostgreSQL itself.';

// M7.30-AC-06
describe('A migration does not go through a pooler', () => {
    test.each([
        ['the page of the chart for a developer', '/docs/helm-chart/'],
        ['the page of the chart for a host', '/docs/host/chart-values/'],
        ['the page of the three ways to run start', '/docs/host/kubernetes/'],
        ['the page of the first install', '/docs/host/first-install/'],
    ])('%s says so in two sentences, and sends its reader to the page of the addresses', (_, url) => {
        const text = textOf(url);

        expect(text).toContain(THE_APPLICATION_MAY);
        expect(text).toContain(THE_ADDRESS_ITSELF);
        expect(text).toContain('(/docs/host/which-address/');
    });

    // M7.30-AC-04
    test('the page of the addresses says what psql cannot check: it does not give a script the number it was told, so a run with psql has the questions of the script and no more', () => {
        const text = textOf('/docs/host/which-address/');

        expect(text).toContain('`psql` does not look either: it does not give a script the number it was told. A run with `psql` has the questions below and no more.');
        expect(text).toContain('Pgpool-II is not: it passes the number of the server on.');
    });

    test('the page of the addresses has the reason, what a run checks, and what the chart checks before a pod exists', () => {
        const text = textOf('/docs/host/which-address/');

        expect(text).toContain('## Why one session');
        expect(text).toContain('## What a run says when the address is wrong');
        expect(text).toContain('## What the chart refuses');
        const refusal = /fail \(printf "(database\.pooler says [^"]*)"/.exec(fs.readFileSync(CHART, 'utf8'))?.[1] ?? 'the chart has no such refusal';
        expect(text).toContain(refusal.replace('%s', 'pgbouncer:6432'));
    });
});
