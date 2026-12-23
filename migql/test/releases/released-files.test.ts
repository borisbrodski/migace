import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EmptyFileSystem, URI } from 'langium';
import { describe, expect, test } from 'vitest';
import { createMigqlServices } from '../../src/migql-module.js';
import { loadProject } from '../../src/project.js';
import { readReleases } from '../../src/releases/releases.js';

const BOOKSHOP = fileURLToPath(new URL('../../../examples/bookshop', import.meta.url));

// M7.11-AC-03: a release file holds copies of snippets, and no tool and no person may take a copy for the snippet
describe('The files under releases/', () => {
    const files = fs.readdirSync(path.join(BOOKSHOP, 'releases'), { recursive: true }).map(String);
    const snippets = fs.readdirSync(path.join(BOOKSHOP, 'migrations')).map(name => name.replace(/\.migql\.yaml$/, ''));

    test('are one file for each release, named by its version: none ends in .migql.yaml, and none carries the name of a snippet', () => {
        expect(files.sort()).toEqual(readReleases(path.join(BOOKSHOP, 'releases')).files.map(each => `${each.file.release}.yaml`));
        expect(files.filter(name => name.endsWith('.migql.yaml'))).toEqual([]);
        expect(snippets.length).toBeGreaterThan(5);
        for (const snippet of snippets) {
            const slug = snippet.replace(/^\d{8}-\d{4}-/, '');
            expect(files.filter(name => name.includes(slug)), slug).toEqual([]);
        }
    });

    test('hold the snippets all the same: a search in the text of a release file finds them', () => {
        const text = files.map(name => fs.readFileSync(path.join(BOOKSHOP, 'releases', name), 'utf8')).join('\n');

        expect(text).toContain('  - migration: 20260518-1000-order-status\n');
    });

    test('are no snippets for the language server: it reads a file by the end of its name', () => {
        const { shared } = createMigqlServices(EmptyFileSystem);
        const registry = shared.ServiceRegistry;

        expect(registry.hasServices(URI.file(path.join(BOOKSHOP, 'migrations', `${snippets[0]}.migql.yaml`)))).toBe(true);
        for (const name of files) {
            expect(registry.hasServices(URI.file(path.join(BOOKSHOP, 'releases', name))), name).toBe(false);
        }
    });

    test('are not read as snippets where a whole project folder is loaded, as an editor does: every snippet is there once', async () => {
        const project = await loadProject(BOOKSHOP);

        expect(project.files).toEqual(snippets.map(name => `migrations/${name}.migql.yaml`));
        expect(project.problems.filter(problem => problem.severity === 'error')).toEqual([]);
    });
});
