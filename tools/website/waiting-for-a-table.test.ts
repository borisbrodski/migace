import { describe, expect, test } from 'vitest';
import { docsPages } from './pages.js';

const pages = docsPages();
const textOf = (url: string) => pages.find(page => page.url === url)?.text.replace(/\s+/g, ' ') ?? '';

// M7.32-AC-23: the page of a host said that a step which waits for a table never makes the application wait behind it.
describe('A step that waits for a table, on the pages', () => {
    const FAILED = '/docs/host/upgrade-failed/';

    test('the page of a failed upgrade says what happens, as the page of running migrations does: the statements of the application on that table wait behind the step, for one try', () => {
        expect(textOf(FAILED)).toContain('While it waits, every statement of the application on that table waits behind it, for as long as one try lasts.');
        expect(textOf('/docs/running-migrations/')).toContain('While a migration waits for a table, every statement of your application on that table waits behind it.');
        expect(textOf(FAILED)).not.toContain('never makes the application wait');
    });

    test('it names the two limits and what a host can do: find the session that the run names, and choose the limits', () => {
        const text = textOf(FAILED);

        expect(text).toContain('`--param lock_timeout=<time>` is how long one try may take');
        expect(text).toContain('`--param lock_attempts=<number>` is how many tries a step makes');
        expect(text).toContain('find the session that the run names');
    });

    test('a portion that is in the way of the application gives way, and no page reads a deadlock as a row that only one database has', () => {
        expect(textOf(FAILED)).toContain('A step that changes rows in portions gives way to the application');
        expect(textOf('/docs/host/upgrade-without-downtime/')).toContain('where the application holds a row that a portion needs, the portion gives way');
        for (const page of pages) {
            expect(/deadlock[^.]*only your database/i.test(page.text), page.url).toBe(false);
        }
    });
});
