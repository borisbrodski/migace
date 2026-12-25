#!/usr/bin/env node
// Fills the staging folder build/staging/ with every artifact of MIG-Ace, as a stranger would get them:
// the npm package as a file in npm/, the extension for VS Code as a file in vscode/, and a Maven repository as files
// in maven/ with the start check, the runner, the Gradle plugin and its marker, and the download of a host in runner/.
// Then it says what a public release needs and the staging lacks.
// Usage: npm run stage (it builds the npm package first). Needs a JDK.
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloads, missingFrom, releaseGaps, staged } from './stage/stage.mjs';
import { readVersion } from './version/version.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const staging = path.join(root, 'build', 'staging');
const version = readVersion(root);

fs.rmSync(staging, { recursive: true, force: true });
fs.mkdirSync(path.join(staging, 'npm'), { recursive: true });
const packed = path.join(root, 'dist', `migace-${version}.tgz`);
if (!fs.existsSync(packed)) {
    console.error(`The npm package ${path.relative(root, packed)} is not built. Run "npm run package" first; "npm run stage" does both.`);
    process.exit(1);
}
fs.copyFileSync(packed, path.join(staging, 'npm', path.basename(packed)));

// The extension for VS Code: its tools are installed from its own lock, it is built with the npm package as its
// language server, and packed.
const extension = path.join(root, 'editors/vscode');
const windows = process.platform === 'win32';
for (const [program, args] of [
    [windows ? 'npm.cmd' : 'npm', ['ci', '--no-audit', '--no-fund']],
    [process.execPath, ['build.mjs']],
    [process.execPath, ['pack.mjs', path.join(staging, 'vscode', `migace-${version}.vsix`)]],
]) {
    const ran = spawnSync(program, args, { cwd: extension, stdio: 'inherit', shell: windows && program !== process.execPath });
    if (ran.status !== 0) {
        process.exit(ran.status ?? 1);
    }
}

for (const project of ['clients/java', 'clients/gradle']) {
    const published = spawnSync(process.execPath, [path.join(root, 'tools/java.mjs'), '--in', project, 'publishAllPublicationsToStagingRepository'], { cwd: root, stdio: 'inherit' });
    if (published.status !== 0) {
        process.exit(published.status ?? 1);
    }
}

// The download of a host: the build of the runner packs it, and the staging folder gets both forms.
const packedDownloads = spawnSync(process.execPath, [path.join(root, 'tools/java.mjs'), '--in', 'clients/java', 'downloadZip', 'downloadTar'], { cwd: root, stdio: 'inherit' });
if (packedDownloads.status !== 0) {
    process.exit(packedDownloads.status ?? 1);
}
for (const file of downloads(version)) {
    fs.mkdirSync(path.dirname(path.join(staging, file)), { recursive: true });
    fs.copyFileSync(path.join(root, 'clients/java/build/distributions', path.basename(file)), path.join(staging, file));
}

const missing = missingFrom(staging, version);
if (missing.length > 0) {
    console.error(`The staging folder ${path.relative(root, staging)} lacks ${missing.length} of its files. Without a JDK the Maven artifacts are not built.`);
    missing.forEach(file => console.error(`  ${file}`));
    process.exit(1);
}
const files = staged(staging, version);
console.log(`Staged ${version} in ${path.relative(root, staging)}: ${files.length} files.`);
console.log(`  npm/migace-${version}.tgz`);
console.log(`  vscode/migace-${version}.vsix`);
downloads(version).forEach(file => console.log(`  ${file}`));
for (const folder of new Set(files.filter(file => file.startsWith('maven/') && file.endsWith('.pom')).map(file => path.posix.dirname(file)))) {
    console.log(`  ${folder}/`);
}
const gaps = releaseGaps(staging, version, JSON.parse(fs.readFileSync(path.join(extension, 'package.json'), 'utf8')));
console.log(gaps.length === 0 ? 'A public release lacks nothing that this check knows.' : 'A public release needs more than the staging has:');
gaps.forEach(gap => console.log(`  - ${gap}`));
