#!/usr/bin/env node
// Runs Gradle tasks of a Gradle project of the repository with its wrapper: the Java runner in clients/java, or
// with "--in <folder>" another one, such as the Gradle plugin in clients/gradle.
// Without a JDK the tasks are left out with a message, and the command succeeds: the rest of the build needs no Java.
// Usage: node tools/java.mjs [--in <folder>] <task> [<task> …]
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const given = process.argv.slice(2);
const project = given[0] === '--in' ? given[1] : 'clients/java';
const tasks = given[0] === '--in' ? given.slice(2) : given;
const windows = process.platform === 'win32';
const folder = fileURLToPath(new URL(`../${project}`, import.meta.url));
if (!fs.existsSync(path.join(folder, 'gradlew'))) {
    console.error(`${project} has no Gradle wrapper.`);
    process.exit(2);
}
const hasJdk = spawnSync('java', ['-version'], { shell: windows }).status === 0;
if (!hasJdk) {
    console.log(`No JDK found: the Java tasks "${tasks.join(' ')}" in ${project} are left out.`);
    process.exit(0);
}
const result = spawnSync(windows ? 'gradlew.bat' : './gradlew', ['--console=plain', '-q', ...tasks], { cwd: folder, stdio: 'inherit', shell: windows });
process.exit(result.status ?? 1);
