#!/usr/bin/env node
// Builds the npm package "migace": dist/migace-<version>.tgz. The packages of the workspace and the libraries they
// use are bundled into it; the dependencies that carry WebAssembly stay dependencies, with exact versions and a lock.
// Usage: node tools/package.mjs   (npm run package builds the workspace first)
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { bundledPackages, DEPENDENCIES, manifestOf, shrinkwrapOf } from './package/package.mjs';
import { readVersion } from './version/version.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = path.join(root, 'dist');
const folder = path.join(dist, 'package');
const inRoot = (...parts) => path.join(root, ...parts);
const inPackage = (...parts) => path.join(folder, ...parts);
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const copy = (from, to) => {
    fs.mkdirSync(path.dirname(inPackage(to)), { recursive: true });
    fs.copyFileSync(inRoot(from), inPackage(to));
};

const version = readVersion(root);
const lock = json(inRoot('package-lock.json'));
const manifest = manifestOf(version, lock);

fs.rmSync(folder, { recursive: true, force: true });
fs.mkdirSync(folder, { recursive: true });

// The code: one entry that answers --version alone, and the commands in pieces that are loaded when they are needed.
const { metafile } = await build({
    // The run of the parts of a snippet is an entry too: the thread of the databases loads it by its name.
    entryPoints: { 'start': inRoot('cli/out/start.js'), 'part-states': inRoot('databases/postgresql/out/part-states.js') },
    outdir: inPackage('out'),
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    external: DEPENDENCIES.flatMap(name => [name, `${name}/*`]),
    // Only the tests of the repository start a PostgreSQL server; the command works on PGlite.
    alias: { pg: inRoot('tools/package/pg-stub.mjs') },
    // A bundled CommonJS library asks for "require", which a module does not have.
    banner: { js: "import { createRequire as migaceCreateRequire } from 'node:module'; const require = migaceCreateRequire(import.meta.url);" },
    chunkNames: '[name]-[hash]',
    legalComments: 'none',
    metafile: true,
    absWorkingDir: root,
    logLevel: 'warning',
});

copy('cli/bin/mig.mjs', 'bin/mig.mjs');
copy('cli/bin/node-version.mjs', 'bin/node-version.mjs');
// The thread of the databases of the language server is a file of its own, which the bundled code starts by its name.
copy('databases/postgresql/worker/pglite-worker.mjs', 'out/pglite-worker.mjs');
copy('migql/schema/migql.schema.json', 'schemas/migql.schema.json');
copy('migql/schema/release.schema.json', 'schemas/release.schema.json');
// The grammars for the colours of native SQL, which the language server loads when it colours the first native text.
for (const file of fs.readdirSync(inRoot('migql/grammars'))) {
    copy(`migql/grammars/${file}`, `grammars/${file}`);
}
copy('LICENSE', 'LICENSE');
copy('LICENSE-GENERATED-OUTPUT.md', 'LICENSE-GENERATED-OUTPUT.md');
copy('NOTICE', 'NOTICE');
copy('tools/package/README.md', 'README.md');

// The licences of the code that is now part of the package.
const bundled = bundledPackages(metafile).map(place => {
    const { name, version: bundledVersion, license } = json(inRoot(place, 'package.json'));
    const file = fs.readdirSync(inRoot(place)).find(each => /^(licen[sc]e|copying)(\.(md|txt))?$/i.test(each));
    return { name, version: bundledVersion, license, text: file ? fs.readFileSync(inRoot(place, file), 'utf8').trim() : `The package has no licence file. Its package.json names the licence: ${license}.` };
});
fs.writeFileSync(inPackage('THIRD-PARTY-LICENSES.txt'), [
    'The code of these packages is bundled into the package migace.',
    '',
    ...bundled.map(each => `- ${each.name} ${each.version}: ${each.license}`),
    '',
    ...bundled.flatMap(each => ['='.repeat(78), `${each.name} ${each.version}`, '='.repeat(78), '', each.text, '']),
].join('\n'));

fs.writeFileSync(inPackage('package.json'), `${JSON.stringify(manifest, undefined, 2)}\n`);
fs.writeFileSync(inPackage('npm-shrinkwrap.json'), `${JSON.stringify(shrinkwrapOf(manifest, lock), undefined, 2)}\n`);

const windows = process.platform === 'win32';
const packed = spawnSync(windows ? 'npm.cmd' : 'npm', ['pack', '--pack-destination', dist, '--json'], { cwd: folder, encoding: 'utf8', shell: windows });
if (packed.status !== 0) {
    console.error(packed.stderr);
    process.exit(1);
}
const [{ filename, size, unpackedSize, files }] = JSON.parse(packed.stdout);
console.log(`wrote dist/${filename}: ${files.length} files, ${(size / 1024).toFixed(0)} kB packed, ${(unpackedSize / 1024).toFixed(0)} kB unpacked`);
console.log(`  bundled: ${bundled.map(each => each.name).join(', ')}`);
