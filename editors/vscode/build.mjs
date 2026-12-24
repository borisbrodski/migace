// Builds the extension: its code and the code of its tests in VS Code as one file each, and the language server that
// the extension brings, which is the npm package of MIG-Ace with its dependencies.
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = path.join(here, '../..');
const version = fs.readFileSync(path.join(root, 'version.txt'), 'utf8').trim();

const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['vscode'], sourcemap: false, logLevel: 'warning' };
await build({ ...common, entryPoints: [path.join(here, 'src/extension.ts')], outfile: path.join(here, 'out/extension.js') });
await build({ ...common, entryPoints: [path.join(here, 'test/e2e/suite/index.ts')], outfile: path.join(here, 'out/test/index.js') });

// The server: the package as "npm run package" built it, installed into the folder server/ with its dependencies.
const packed = path.join(root, 'dist', `migace-${version}.tgz`);
const server = path.join(here, 'server');
const stamp = path.join(server, 'installed-from.txt');
if (!fs.existsSync(packed)) {
    console.error(`There is no ${path.relative(root, packed)}. Build it first: npm run package`);
    process.exit(1);
}
const made = `${fs.statSync(packed).size} ${fs.statSync(packed).mtimeMs}`;
if (!fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== made) {
    fs.rmSync(server, { recursive: true, force: true });
    fs.mkdirSync(server, { recursive: true });
    fs.writeFileSync(path.join(server, 'package.json'), '{ "private": true }\n');
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const installed = spawnSync(npm, ['install', packed, '--no-audit', '--no-fund', '--omit=dev', '--no-package-lock'], { cwd: server, stdio: 'inherit', shell: process.platform === 'win32' });
    if (installed.status !== 0) {
        process.exit(installed.status ?? 1);
    }
    fs.writeFileSync(stamp, made);
}
