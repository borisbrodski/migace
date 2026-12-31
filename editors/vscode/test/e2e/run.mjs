// Runs the tests of the extension in a real VS Code, which is downloaded once into .vscode-test/. VS Code is started
// twice: with a copy of the bookshop as its workspace, and with a project that has nothing of MIG-Ace. The workspaces,
// the settings of VS Code and its extensions are temporary folders, removed at the end.
//
// With "--vsix <file> --workspace <folder>" it tests the packed extension as a stranger gets it: the file is
// installed into a VS Code that has no other extension, and that VS Code opens a copy of the folder.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { downloadAndUnzipVSCode, resolveCliArgsFromVSCodeExecutablePath, runTests } from '@vscode/test-electron';

const here = fileURLToPath(new URL('../..', import.meta.url));
const root = path.join(here, '../..');
// Short names: VS Code opens a socket in the folder of its settings, and on macOS the path of a socket takes 103 characters at most.
const temporary = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'mv-'));

const bookshop = path.join(temporary, 'bookshop');
fs.cpSync(path.join(root, 'examples/bookshop'), bookshop, { recursive: true });
// A project that has the npm package installed: the same package that the extension brings, so nothing is downloaded.
const installed = path.join(temporary, 'installed', 'bookshop');
fs.cpSync(path.join(root, 'examples/bookshop'), installed, { recursive: true });
fs.symlinkSync(path.join(here, 'server/node_modules'), path.join(installed, 'node_modules'), 'junction');
// A project with rolling upgrades, whose one snippet drops a table in the phase start.
const rolling = path.join(temporary, 'rolling');
for (const [file, text] of Object.entries({
    'migace.yaml': 'ha:\n  enabled: true\n',
    'schema/10-tables.sql': 'create table orders (id bigint primary key);\n',
    'migrations/20261206-0900-drop-archive.migql.yaml': 'migration: 20261206-0900-drop-archive\nuid: 01JG0000000000000000000007\nparts:\n  - drop-archive:\n      do: drop table order_archive\n',
})) {
    fs.mkdirSync(path.dirname(path.join(rolling, file)), { recursive: true });
    fs.writeFileSync(path.join(rolling, file), text);
}
// A copy of the bookshop that its suite makes a git repository with two branches.
const branches = path.join(temporary, 'branches');
fs.cpSync(path.join(root, 'examples/bookshop'), branches, { recursive: true });
// One folder with several projects, as a window of an editor has them: two copies of the bookshop, of which the
// second has a table that the first does not have; a project inside the folder of the first; and snippets in a
// folder that is no project.
const several = path.join(temporary, 'several');
for (const shop of ['shop-a', 'shop-b']) {
    fs.cpSync(path.join(root, 'examples/bookshop'), path.join(several, shop), { recursive: true });
}
fs.appendFileSync(path.join(several, 'shop-b/schema/101-generated.sql'), '\ncreate table shelf (\n  id bigint not null,\n  floor integer,\n  primary key (id)\n);\n');
fs.writeFileSync(path.join(several, 'shop-b/migrations/20261206-0900-shelf.migql.yaml'),
    'migration: 20261206-0900-shelf\nuid: 01JG0000000000000000000011\nparts:\n  - part-1:\n      do: create table shelf (id bigint not null, constraint shelf_pkey primary key (id))\n');
for (const [file, text] of Object.entries({
    'shop-a/tools/inner/migace.yaml': 'ha:\n  enabled: true\n',
    'shop-a/tools/inner/schema/10-tables.sql': 'create table parcel (id bigint primary key);\n',
    'shop-a/tools/inner/migrations/20261206-0900-drop-old.migql.yaml': 'migration: 20261206-0900-drop-old\nuid: 01JG0000000000000000000021\nparts:\n  - drop-old:\n      do: drop table parcel_old\n',
    'loose/migrations/20261206-0900-alone.migql.yaml': 'migration: 20261206-0900-alone\nuid: 01JG0000000000000000000031\nparts:\n  - part-1:\n      do: alter table orders add column note varchar(10)\n',
})) {
    fs.mkdirSync(path.dirname(path.join(several, file)), { recursive: true });
    fs.writeFileSync(path.join(several, file), text);
}
const other = path.join(temporary, 'other');
fs.mkdirSync(path.join(other, 'deploy'), { recursive: true });
fs.writeFileSync(path.join(other, 'deploy/values.yaml'), 'replicas: 3\nimage: registry.example.org/bookshop:1.3.0\n');

const option = name => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const vsix = option('--vsix');
// Which VS Code, and where its download is kept: a folder that several copies of the repository can share, such as those of the break series.
const download = { version: process.env.MIGACE_VSCODE_VERSION ?? 'stable', ...(process.env.MIGACE_VSCODE_CACHE ? { cachePath: process.env.MIGACE_VSCODE_CACHE } : { cachePath: path.join(here, '.vscode-test') }) };
const extensions = path.join(temporary, 'x');

/**
 * The VS Code of the tests, found and downloaded once, before any suite. Its server does not answer now and then: on
 * 2026-12-25 a suite never started in the workflow because the question for the version failed, and the run went on
 * with the next suite. A suite that never started says nothing about the extension, so the download is tried again.
 */
let downloaded;
async function vscode() {
    for (let attempt = 1; downloaded === undefined; attempt++) {
        try {
            downloaded = await downloadAndUnzipVSCode(download);
        } catch (error) {
            console.error(`VS Code could not be found or downloaded, try ${attempt} of 3: ${error instanceof Error ? error.message || error.name : String(error)}`);
            if (attempt === 3) {
                throw error;
            }
            await pause(15_000);
        }
    }
    return downloaded;
}

/** Installs the packed extension into the folder of extensions of the test, with the command of VS Code itself. */
async function sampleWithThePackedExtension() {
    const [cli, ...args] = resolveCliArgsFromVSCodeExecutablePath(await vscode());
    const install = spawnSync(cli, [...args, '--install-extension', path.resolve(vsix), '--extensions-dir', extensions, '--user-data-dir', path.join(temporary, 'u0')],
        { encoding: 'utf8', shell: process.platform === 'win32' });
    console.log((install.stdout + install.stderr).trim());
    if (install.status !== 0) {
        throw new Error(`VS Code did not install ${vsix}.`);
    }
    const sample = path.join(temporary, 'sample');
    fs.cpSync(path.resolve(option('--workspace')), sample, { recursive: true, filter: source => !['build', '.gradle', 'node_modules'].includes(path.basename(source)) });
    return sample;
}

// MIGACE_E2E_ONLY names one suite, for a developer who works on it.
const SUITES = (vsix ? [['sample', await sampleWithThePackedExtension()]] : [['bookshop', bookshop], ['other', other], ['branches', branches], ['several', several]])
    .filter(([suite]) => !process.env.MIGACE_E2E_ONLY || suite === process.env.MIGACE_E2E_ONLY);
const version = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8')).version;
let code = 0;
try {
    for (const [suite, workspace] of SUITES) {
        const failed = await runTests({
            vscodeExecutablePath: await vscode(),
            // The packed extension is installed already; the tests then belong to an extension that has nothing of its own.
            extensionDevelopmentPath: vsix ? path.join(here, 'test/e2e/driver') : here,
            extensionTestsPath: path.join(here, 'out/test/index.js'),
            launchArgs: [workspace, ...(vsix ? [] : ['--disable-extensions']), '--disable-workspace-trust', '--user-data-dir', path.join(temporary, `u${SUITES.findIndex(each => each[0] === suite)}`), '--extensions-dir', extensions],
            extensionTestsEnv: { MIGACE_E2E_SUITE: suite, MIGACE_E2E_WORKSPACE: workspace, MIGACE_E2E_INSTALLED: installed, MIGACE_E2E_ROLLING: rolling, MIGACE_E2E_VERSION: version, MIGACE_E2E_EXTENSIONS: extensions, ...(process.env.MIGACE_E2E_DEBUG ? { MIGACE_E2E_DEBUG: '1' } : {}) },
        }).then(() => 0, error => {
            console.error(`The suite ${suite} failed: ${error instanceof Error ? error.message || error.name : String(error)}`);
            return 1;
        });
        code = code || failed;
    }
} finally {
    fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(code);
