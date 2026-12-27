import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const TOOL = fileURLToPath(new URL('../java.mjs', import.meta.url));

// M4.3-AC-17
test('without a JDK the Java tasks are left out with a message, and the command succeeds', () => {
    const result = spawnSync(process.execPath, [TOOL, 'test'], { env: { PATH: '', JAVA_HOME: '' }, encoding: 'utf8' });

    expect(result.stdout).toContain('No JDK found: the Java tasks "test" in clients/java are left out.');
    expect(result.status).toBe(0);
});

// M4.4-AC-31
test('"npm test" runs no Java tests and needs no network; "npm run test:java" runs them', () => {
    const scripts = (JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8')) as { scripts: Record<string, string> }).scripts;

    expect(scripts.test).not.toMatch(/java|gradle/);
    expect(scripts['test:java']).toBe('node tools/java.mjs check');
});

// M9.3-AC-10
test('the tasks of another Gradle project, such as the Gradle plugin, are named with --in', () => {
    const result = spawnSync(process.execPath, [TOOL, '--in', 'clients/gradle', 'check'], { env: { PATH: '', JAVA_HOME: '' }, encoding: 'utf8' });

    expect(result.stdout).toContain('No JDK found: the Java tasks "check" in clients/gradle are left out.');
    expect(result.status).toBe(0);
});

// M9.3-AC-10
test('a folder without a Gradle project is refused', () => {
    const result = spawnSync(process.execPath, [TOOL, '--in', 'clients/contract', 'check'], { encoding: 'utf8' });

    expect(result.stderr).toContain('clients/contract has no Gradle wrapper.');
    expect(result.status).toBe(2);
});

// M9.3-AC-10, M9.3-AC-12
test('"npm run test:gradle" builds the npm package and checks the Gradle plugin with it; the workflow runs it on every system', () => {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const scripts = (JSON.parse(fs.readFileSync(`${root}package.json`, 'utf8')) as { scripts: Record<string, string> }).scripts;
    const workflow = fs.readFileSync(`${root}.github/workflows/build.yml`, 'utf8');
    const build = workflow.slice(workflow.indexOf('  build:'), workflow.indexOf('  package-alone:'));

    // The plugin has a task that takes the download of a host by the coordinates of the runner: the runner is published for its tests first.
    expect(scripts['test:gradle']).toBe('npm run package && node tools/java.mjs --in clients/java publishAllPublicationsToTestRepository && node tools/java.mjs --in clients/gradle check');
    expect(scripts.test).not.toMatch(/gradle/);
    expect(build).toContain('os: [ubuntu-latest, windows-latest, macos-latest]');
    expect(build).toContain('      - run: node tools/counted.mjs gradle npm run test:gradle\n');
    // The libraries of both Gradle projects are kept between runs.
    expect(build).toContain('cache-dependency-path: |\n            clients/java/*.gradle\n            clients/gradle/*.gradle.kts\n');
});

// M9.3-AC-15
test('one job of the nightly run downloads a Node from nodejs.org with the plugin, on the three systems, and no other test does', () => {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const workflow = fs.readFileSync(`${root}.github/workflows/build.yml`, 'utf8');
    const job = workflow.slice(workflow.indexOf('  node-download:'));
    const build = fs.readFileSync(`${root}clients/gradle/build.gradle.kts`, 'utf8');

    expect(workflow).toContain('  node-download:');
    expect(job).toContain("if: github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'");
    expect(job).toContain('os: [ubuntu-latest, windows-latest, macos-latest]');
    expect(job).toContain('node tools/java.mjs --in clients/gradle downloadTest');
    // The tests of every push leave the tag "download" out.
    expect(build).toContain('useJUnitPlatform { includeTags("functional"); excludeTags("download") }');
    expect(build).toContain('useJUnitPlatform { includeTags("download") }');
});

// M9.3-AC-12
test('the check of the Gradle plugin holds its coverage limits, and its mutation run has a threshold', () => {
    const build = fs.readFileSync(fileURLToPath(new URL('../../clients/gradle/build.gradle.kts', import.meta.url)), 'utf8');

    expect(build).toMatch(/limit \{ counter = "LINE"; minimum = "0\.9\d"\.toBigDecimal\(\) \}/);
    expect(build).toMatch(/limit \{ counter = "BRANCH"; minimum = "0\.9\d"\.toBigDecimal\(\) \}/);
    expect(build).toContain('tasks.check { dependsOn(tasks.jacocoTestCoverageVerification) }');
    expect(build).toContain('tasks.check { dependsOn(functionalTest) }');
    expect(Number(/mutationThreshold\.set\((\d+)\)/.exec(build)?.[1])).toBeGreaterThanOrEqual(85);
});

// M9.2-AC-12
test('the coverage limits and the mutation run of the Java runner count the classes of the start check too', () => {
    const build = fs.readFileSync(fileURLToPath(new URL('../../clients/java/build.gradle', import.meta.url)), 'utf8');

    expect(build.match(/sourceSets sourceSets\.startCheck/g)?.length).toBe(2);
    expect(build).toContain('mainSourceSets = [sourceSets.main, sourceSets.startCheck]');
    expect(build).toMatch(/limit \{ counter = 'LINE'; minimum = 0\.9\d \}/);
    expect(build).toContain('check.dependsOn jacocoTestCoverageVerification');
});
