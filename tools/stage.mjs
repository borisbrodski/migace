#!/usr/bin/env node
// Fills the staging folder build/staging/ with every artifact of MIG-Ace, as a stranger would get them:
// the npm package as a file in npm/, and a Maven repository as files in maven/ with the start check, the runner,
// the Gradle plugin and its marker. Then it says what a public release needs and the staging lacks.
// Usage: npm run stage (it builds the npm package first). Needs a JDK.
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { missingFrom, releaseGaps, staged } from './stage/stage.mjs';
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

for (const project of ['clients/java', 'clients/gradle']) {
    const published = spawnSync(process.execPath, [path.join(root, 'tools/java.mjs'), '--in', project, 'publishAllPublicationsToStagingRepository'], { cwd: root, stdio: 'inherit' });
    if (published.status !== 0) {
        process.exit(published.status ?? 1);
    }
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
for (const folder of new Set(files.filter(file => file.startsWith('maven/') && file.endsWith('.pom')).map(file => path.posix.dirname(file)))) {
    console.log(`  ${folder}/`);
}
const gaps = releaseGaps(staging, version);
console.log(gaps.length === 0 ? 'A public release lacks nothing that this check knows.' : 'A public release needs more than the staging has:');
gaps.forEach(gap => console.log(`  - ${gap}`));
