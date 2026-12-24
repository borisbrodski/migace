// Runs the tests of the extension in a real VS Code, which is downloaded once into .vscode-test/. VS Code is started
// twice: with a copy of the bookshop as its workspace, and with a project that has nothing of MIG-Ace. The workspaces,
// the settings of VS Code and its extensions are temporary folders, removed at the end.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTests } from '@vscode/test-electron';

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
const other = path.join(temporary, 'other');
fs.mkdirSync(path.join(other, 'deploy'), { recursive: true });
fs.writeFileSync(path.join(other, 'deploy/values.yaml'), 'replicas: 3\nimage: registry.example.org/bookshop:1.3.0\n');

const SUITES = [['bookshop', bookshop], ['other', other]];
let code = 0;
try {
    for (const [suite, workspace] of SUITES) {
        const failed = await runTests({
            version: process.env.MIGACE_VSCODE_VERSION ?? 'stable',
            // A folder for the download of VS Code that several copies of the repository share, such as those of the break series.
            ...(process.env.MIGACE_VSCODE_CACHE ? { cachePath: process.env.MIGACE_VSCODE_CACHE } : {}),
            extensionDevelopmentPath: here,
            extensionTestsPath: path.join(here, 'out/test/index.js'),
            launchArgs: [workspace, '--disable-extensions', '--disable-workspace-trust', '--user-data-dir', path.join(temporary, `u${SUITES.findIndex(each => each[0] === suite)}`), '--extensions-dir', path.join(temporary, 'x')],
            extensionTestsEnv: { MIGACE_E2E_SUITE: suite, MIGACE_E2E_WORKSPACE: workspace, MIGACE_E2E_INSTALLED: installed, MIGACE_E2E_ROLLING: rolling, ...(process.env.MIGACE_E2E_DEBUG ? { MIGACE_E2E_DEBUG: '1' } : {}) },
        }).then(() => 0, error => {
            console.error(error instanceof Error ? error.message : error);
            return 1;
        });
        code = code || failed;
    }
} finally {
    fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(code);
