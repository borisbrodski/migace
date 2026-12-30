import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createMessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import { temporaryFolder } from '../../tools/testing/temporary-folder.js';
import { holdsTheLimit } from '../../tools/testing/time.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const VERSION = fs.readFileSync(path.join(ROOT, 'version.txt'), 'utf8').trim();
const PACKAGE = path.join(ROOT, 'dist', `migace-${VERSION}.tgz`);
const WINDOWS = process.platform === 'win32';
const json = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;

/** An empty folder outside the repository, with the package installed and the bookshop next to it. */
let folder: string;
let installed: string;
let bookshop: string;
let install: { status: number | null, stdout: string, stderr: string };

/** Nothing of the computer or of the repository that could help the package: no settings of npm or MIG-Ace, a home of its own. */
function environment(): Record<string, string> {
    const kept = Object.fromEntries(Object.entries(process.env).filter(([name]) => ['PATH', 'Path', 'SYSTEMROOT', 'SystemRoot', 'COMSPEC', 'PATHEXT'].includes(name))) as Record<string, string>;
    const home = path.join(folder, 'home');
    return { ...kept, HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData'), XDG_CONFIG_HOME: path.join(home, '.config'), NO_COLOR: '1' };
}

function run(program: string, args: string[], cwd: string): { status: number | null, stdout: string, stderr: string } {
    const { status, stdout, stderr } = spawnSync(WINDOWS ? `${program}.cmd` : program, args, { cwd, env: environment(), encoding: 'utf8', shell: WINDOWS });
    return { status, stdout, stderr };
}

/** `npx migace …` in the bookshop: the command as the package installs it. */
const mig = (...args: string[]) => run('npx', ['--no-install', 'migace', ...args], bookshop);

/** Every file below a folder, with `/` between folders. */
function files(start: string, at = ''): string[] {
    return fs.readdirSync(path.join(start, at), { withFileTypes: true }).flatMap(entry => {
        const file = at === '' ? entry.name : `${at}/${entry.name}`;
        return entry.isDirectory() ? files(start, file) : [file];
    }).sort();
}

beforeAll(() => {
    folder = temporaryFolder('migace-package-');
    fs.mkdirSync(path.join(folder, 'home'));
    const project = path.join(folder, 'project');
    fs.mkdirSync(project);
    install = run('npm', ['install', PACKAGE, '--no-audit', '--no-fund'], project);
    installed = path.join(project, 'node_modules', 'migace');
    bookshop = path.join(project, 'bookshop');
    fs.cpSync(path.join(ROOT, 'examples/bookshop'), bookshop, { recursive: true });
});

afterAll(() => {
    fs.rmSync(folder, { recursive: true, force: true });
});

// M9.1-AC-01
describe('The package migace', () => {
    test('is built as dist/migace-<version>.tgz, and installs', () => {
        expect(fs.existsSync(PACKAGE)).toBe(true);
        expect(install.stderr).not.toMatch(/npm error/i);
        expect(install.status).toBe(0);
    });

    test('holds the bundled code, the command, the schema for editors, the licences and a README for users, and nothing else', () => {
        const held = files(installed);

        expect(held.filter(file => !file.startsWith('out/'))).toEqual([
            'LICENSE', 'LICENSE-GENERATED-OUTPUT.md', 'NOTICE', 'README.md', 'THIRD-PARTY-LICENSES.txt',
            'bin/mig.mjs', 'bin/node-version.mjs',
            // M8.5-AC-07: the grammars for the colours of native SQL, as compressed WebAssembly, with their queries and their licence.
            'grammars/LICENSE-tree-sitter-postgres.txt', 'grammars/README.md', 'grammars/plpgsql-highlights.scm', 'grammars/plpgsql.wasm.gz', 'grammars/postgres-highlights.scm', 'grammars/postgres.wasm.gz',
            'npm-shrinkwrap.json', 'package.json', 'schemas/migql.schema.json', 'schemas/release.schema.json',
        ]);
        // The start, the commands, the language server with its own start, its findings and its names, the thread of its
        // databases, which is a file that is started by its name, the database engine, and
        // the code they share: how many shared pieces there are is the bundler's choice.
        expect([...new Set(held.filter(file => file.startsWith('out/')).map(file => file.replace(/-[A-Z0-9]{8}\.js$/, '-<hash>.js')))])
            .toEqual(['out/chunk-<hash>.js', 'out/ls-findings-<hash>.js', 'out/ls-main-<hash>.js', 'out/ls-names-<hash>.js', 'out/main-<hash>.js', 'out/part-states.js', 'out/pglite-worker.mjs', 'out/server-<hash>.js', 'out/src-<hash>.js', 'out/start.js']);
        expect(held.filter(file => /\.map$|\.test\.|\.ts$|vault|website/i.test(file))).toEqual([]);
        expect(fs.readFileSync(path.join(installed, 'README.md'), 'utf8')).toMatch(/^# migace\n/);
        // The schema of a release file names the schema of a snippet by its file: the two stand in one folder.
        for (const schema of ['migql.schema.json', 'release.schema.json']) {
            expect(fs.readFileSync(path.join(installed, 'schemas', schema), 'utf8')).toBe(fs.readFileSync(path.join(ROOT, 'migql/schema', schema), 'utf8'));
        }
    });

    test('names the licences of the code that is bundled into it', () => {
        const notices = fs.readFileSync(path.join(installed, 'THIRD-PARTY-LICENSES.txt'), 'utf8');

        for (const name of ['langium', 'chevrotain', 'yaml', 'vscode-languageserver']) {
            expect(notices, name).toMatch(new RegExp(`^- ${name} \\d+\\.\\d+\\.\\d+: \\S+`, 'm'));
        }
        expect(notices).toContain('Permission is hereby granted, free of charge');
    });

    // M9.1-AC-05
    test('is at most 5 MB without its dependencies', () => {
        expect(fs.statSync(PACKAGE).size).toBeLessThan(5 * 1024 * 1024);
        expect(files(installed).reduce((sum, file) => sum + fs.statSync(path.join(installed, file)).size, 0)).toBeLessThan(5 * 1024 * 1024);
    });
});

// M9.1-AC-05, M9.1-AC-06
describe('The install of the package', () => {
    const DEPENDENCIES = ['@electric-sql/pglite', '@electric-sql/pglite-tools', '@pgsql/types', 'libpg-query', 'web-tree-sitter'];
    const lock = json(path.join(ROOT, 'package-lock.json')).packages as Record<string, { version: string }>;

    test('brings exactly the dependencies of the package, in the versions that the tests of the repository ran with', () => {
        const modules = path.join(installed, '..');
        const packages = fs.readdirSync(modules).filter(name => !name.startsWith('.')).flatMap(name => (name.startsWith('@') ? fs.readdirSync(path.join(modules, name)).map(each => `${name}/${each}`) : [name])).sort();

        expect(packages).toEqual([...DEPENDENCIES, 'migace'].sort());
        for (const name of DEPENDENCIES) {
            expect(json(path.join(modules, name, 'package.json')).version, name).toBe(lock[`node_modules/${name}`].version);
        }
    });

    test('has exact versions in the manifest, and the lock of them in the package', () => {
        const manifest = json(path.join(installed, 'package.json')) as { dependencies: Record<string, string> };
        const shrinkwrap = json(path.join(installed, 'npm-shrinkwrap.json')) as { packages: Record<string, { version: string, integrity?: string }> };

        expect(Object.values(manifest.dependencies).every(version => /^\d+\.\d+\.\d+$/.test(version))).toBe(true);
        expect(Object.keys(shrinkwrap.packages).sort()).toEqual(['', ...DEPENDENCIES.map(name => `node_modules/${name}`)].sort());
        expect(DEPENDENCIES.every(name => shrinkwrap.packages[`node_modules/${name}`].integrity !== undefined)).toBe(true);
    });

    test('runs no script: neither the package nor a dependency has one for the install', () => {
        const modules = path.join(installed, '..');

        for (const name of [...DEPENDENCIES, 'migace']) {
            const scripts = (json(path.join(modules, name, 'package.json')).scripts ?? {}) as Record<string, string>;
            expect(Object.keys(scripts).filter(script => /^(pre|post)?install$|^prepare$/.test(script)), name).toEqual([]);
        }
    });
});

// M9.1-AC-04
describe('The installed package', () => {
    test('needs no file of the repository: it stands outside of it, is no link into it, and its code names no path of it', () => {
        // Outside: the way from the repository leads upwards first, or, on Windows, to another drive.
        const way = path.relative(ROOT, installed);
        expect(way.startsWith('..') || path.isAbsolute(way), way).toBe(true);
        expect(fs.realpathSync(installed)).toBe(installed);
        expect(fs.lstatSync(installed).isSymbolicLink()).toBe(false);
        for (const file of files(installed)) {
            expect(fs.readFileSync(path.join(installed, file), 'utf8').includes(ROOT.replace(/[\\/]$/, '')), file).toBe(false);
        }
    });
});

// M9.1-AC-02, M9.1-AC-03
describe('The command of the installed package, through npx migace, in a copy of the bookshop next to it', () => {
    test('mig --version prints the version of version.txt', () => {
        expect(mig('--version')).toMatchObject({ status: 0, stdout: `${VERSION}\n` });
    });

    // M7.25-AC-05: npm has a package "mig" of another author, so through npx the command has the name of the package of MIG-Ace.
    test('the package installs its command under two names: migace, which npx can only take from this package, and mig', () => {
        const commands = fs.readdirSync(path.join(bookshop, '..', 'node_modules', '.bin')).map(name => name.replace(/\.(cmd|ps1)$/, ''));

        expect([...new Set(commands)].filter(name => name.startsWith('mig')).sort()).toEqual(['mig', 'migace']);
        expect(run('npx', ['--no-install', 'mig', '--version'], bookshop)).toMatchObject({ status: 0, stdout: `${VERSION}\n` });
    });

    test('mig config shows the settings and the PostgreSQL in which the tool works', () => {
        const { status, stdout } = mig('config');

        expect(status).toBe(0);
        expect(stdout).toMatch(/^MIG-Ace proves on PostgreSQL 18\.\d+ \(PGlite \d+\.\d+\.\d+\)\.$/m);
    });

    // M8.1, choice 2: the editor starts the language server of the package that the project has installed.
    test('mig ls --stdio is a language server: it answers an editor, and ends when the editor says so', async () => {
        const server = spawn(process.execPath, [path.join(installed, 'bin/mig.mjs'), 'ls', '--stdio'], { cwd: bookshop, env: environment() });
        const ended = new Promise<number | null>(resolve => server.on('exit', code => resolve(code)));
        const connection = createMessageConnection(new StreamMessageReader(server.stdout), new StreamMessageWriter(server.stdin));
        connection.listen();

        const { capabilities } = await connection.sendRequest<{ capabilities: Record<string, unknown> }>('initialize', { processId: process.pid, rootUri: pathToFileURL(bookshop).href, capabilities: {} });
        await connection.sendRequest('shutdown');
        await connection.sendNotification('exit');

        expect(capabilities).toMatchObject({ hoverProvider: true, completionProvider: expect.anything() });
        expect(await ended).toBe(0);
    }, 60_000);

    // M8.2-AC-01, M8.2-AC-03: the databases of the names live in a thread, whose file the package has to bring.
    test('the language server of the package knows the names of the schema: a wrong table of a new snippet is an error', async () => {
        const file = path.join(bookshop, 'migrations', '20261206-0900-order-note.migql.yaml');
        const text = ['migration: 20261206-0900-order-note', 'uid: 01JG0000000000000000000009', 'parts:', '  - fill:', '      do: update order_items set quantity = 1', ''].join('\n');
        fs.writeFileSync(file, text);
        const server = spawn(process.execPath, [path.join(installed, 'bin/mig.mjs'), 'ls', '--stdio'], { cwd: bookshop, env: environment() });
        const ended = new Promise<number | null>(resolve => server.on('exit', code => resolve(code)));
        const connection = createMessageConnection(new StreamMessageReader(server.stdout), new StreamMessageWriter(server.stdin));
        const found = new Promise<string>(resolve => connection.onNotification('textDocument/publishDiagnostics', (published: { diagnostics: Array<{ message: string }> }) => {
            const message = published.diagnostics.find(each => each.message.includes('when this part runs'))?.message;
            if (message !== undefined) {
                resolve(message);
            }
        }));
        connection.listen();
        try {
            await connection.sendRequest('initialize', { processId: process.pid, rootUri: pathToFileURL(bookshop).href, workspaceFolders: [{ uri: pathToFileURL(bookshop).href, name: 'bookshop' }], capabilities: {} });
            await connection.sendNotification('initialized', {});
            await connection.sendNotification('textDocument/didOpen', { textDocument: { uri: pathToFileURL(file).href, languageId: 'migql', version: 1, text } });
            // The names start with the first edit.
            await connection.sendNotification('textDocument/didChange', { textDocument: { uri: pathToFileURL(file).href, version: 2 }, contentChanges: [{ text }] });

            expect(await found).toBe('The table order_items does not exist when this part runs. Did you mean order_item?');
            await connection.sendRequest('shutdown');
            await connection.sendNotification('exit');
            expect(await ended).toBe(0);
        } finally {
            server.kill();
            fs.rmSync(file, { force: true });
            fs.rmSync(path.join(bookshop, '.migace', 'state'), { recursive: true, force: true });
        }
    }, 120_000);

    // M8.5-AC-07: the grammars are files of the package, and their runtime is a dependency of it.
    test('the language server of the package colours native SQL: the words of a statement, and those of PL/pgSQL in a do block', async () => {
        const file = path.join(bookshop, 'migrations', '20261206-0910-open-orders.migql.yaml');
        const text = ['migration: 20261206-0910-open-orders', 'uid: 01JG0000000000000000000010', 'parts:', '  - count:', '      native:', '        postgresql: |', '          do $$', '          begin',
            "              perform count(*) from orders where status = 'OPEN';", '          end', '          $$', ''].join('\n');
        fs.writeFileSync(file, text);
        const server = spawn(process.execPath, [path.join(installed, 'bin/mig.mjs'), 'ls', '--stdio'], { cwd: bookshop, env: environment() });
        const connection = createMessageConnection(new StreamMessageReader(server.stdout), new StreamMessageWriter(server.stdin));
        connection.listen();
        try {
            const { capabilities } = await connection.sendRequest<{ capabilities: { semanticTokensProvider: { legend: { tokenTypes: string[] } } } }>('initialize',
                { processId: process.pid, rootUri: pathToFileURL(bookshop).href, workspaceFolders: [{ uri: pathToFileURL(bookshop).href, name: 'bookshop' }], capabilities: {} });
            await connection.sendNotification('initialized', {});
            await connection.sendNotification('textDocument/didOpen', { textDocument: { uri: pathToFileURL(file).href, languageId: 'migql', version: 1, text } });

            const { data } = await connection.sendRequest<{ data: number[] }>('textDocument/semanticTokens/full', { textDocument: { uri: pathToFileURL(file).href } });

            const kinds = capabilities.semanticTokensProvider.legend.tokenTypes;
            const found: string[] = [];
            let [line, character] = [0, 0];
            for (let index = 0; index < data.length; index += 5) {
                character = data[index] === 0 ? character + data[index + 1] : data[index + 1];
                line += data[index];
                found.push(`${text.split('\n')[line].slice(character, character + data[index + 2])}: ${kinds[data[index + 3]]}`);
            }
            expect(found).toEqual(expect.arrayContaining(['do: keyword', 'begin: keyword', 'perform: keyword', 'from: keyword', 'orders: variable', "'OPEN': string", 'end: keyword']));
            await connection.sendRequest('shutdown');
            await connection.sendNotification('exit');
        } finally {
            server.kill();
            fs.rmSync(file, { force: true });
        }
    }, 120_000);

    test('mig compile writes the script that the repository expects, byte for byte but for the lines about its build, and its fingerprint file', () => {
        const { status, stderr } = mig('compile');

        expect(stderr).not.toContain(': error: ');
        expect(status).toBe(0);
        // Without the lines in which the script says when and from what it was built: the fingerprint leaves them out too.
        const written = fs.readFileSync(path.join(bookshop, 'build/migace/migration-script-pg.sql'), 'utf8');
        expect(written.split('\n').filter(line => !/^-- @migace (release|revision|built|migace|releases) /.test(line)).join('\n'))
            .toBe(fs.readFileSync(path.join(ROOT, 'tests/acceptance/expected/bookshop-migration-script-pg.sql'), 'utf8'));
        expect(written).toMatch(/\n-- @migace release after 1\.2\.1\n(-- @migace revision [^\n]+\n)?-- @migace built \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\n-- @migace migace \S+\n/);
        expect(JSON.parse(fs.readFileSync(path.join(bookshop, 'build/migace/migration-script-pg.json'), 'utf8'))).toMatchObject({ built: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/), format: 3 });
    });

    test('mig test proves the bookshop', () => {
        const { status, stdout } = mig('test');

        expect(stdout).toMatch(/^Proven with 1 baseline\.$/m);
        expect(status).toBe(0);
    });

    test('mig make finds nothing to write: the snippets of the bookshop reach its schema', () => {
        const { status, stdout, stderr } = mig('make', '--batch');

        expect(stderr).not.toContain(': error: ');
        expect(status).toBe(0);
        expect(stdout).toContain('Nothing to generate: the snippets reach schema/.');
    });

    test('mig release --dry-run lists the snippet that is not released yet, and writes nothing', () => {
        const { status, stdout } = mig('release', '1.3.0', '--dry-run');

        expect(status).toBe(0);
        expect(stdout).toContain('would write releases/1.3.0.yaml');
        expect(stdout).toContain('    20260907-1000-customer-email, 1 part');
        expect(fs.existsSync(path.join(bookshop, 'releases/1.3.0.yaml'))).toBe(false);
    });
});

// M9.1-AC-08
describe('The time of a command of the installed package', () => {
    /** The shortest of three runs of the command itself, without npx, in seconds. */
    function seconds(...args: string[]): number {
        const times = [1, 2, 3].map(() => {
            const started = process.hrtime.bigint();
            const { status } = spawnSync(process.execPath, [path.join(installed, 'bin/mig.mjs'), ...args], { cwd: bookshop, env: environment(), encoding: 'utf8' });
            expect(status).toBe(0);
            return Number(process.hrtime.bigint() - started) / 1e9;
        });
        return Math.min(...times);
    }

    test('mig --version takes at most half a second, and mig compile of the bookshop at most two seconds, on Linux', () => {
        const version = seconds('--version');
        const compile = seconds('compile');

        // The numbers of this run, for the journal. The workflow prints the file.
        fs.writeFileSync(path.join(ROOT, 'dist/package-times.txt'), `mig --version: ${version.toFixed(2)} s\nmig compile of the bookshop: ${compile.toFixed(2)} s\nmeasured on ${process.platform}, the shortest of three runs\n`);
        if (process.platform === 'linux') {
            holdsTheLimit('mig --version of the installed package', version * 1000, 500);
            holdsTheLimit('mig compile of the bookshop with the installed package', compile * 1000, 2000);
        }
    });

    test('mig --version loads the start alone: the file is small and brings none of the commands with it', () => {
        const start = fs.readFileSync(path.join(installed, 'out/start.js'), 'utf8');

        expect(start.length).toBeLessThan(5_000);
        // What it loads at once: modules of Node, and the small pieces that it shares with the commands, and what those load in turn.
        const loadedAtOnce = (file: string, seen = new Set<string>()): Set<string> => {
            const imports = [...fs.readFileSync(path.join(installed, 'out', file), 'utf8').matchAll(/^import\s*(?:[^"']*?\bfrom\s*)?["']\.\/([^"']+)["'];?$/gm)].map(found => found[1]);
            for (const each of imports.filter(name => !seen.has(name))) {
                seen.add(each);
                loadedAtOnce(each, seen);
            }
            return seen;
        };
        const pieces = [...loadedAtOnce('start.js')];
        expect(pieces.length).toBeGreaterThan(0);
        expect(pieces.every(piece => /^chunk-[A-Z0-9]{8}\.js$/.test(piece)), pieces.join(', ')).toBe(true);
        expect(pieces.reduce((sum, piece) => sum + fs.statSync(path.join(installed, 'out', piece)).size, 0)).toBeLessThan(10_000);
        expect(start).toMatch(/import\("\.\/main-[A-Z0-9]{8}\.js"\)/);

        // M8.1-AC-13: for mig ls the start loads the language server alone. Neither the commands nor the findings of mig
        // compile, which bring the generators with them, are loaded before the server answers.
        const lsMain = /import\("\.\/(ls-main-[A-Z0-9]{8}\.js)"\)/.exec(start)?.[1];
        expect(lsMain).toBeDefined();
        const withTheServer = [...loadedAtOnce(lsMain!)];
        expect(withTheServer.filter(piece => /^(main|ls-findings|ls-names|src)-/.test(piece))).toEqual([]);
    });
});

// M9.1-AC-04
describe('The script that the workflow runs where nothing of the repository is', () => {
    test('installs the package and uses it on a project that it writes itself', () => {
        const { status, stdout, stderr } = spawnSync(process.execPath, [path.join(ROOT, 'tests/package/alone.mjs'), PACKAGE], { cwd: folder, env: environment(), encoding: 'utf8' });

        expect(stderr).not.toContain('FAILED');
        expect(stdout).toContain('The package works alone.');
        expect(status).toBe(0);
    });

    test('fails when it is given no package', () => {
        const { status, stderr } = spawnSync(process.execPath, [path.join(ROOT, 'tests/package/alone.mjs')], { cwd: folder, env: environment(), encoding: 'utf8' });

        expect(status).toBe(2);
        expect(stderr).toBe('Usage: node alone.mjs <file of the package>\n');
    });
});
