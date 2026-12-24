// Packs the extension as a .vsix file: node pack.mjs <file>. "node build.mjs" comes first. The file holds the
// extension, the language server with its dependencies, the licence of MIG-Ace and those of the bundled code. It is
// packed from a folder of its own, so that nothing of the tests and of the tools gets into it.
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = path.join(here, '../..');
const [target] = process.argv.slice(2);
if (target === undefined) {
    console.error('Usage: node pack.mjs <file of the .vsix>');
    process.exit(2);
}
for (const needed of ['out/extension.js', 'out/THIRD-PARTY-LICENSES.txt', 'server/node_modules/migace/bin/mig.mjs']) {
    if (!fs.existsSync(path.join(here, needed))) {
        console.error(`There is no ${needed}. Build the extension first: node build.mjs`);
        process.exit(1);
    }
}

const folder = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'migace-vsix-'));
try {
    const copy = (from, to = from) => fs.cpSync(path.join(here, from), path.join(folder, to), { recursive: true, dereference: true });
    for (const file of ['package.json', 'README.md', 'language-configuration.json', 'syntaxes', 'out/extension.js', 'server/node_modules']) {
        copy(file);
    }
    copy('out/THIRD-PARTY-LICENSES.txt', 'THIRD-PARTY-LICENSES.txt');
    for (const file of ['LICENSE', 'NOTICE']) {
        fs.copyFileSync(path.join(root, file), path.join(folder, file));
    }
    fs.mkdirSync(path.dirname(path.resolve(target)), { recursive: true });
    // The manifest names no repository yet: the owner gives it with the first release.
    const packed = spawnSync(process.execPath, [path.join(here, 'node_modules/@vscode/vsce/vsce'), 'package', '--no-dependencies', '--allow-missing-repository', '--out', path.resolve(target)],
        { cwd: folder, encoding: 'utf8' });
    if (packed.status !== 0) {
        console.error(packed.stdout + packed.stderr);
        process.exit(packed.status ?? 1);
    }
    console.log(`packed ${path.relative(process.cwd(), path.resolve(target))}: ${(fs.statSync(path.resolve(target)).size / 1024 / 1024).toFixed(1)} MB`);
} finally {
    fs.rmSync(folder, { recursive: true, force: true });
}
