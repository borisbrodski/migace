import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { docsNav, pathOf } from '../../website/src/lib/nav.js';
import { DOCS, docsPages } from './pages.js';

const pages = docsPages();

// M10.1-AC-01
describe('Every page of the documentation', () => {
    test('says whose it is: its front matter has audience, which is developer, host or both', () => {
        expect(pages.length).toBeGreaterThan(30);
        expect(pages.filter(page => !['developer', 'host', 'both'].includes(page.audience ?? '')).map(page => `${page.file}: ${page.audience ?? 'no audience'}`)).toEqual([]);
    });

    test('is in the navigation once, in a group of its own audience: a page for both is in the shared part', () => {
        const listed = docsNav.flatMap(group => group.items.map(item => ({ href: item.href, audience: group.audience })));

        expect(listed.map(each => each.href).sort()).toEqual(pages.map(page => page.url).sort());
        expect(listed.filter(each => pages.find(page => page.url === each.href)?.audience !== each.audience).map(each => each.href)).toEqual([]);
    });

    test('of the host stands in the folder of the host, and no other page does', () => {
        expect(pages.filter(page => (page.audience === 'host') !== page.url.startsWith('/docs/host/')).map(page => page.url)).toEqual([]);
    });
});

// M10.1-AC-01, M10.1-AC-02, M10.1-AC-03
describe('The navigation', () => {
    test('has the two paths, each with a first page that names it, and a shared part', () => {
        expect(pathOf('developer')[0]).toEqual({ title: 'Writing migrations', href: '/docs/developer/' });
        expect(pathOf('host')[0]).toEqual({ title: 'What MIG-Ace does to your database', href: '/docs/host/' });
        expect(docsNav.filter(group => group.audience === 'both').flatMap(group => group.items.map(item => item.href)))
            .toEqual(expect.arrayContaining(['/docs/', '/docs/status/', '/docs/quality/', '/docs/glossary/']));
    });

    test('leads a reader through one path: the page before and the page behind are of the same path', () => {
        for (const audience of ['developer', 'host'] as const) {
            const path = pathOf(audience);

            expect(path.map(item => pages.find(page => page.url === item.href)?.audience)).toEqual(path.map(() => audience));
        }
    });

    // M10.1-AC-03
    test('has the path of the developer in this order: the first project, snippets and MigQL, test data, the proof, generated snippets, releases, rolling upgrades, the build, the editor', () => {
        const order = pathOf('developer').map(item => item.href);
        const inOrder = ['/docs/developer/', '/docs/getting-started/', '/docs/snippets/', '/docs/test-data/', '/docs/proof-loop/', '/docs/generated-snippets/',
            '/docs/releases-and-branches/', '/docs/zero-downtime/', '/docs/gradle-plugin/', '/docs/editor-support/'];

        expect(inOrder.map(href => order.indexOf(href))).toEqual([...inOrder.map(href => order.indexOf(href))].sort((one, other) => one - other));
        expect(inOrder.filter(href => !order.includes(href))).toEqual([]);
    });
});

// M10.1-AC-07, and the first choice of the spec: the documentation starts with one question
describe('The start of the website and of the documentation', () => {
    const home = fs.readFileSync(path.join(DOCS, '../index.astro'), 'utf8');
    const hero = home.slice(home.indexOf('<section class="hero"'), home.indexOf('</section>', home.indexOf('<section class="hero"')));

    test('offer both paths at the top: the start page of the website in its first section, the first page of the documentation before its first heading', () => {
        const first = pages.find(page => page.url === '/docs/')!.text.split('\n## ')[0];

        for (const text of [hero, first]) {
            expect(text).toContain('href="/docs/developer/"');
            expect(text).toContain('href="/docs/host/"');
        }
        expect(first).toContain('Do you write migrations, or do you run an application that brings them?');
    });

    test('each first page of a path says in three sentences what its reader can do at the end of the path', () => {
        for (const url of ['/docs/developer/', '/docs/host/']) {
            const lead = /^lead: (.*)$/m.exec(fs.readFileSync(path.join(DOCS, pages.find(page => page.url === url)!.file), 'utf8'))![1];

            expect(lead).toMatch(/^At the end of this path you can /);
            expect(lead.split(/(?<=\.) /)).toHaveLength(3);
        }
    });
});
