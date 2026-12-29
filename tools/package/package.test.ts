import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { bundledPackages, DEPENDENCIES, manifestOf, shrinkwrapOf } from './package.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const LOCK = JSON.parse(fs.readFileSync(`${ROOT}package-lock.json`, 'utf8')) as Lock;

interface Lock { packages: Record<string, { version?: string, dependencies?: Record<string, string>, peerDependencies?: Record<string, string>, hasInstallScript?: boolean, link?: boolean }> }

// M9.1-AC-01, M9.1-AC-05, M9.1-AC-06
describe('The manifest of the package migace', () => {
    const manifest = manifestOf('0.1.0-dev', LOCK);

    test('has the name, the version, the command mig and Node 22 or newer', () => {
        expect(manifest).toMatchObject({ name: 'migace', version: '0.1.0-dev', type: 'module', bin: { mig: 'bin/mig.mjs', migace: 'bin/mig.mjs' }, engines: { node: '>=22' }, license: 'Apache-2.0' });
        expect(manifest.homepage).toBe('https://migace.openbrod.org');
    });

    test('has the dependencies that carry WebAssembly, each with the exact version of the lock of the repository', () => {
        expect(DEPENDENCIES).toEqual(['@electric-sql/pglite', '@electric-sql/pglite-tools', 'libpg-query', 'web-tree-sitter']);
        expect(manifest.dependencies).toEqual(Object.fromEntries(DEPENDENCIES.map(name => [name, LOCK.packages[`node_modules/${name}`].version])));
        expect(Object.values(manifest.dependencies).every(version => /^\d+\.\d+\.\d+$/.test(version))).toBe(true);
    });

    test('runs no script at an install, and names no package of the workspace', () => {
        expect(manifest).not.toHaveProperty('scripts');
        expect(manifest).not.toHaveProperty('devDependencies');
        expect(JSON.stringify(manifest)).not.toContain('@openbrod/');
    });

    test('lists what the package holds', () => {
        expect(manifest.files).toEqual(['bin/', 'out/', 'schemas/', 'grammars/', 'README.md', 'LICENSE', 'LICENSE-GENERATED-OUTPUT.md', 'NOTICE', 'THIRD-PARTY-LICENSES.txt', 'npm-shrinkwrap.json']);
    });
});

// M9.1-AC-06
describe('The lock that the package brings', () => {
    test('has every dependency and what it needs in turn, with the versions and the checks of the lock of the repository', () => {
        const manifest = manifestOf('0.1.0-dev', LOCK);

        const lock = shrinkwrapOf(manifest, LOCK);

        expect(lock).toMatchObject({ name: 'migace', version: '0.1.0-dev', lockfileVersion: 3, requires: true });
        expect(Object.keys(lock.packages)).toEqual(['', 'node_modules/@electric-sql/pglite', 'node_modules/@electric-sql/pglite-tools', 'node_modules/@pgsql/types', 'node_modules/libpg-query', 'node_modules/web-tree-sitter']);
        expect(lock.packages['']).toEqual({ name: 'migace', version: '0.1.0-dev', license: 'Apache-2.0', dependencies: manifest.dependencies, bin: { mig: 'bin/mig.mjs', migace: 'bin/mig.mjs' }, engines: { node: '>=22' } });
        for (const [path, entry] of Object.entries(lock.packages).slice(1)) {
            expect(entry, path).toEqual(LOCK.packages[path]);
            expect(entry, path).toHaveProperty('integrity');
            expect(entry, path).toHaveProperty('resolved');
        }
    });

    test('follows a dependency to the place where npm finds it: next to the package that needs it first, then further up', () => {
        const root: Lock = { packages: {
            '': {},
            'node_modules/a': { version: '1.0.0', dependencies: { b: '^1.0.0', c: '^1.0.0' } },
            'node_modules/a/node_modules/b': { version: '1.5.0', dependencies: { c: '^2.0.0' } },
            'node_modules/a/node_modules/b/node_modules/c': { version: '2.0.0' },
            'node_modules/b': { version: '3.0.0' },
            'node_modules/c': { version: '1.0.0', peerDependencies: { d: '*' } },
            'node_modules/d': { version: '4.0.0' },
            'node_modules/unused': { version: '9.0.0' },
        } };

        const lock = shrinkwrapOf({ name: 'x', version: '1.0.0', license: 'MIT', dependencies: { a: '1.0.0' } }, root);

        expect(Object.keys(lock.packages)).toEqual(['', 'node_modules/a', 'node_modules/a/node_modules/b', 'node_modules/a/node_modules/b/node_modules/c', 'node_modules/c', 'node_modules/d']);
    });

    test('refuses a dependency that the lock of the repository does not have, and one that runs a script at its install', () => {
        const missing: Lock = { packages: { '': {}, 'node_modules/a': { version: '1.0.0', dependencies: { gone: '^1.0.0' } } } };
        const script: Lock = { packages: { '': {}, 'node_modules/a': { version: '1.0.0', hasInstallScript: true } } };
        const manifest = { name: 'x', version: '1.0.0', license: 'MIT', dependencies: { a: '1.0.0' } };

        expect(() => shrinkwrapOf(manifest, missing)).toThrow('The lock of the repository has no package "gone", which node_modules/a needs.');
        expect(() => shrinkwrapOf(manifest, script)).toThrow('node_modules/a runs a script at its install. The package migace brings no dependency that does.');
    });
});

// M9.1-AC-01
describe('The packages that are bundled into the code', () => {
    test('are read from the files that the bundler took: each package once, by its name, also one with a scope and one inside another', () => {
        const inputs = {
            'cli/out/main.js': {}, 'core/out/index.js': {},
            'node_modules/yaml/dist/index.js': {}, 'node_modules/yaml/dist/parse/lexer.js': {},
            'node_modules/@chevrotain/utils/lib/src/api.js': {},
            'node_modules/langium/node_modules/vscode-uri/lib/esm/index.mjs': {},
        };

        expect(bundledPackages({ inputs })).toEqual(['node_modules/@chevrotain/utils', 'node_modules/langium/node_modules/vscode-uri', 'node_modules/yaml']);
    });
});
