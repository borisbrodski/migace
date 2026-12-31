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

    // M7.32-AC-25: every place that named the seconds of a try follows the answer to question 175.
    test('the pages name the limits as a run has them: a try of half a second, a pause of five seconds, no limit of tries', () => {
        expect(textOf(FAILED)).toContain('the step asks for the table for half a second, gives up, pauses for five seconds');
        expect(textOf(FAILED)).toContain('It says that it waits after its first try, with the session that holds the table, and then once a minute, with how long it has waited in all.');
        expect(textOf('/docs/running-migrations/')).toContain('| `lock_timeout` | How long one wait for a lock may take | half a second (`500ms`) |');
        expect(textOf('/docs/running-migrations/')).toContain('| `lock_pause` | The pause between two attempts | five seconds (`5s`) |');
        for (const page of pages) {
            expect(/asks for the table for a few seconds|one wait for a lock takes at most 5 seconds|may take \| a few seconds/i.test(page.text), page.url).toBe(false);
        }
    });

    test('it names the three limits and what a host can do: find the session that the run names, and choose the limits', () => {
        const text = textOf(FAILED);

        expect(text).toContain('`--param lock_pause=<time>` is the pause between two tries');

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
