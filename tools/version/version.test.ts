import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { mig } from '../../cli/test/support.js';
import { EXTENSION, mavenVersion, PACKAGES, readVersion, SCHEMA_PROJECTS, writeVersion } from './version.mjs';
import { temporaryFolder } from '../testing/temporary-folder.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const json = (file: string) => JSON.parse(read(file)) as { version?: string, packages?: Record<string, { version?: string }> };

const folders: string[] = [];
afterEach(() => {
    folders.splice(0).forEach(folder => fs.rmSync(folder, { recursive: true, force: true }));
});

// M9.1-AC-02
describe('The version of MIG-Ace', () => {
    test('is one line in version.txt: a number, with -dev between two releases', () => {
        expect(read('version.txt')).toMatch(/^\d+\.\d+\.\d+(-dev)?\n$/);
        expect(readVersion(ROOT)).toBe(read('version.txt').trim());
    });

    test('is the version of every package of the workspace, and of its entry in the lock of the dependencies', () => {
        const version = readVersion(ROOT);
        const lock = json('package-lock.json').packages!;

        expect(PACKAGES).toEqual(['core', 'migql', 'databases/postgresql', 'cli']);
        for (const folder of PACKAGES) {
            expect(json(`${folder}/package.json`).version, folder).toBe(version);
            expect(lock[folder].version, `${folder} in package-lock.json`).toBe(version);
        }
    });

    // M8.1: the extension is an artifact of MIG-Ace. It is a project of its own, with a lock of its own.
    test('is the version of the extension for VS Code, and of the lock of its dependencies', () => {
        const version = readVersion(ROOT);
        const lock = json(`${EXTENSION}/package-lock.json`);

        expect(EXTENSION).toBe('editors/vscode');
        expect(json(`${EXTENSION}/package.json`).version).toBe(version);
        expect(lock.version).toBe(version);
        expect(lock.packages![''].version).toBe(version);
    });

    test('is what mig --version prints', async () => {
        expect(await mig(['--version'])).toMatchObject({ code: 0, stdout: `${readVersion(ROOT)}\n` });
    });

    test('is the version of the Java artifacts, which the build reads from version.txt: -dev is -SNAPSHOT there', () => {
        const build = read('clients/java/build.gradle');

        expect(build).toContain("version = file('../../version.txt').text.trim().replace('-dev', '-SNAPSHOT')");
        expect(build).not.toMatch(/^version = '[^']*'$/m);
        expect(mavenVersion('0.1.0-dev')).toBe('0.1.0-SNAPSHOT');
        expect(mavenVersion('0.1.0')).toBe('0.1.0');
    });

    test('is named by no other file with a version of its own: every package.json of the repository is known', () => {
        const LEFT_OUT = new Set(['node_modules', '.git', 'out', 'dist', 'build', 'coverage', 'reports', '.gradle', '.astro', '.vscode-test']);
        const files = (folder: string): string[] => fs.readdirSync(path.join(ROOT, folder), { withFileTypes: true }).flatMap(entry => {
            const file = folder === '' ? entry.name : `${folder}/${entry.name}`;
            return entry.isDirectory() ? (LEFT_OUT.has(entry.name) ? [] : files(file)) : entry.name === 'package.json' ? [file] : [];
        });
        const withVersion = files('').filter(file => json(file).version !== undefined).sort();

        // The placeholder was published once as 0.0.1 to reserve the name on npm. It is no artifact of a release.
        expect(json('tools/npm-placeholder/package.json').version).toBe('0.0.1');
        // The driver is the empty extension as whose tests VS Code runs the tests of a packed extension. VS Code asks for a version.
        expect(json(`${EXTENSION}/test/e2e/driver/package.json`).version).toBe('0.0.0');
        expect(withVersion).toEqual([
            ...PACKAGES.map(folder => `${folder}/package.json`), `${EXTENSION}/package.json`, `${EXTENSION}/test/e2e/driver/package.json`, 'tools/npm-placeholder/package.json',
        ].sort());
    });
});

describe('Setting another version', () => {
    function repository(): string {
        const folder = temporaryFolder('migace-version-');
        folders.push(folder);
        fs.writeFileSync(path.join(folder, 'version.txt'), '0.1.0-dev\n');
        const lock: Record<string, unknown> = { name: 'migace-workspace', lockfileVersion: 3, packages: { '': { workspaces: PACKAGES } } };
        for (const each of PACKAGES) {
            fs.mkdirSync(path.join(folder, each), { recursive: true });
            fs.writeFileSync(path.join(folder, each, 'package.json'), `{\n  "name": "x",\n  "version": "0.1.0-dev",\n  "type": "module"\n}\n`);
            (lock.packages as Record<string, unknown>)[each] = { name: 'x', version: '0.1.0-dev', license: 'Apache-2.0' };
        }
        fs.writeFileSync(path.join(folder, 'package-lock.json'), `${JSON.stringify(lock, undefined, 2)}\n`);
        fs.mkdirSync(path.join(folder, EXTENSION), { recursive: true });
        fs.writeFileSync(path.join(folder, EXTENSION, 'package.json'), `{\n  "name": "migace",\n  "version": "0.1.0-dev",\n  "engines": {\n    "vscode": "^1.101.0"\n  }\n}\n`);
        fs.writeFileSync(path.join(folder, EXTENSION, 'package-lock.json'),
            `${JSON.stringify({ name: 'migace', version: '0.1.0-dev', lockfileVersion: 3, packages: { '': { name: 'migace', version: '0.1.0-dev' }, 'node_modules/x': { version: '0.1.0-dev' } } }, undefined, 2)}\n`);
        for (const [file, text] of Object.entries(CHARTS)) {
            fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
            fs.writeFileSync(path.join(folder, file), text('0.1.0-dev'));
        }
        return folder;
    }

    /** The chart of MIG-Ace, and the example chart that names it as a dependency and has a version of its own. */
    const CHARTS: Record<string, (version: string) => string> = {
        'clients/kubernetes/chart/migace/Chart.yaml': version => `apiVersion: v2\nname: migace\ntype: library\nversion: ${version}\nhome: https://example.org\n`,
        'clients/kubernetes/example/bookshop/Chart.yaml': version => `apiVersion: v2\nname: bookshop\nversion: 1.3.0\ndependencies:\n  - name: migace\n    version: ${version}\n    repository: file://x\n`,
    };

    // M7.10-AC-09: the chart is an artifact of MIG-Ace and has its version.
    test('writes it into the chart for Kubernetes, and into the example that depends on that chart', () => {
        const folder = repository();

        writeVersion(folder, '0.2.0');

        for (const [file, text] of Object.entries(CHARTS)) {
            expect(fs.readFileSync(path.join(folder, file), 'utf8'), file).toBe(text('0.2.0'));
        }
    });

    test('writes it into the extension for VS Code and its lock, and leaves the versions of other packages in that lock', () => {
        const folder = repository();

        writeVersion(folder, '0.2.0');

        expect(fs.readFileSync(path.join(folder, EXTENSION, 'package.json'), 'utf8')).toBe(`{\n  "name": "migace",\n  "version": "0.2.0",\n  "engines": {\n    "vscode": "^1.101.0"\n  }\n}\n`);
        expect(JSON.parse(fs.readFileSync(path.join(folder, EXTENSION, 'package-lock.json'), 'utf8'))).toEqual({
            name: 'migace', version: '0.2.0', lockfileVersion: 3, packages: { '': { name: 'migace', version: '0.2.0' }, 'node_modules/x': { version: '0.1.0-dev' } },
        });
    });

    // M8.1-AC-03: the schemas that a project of the repository holds are those of the tool.
    test('writes it into the schemas of the bookshop and of the samples, which say which version wrote them', () => {
        const folder = repository();
        const schema = (version: string) => `{\n  "$schema": "https://json-schema.org/draft/2020-12/schema",\n  "$comment": "Written by \\"mig schemas\\" of MIG-Ace ${version}. Do not edit this file: the command writes it again.",\n  "title": "x"\n}\n`;
        expect(SCHEMA_PROJECTS).toEqual(['examples/bookshop', 'samples/plain-java/migace', 'samples/spring-boot-bookshop/src/main/migace']);
        for (const project of SCHEMA_PROJECTS) {
            fs.mkdirSync(path.join(folder, project, '.migace/schemas'), { recursive: true });
            fs.writeFileSync(path.join(folder, project, '.migace/schemas/migace.schema.json'), schema('0.1.0-dev'));
            fs.writeFileSync(path.join(folder, project, '.migace/schemas/notes.txt'), 'of MIG-Ace 0.1.0-dev.\n');
        }

        writeVersion(folder, '0.2.0');

        for (const project of SCHEMA_PROJECTS) {
            expect(fs.readFileSync(path.join(folder, project, '.migace/schemas/migace.schema.json'), 'utf8'), project).toBe(schema('0.2.0'));
            expect(fs.readFileSync(path.join(folder, project, '.migace/schemas/notes.txt'), 'utf8')).toBe('of MIG-Ace 0.1.0-dev.\n');
        }
    });

    test('every project of the repository with schemas is one of those', () => {
        const LEFT_OUT = new Set(['node_modules', '.git', 'out', 'dist', 'build', 'coverage', 'reports', '.gradle', '.astro', '.vscode-test']);
        const found = (folder: string): string[] => fs.readdirSync(path.join(ROOT, folder), { withFileTypes: true }).filter(entry => entry.isDirectory() && !LEFT_OUT.has(entry.name))
            .flatMap(entry => (entry.name === '.migace' ? [folder] : found(folder === '' ? entry.name : `${folder}/${entry.name}`)));

        expect(found('').sort()).toEqual([...SCHEMA_PROJECTS].sort());
    });

    test('writes it into version.txt, every package of the workspace and the lock, and changes nothing else', () => {
        const folder = repository();

        writeVersion(folder, '0.1.0');

        expect(fs.readFileSync(path.join(folder, 'version.txt'), 'utf8')).toBe('0.1.0\n');
        expect(fs.readFileSync(path.join(folder, 'cli/package.json'), 'utf8')).toBe(`{\n  "name": "x",\n  "version": "0.1.0",\n  "type": "module"\n}\n`);
        const lock = JSON.parse(fs.readFileSync(path.join(folder, 'package-lock.json'), 'utf8')) as { packages: Record<string, { version?: string, license?: string }> };
        expect(PACKAGES.map(each => lock.packages[each])).toEqual(PACKAGES.map(() => ({ name: 'x', version: '0.1.0', license: 'Apache-2.0' })));
        expect(lock.packages['']).toEqual({ workspaces: PACKAGES });
    });

    test.each(['1.0', 'v1.0.0', '1.0.0-SNAPSHOT', '1.0.0-beta', ''])('refuses %s: a version is three numbers, with -dev between two releases', version => {
        const folder = repository();

        expect(() => writeVersion(folder, version)).toThrow(`"${version}" is no version of MIG-Ace. Write three numbers, such as 0.1.0, or 0.2.0-dev between two releases.`);
        expect(fs.readFileSync(path.join(folder, 'version.txt'), 'utf8')).toBe('0.1.0-dev\n');
    });
});
