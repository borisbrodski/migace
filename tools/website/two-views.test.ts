import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { docsPages, proseOf, sentencesOf } from './pages.js';

const TABLE = fileURLToPath(new URL('../../MIG-Ace-vault/website/two-views.md', import.meta.url));
const pages = docsPages();

/** The rows of the table of the vault: a topic with the address of its page for the developer and of its page for the host. */
function topics(): Array<{ topic: string, developer: string, host: string }> {
    return [...fs.readFileSync(TABLE, 'utf8').matchAll(/^\| ([^|]+) \| \[[^\]]*\]\((https:\/\/migace\.openbrod\.org)?(\/docs\/[^)#]*)[^)]*\) \| \[[^\]]*\]\((https:\/\/migace\.openbrod\.org)?(\/docs\/[^)#]*)[^)]*\) \|/gm)]
        .map(match => ({ topic: match[1].trim(), developer: match[3], host: match[5] }));
}

/** The words that a host does not have to know. A page of the host may use one only where it introduces it, in bold, and says there what it is. */
const WORDS_OF_THE_DEVELOPER = ['snippet', 'part', 'MigQL', 'checksum', 'baseline', 'walk'];

// M10.1-AC-06
describe('A page of the host', () => {
    const ofTheHost = pages.filter(page => page.audience === 'host');

    test.each(ofTheHost.map(page => [page.url, page] as const))('%s uses no word of the developer outside code, unless it introduces the word in bold in that sentence', (_, page) => {
        const found = sentencesOf(proseOf(page.text)).flatMap(sentence => WORDS_OF_THE_DEVELOPER
            .filter(word => new RegExp(`\\b${word}s?\\b`, 'i').test(sentence.replace(new RegExp(`\\*\\*${word}s?\\*\\*`, 'gi'), '')))
            .map(word => `"${word}" in: ${sentence}`));

        expect(found).toEqual([]);
    });

    test.each(ofTheHost.map(page => [page.url, page] as const))('%s sends its reader to no page of the developer, except at its end, as the way to the other side', (_, page) => {
        const [body] = page.text.split('\n## From the other side\n');
        const linked = [...body.matchAll(/\]\((\/docs\/[^)#]*)/g)].map(match => match[1]);

        expect(linked.filter(url => pages.find(each => each.url === url)?.audience === 'developer')).toEqual([]);
    });
});

// M10.1-AC-04
describe('The topics that both views have', () => {
    test('are listed in the vault, each with a page of the developer and a page of the host that exist', () => {
        const listed = topics();

        // The number grows with the path of the host: every page of it that has a twin gets a row.
        expect(listed.length).toBeGreaterThanOrEqual(2);
        for (const { topic, developer, host } of listed) {
            expect(pages.find(page => page.url === developer)?.audience, `${topic}: ${developer}`).toBe('developer');
            expect(pages.find(page => page.url === host)?.audience, `${topic}: ${host}`).toBe('host');
        }
    });

    test('are written twice: the two pages of a topic share no more than three sentences word for word', () => {
        for (const { topic, developer, host } of topics()) {
            const sentences = (url: string) => new Set(sentencesOf(proseOf(pages.find(page => page.url === url)!.text)).filter(sentence => sentence.split(/\s+/).length >= 8));
            const [one, other] = [sentences(developer), sentences(host)];
            const shared = [...one].filter(sentence => other.has(sentence));

            expect(shared.length, `${topic}: ${developer} and ${host} share:\n${shared.join('\n')}`).toBeLessThanOrEqual(3);
        }
    });
});
