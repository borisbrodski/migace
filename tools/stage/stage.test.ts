import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
// @ts-expect-error A plain script without types.
import { mavenArtifacts, missingFrom, releaseGaps, staged } from './stage.mjs';
import { temporaryFolder } from '../testing/temporary-folder.js';

const root = fileURLToPath(new URL('../../', import.meta.url));

const POM = (artifact: string, more = '') => `<project>
  <groupId>org.openbrod.migace</groupId><artifactId>${artifact}</artifactId><version>0.1.0</version>
  <name>MIG-Ace</name><description>A text.</description><url>https://migace.openbrod.org</url>
  <licenses><license><name>Apache License, Version 2.0</name></license></licenses>
  <scm><url>https://github.com/borisbrodski/migace</url></scm>${more}
</project>`;

const folders: string[] = [];

afterAll(() => folders.splice(0).forEach(folder => fs.rmSync(folder, { recursive: true, force: true })));

/** A staging folder as `npm run stage` fills it, for a version; a snapshot has the time of its build in the names of its files. */
function staging(version: string, change: (files: Map<string, string>) => void = () => undefined): string {
    const folder = temporaryFolder('migace-staging-');
    folders.push(folder);
    const maven = version.replace('-dev', '-SNAPSHOT');
    const inFile = maven.replace('-SNAPSHOT', '-20261222.101500-1');
    const files = new Map<string, string>();
    files.set(`npm/migace-${version}.tgz`, 'package');
    files.set(`vscode/migace-${version}.vsix`, 'extension');
    files.set(`runner/migace-runner-${maven}.zip`, 'download');
    files.set(`runner/migace-runner-${maven}.tar.gz`, 'download');
    for (const artifact of ['migace-check', 'migace-runner', 'migace-gradle-plugin']) {
        for (const ending of ['.jar', '-sources.jar', '-javadoc.jar']) {
            files.set(`maven/org/openbrod/migace/${artifact}/${maven}/${artifact}-${inFile}${ending}`, 'jar');
        }
        files.set(`maven/org/openbrod/migace/${artifact}/${maven}/${artifact}-${inFile}.pom`, POM(artifact));
    }
    for (const ending of ['-download.zip', '-download.tar.gz']) {
        files.set(`maven/org/openbrod/migace/migace-runner/${maven}/migace-runner-${inFile}${ending}`, 'download');
    }
    const marker = 'org.openbrod.migace.gradle.plugin';
    files.set(`maven/org/openbrod/migace/${marker}/${maven}/${marker}-${inFile}.pom`, POM(marker));
    for (const file of [...files.keys()].filter(name => name.startsWith('maven/'))) {
        for (const sum of ['md5', 'sha1', 'sha256', 'sha512']) {
            files.set(`${file}.${sum}`, 'sum');
        }
    }
    change(files);
    for (const [file, text] of files) {
        fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
        fs.writeFileSync(path.join(folder, file), text);
    }
    return folder;
}

// M9.4-AC-01
describe('The staging folder', () => {
    test('has the npm package and four Maven artifacts: the check, the runner, the Gradle plugin and its marker', () => {
        expect(mavenArtifacts.map((each: { artifact: string, files: string[] }) => `${each.artifact}: ${each.files.join(' ')}`)).toEqual([
            'migace-check: .jar -sources.jar -javadoc.jar .pom',
            'migace-runner: .jar -sources.jar -javadoc.jar .pom -download.zip -download.tar.gz',
            'migace-gradle-plugin: .jar -sources.jar -javadoc.jar .pom',
            'org.openbrod.migace.gradle.plugin: .pom',
        ]);
    });

    test('is complete when every artifact has its files, each with its checksums; a snapshot is read without the time in its file names', () => {
        expect(missingFrom(staging('0.1.0'), '0.1.0')).toEqual([]);
        expect(missingFrom(staging('0.1.0-dev'), '0.1.0-dev')).toEqual([]);
        expect(staged(staging('0.1.0-dev'), '0.1.0-dev')).toContain('maven/org/openbrod/migace/migace-check/0.1.0-SNAPSHOT/migace-check-0.1.0-SNAPSHOT-sources.jar');
    });

    // M9.6-AC-13
    test('has the download of a host, the runner as a folder, as a zip and as a tar with the version of the Maven artifacts', () => {
        expect(staged(staging('0.1.0-dev'), '0.1.0-dev')).toEqual(expect.arrayContaining(['runner/migace-runner-0.1.0-SNAPSHOT.tar.gz', 'runner/migace-runner-0.1.0-SNAPSHOT.zip']));
        const folder = staging('0.1.0', files => {
            files.delete('runner/migace-runner-0.1.0.tar.gz');
        });

        expect(missingFrom(folder, '0.1.0')).toEqual(['runner/migace-runner-0.1.0.tar.gz']);
    });

    test('names every file that is missing: the package, a JAR, a POM, a checksum', () => {
        const folder = staging('0.1.0', files => {
            files.delete('npm/migace-0.1.0.tgz');
            files.delete('maven/org/openbrod/migace/migace-check/0.1.0/migace-check-0.1.0-javadoc.jar');
            files.delete('maven/org/openbrod/migace/org.openbrod.migace.gradle.plugin/0.1.0/org.openbrod.migace.gradle.plugin-0.1.0.pom');
            files.delete('maven/org/openbrod/migace/migace-runner/0.1.0/migace-runner-0.1.0.jar.sha512');
        });

        expect(missingFrom(folder, '0.1.0')).toEqual([
            'npm/migace-0.1.0.tgz',
            'maven/org/openbrod/migace/migace-check/0.1.0/migace-check-0.1.0-javadoc.jar',
            'maven/org/openbrod/migace/migace-runner/0.1.0/migace-runner-0.1.0.jar.sha512',
            'maven/org/openbrod/migace/org.openbrod.migace.gradle.plugin/0.1.0/org.openbrod.migace.gradle.plugin-0.1.0.pom',
        ]);
    });

    // M8.1-AC-12
    test('has the extension for VS Code as a file, which is named when it is missing', () => {
        const folder = staging('0.1.0-dev', files => files.delete('vscode/migace-0.1.0-dev.vsix'));

        expect(missingFrom(folder, '0.1.0-dev')).toEqual(['vscode/migace-0.1.0-dev.vsix']);
        expect(staged(staging('0.1.0'), '0.1.0')).toContain('vscode/migace-0.1.0.vsix');
    });

    test('the artifacts of another version do not count', () => {
        expect(missingFrom(staging('0.1.0'), '0.2.0').length).toBeGreaterThan(10);
    });
});

// M9.4-AC-02
describe('What a public release needs and the staging lacks', () => {
    test('a version that is no snapshot, a signature for every file, and in every POM the developers', () => {
        expect(releaseGaps(staging('0.1.0-dev'), '0.1.0-dev')).toEqual([
            'The version 0.1.0-dev is a version between two releases. Maven Central and a release on npm take a version without -dev: node tools/version.mjs <version>.',
            'No file has a signature (.asc). Maven Central takes only signed files; the signing key is the owner\'s.',
            'The POM of migace-check has no <developers>. Maven Central asks for it.',
            'The POM of migace-runner has no <developers>. Maven Central asks for it.',
            'The POM of migace-gradle-plugin has no <developers>. Maven Central asks for it.',
            'The POM of org.openbrod.migace.gradle.plugin has no <developers>. Maven Central asks for it.',
        ]);
    });

    // M8.1: the marketplace of VS Code asks for the address of the sources, and the owner gives it with the first release.
    test('for the extension for VS Code: the repository that its manifest does not name', () => {
        const gaps = (manifest: object) => releaseGaps(staging('0.1.0-dev'), '0.1.0-dev', manifest).filter((gap: string) => gap.includes('extension'));

        expect(gaps({ name: 'migace', publisher: 'openbrod' })).toEqual(['The manifest of the extension for VS Code names no repository. The marketplace asks for one; it is the owner\'s to give.']);
        expect(gaps({ name: 'migace', repository: { type: 'git', url: 'https://example.org/migace.git' } })).toEqual([]);
        // Without a manifest nothing is said about it: the other gaps are as before.
        expect(releaseGaps(staging('0.1.0-dev'), '0.1.0-dev').filter((gap: string) => gap.includes('extension'))).toEqual([]);
    });

    test('a release that is signed and whose POMs are complete lacks nothing', () => {
        const folder = staging('0.1.0', files => {
            for (const [file, text] of [...files]) {
                if (file.endsWith('.pom')) {
                    files.set(file, text.replace('</project>', '<developers><developer><name>A developer</name></developer></developers></project>'));
                }
                if (file.startsWith('maven/') && !/\.(md5|sha1|sha256|sha512)$/.test(file)) {
                    files.set(`${file}.asc`, 'signature');
                }
            }
        });

        expect(releaseGaps(folder, '0.1.0')).toEqual([]);
    });

    test('every element that Maven Central asks of a POM is checked, and a file without a signature is named', () => {
        const folder = staging('0.1.0', files => {
            for (const [file, text] of [...files]) {
                if (file.startsWith('maven/') && !/\.(md5|sha1|sha256|sha512)$/.test(file) && !file.endsWith('migace-check-0.1.0.jar')) {
                    files.set(`${file}.asc`, 'signature');
                }
                if (file.endsWith('.pom')) {
                    files.set(file, text.replace('</project>', '<developers><developer><name>A developer</name></developer></developers></project>'));
                }
            }
            const pom = 'maven/org/openbrod/migace/migace-runner/0.1.0/migace-runner-0.1.0.pom';
            files.set(pom, files.get(pom)!.replace(/<licenses>.*<\/licenses>/, '').replace(/<description>.*<\/description>/, ''));
        });

        expect(releaseGaps(folder, '0.1.0')).toEqual([
            'The file maven/org/openbrod/migace/migace-check/0.1.0/migace-check-0.1.0.jar has no signature (.asc).',
            'The POM of migace-runner has no <description>. Maven Central asks for it.',
            'The POM of migace-runner has no <licenses>. Maven Central asks for it.',
        ]);
    });
});

// M9.4-AC-01
test('"npm run stage" builds the npm package first, and its folder is no part of the repository', () => {
    const { scripts } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };

    expect(scripts.stage).toBe('npm run package && node tools/stage.mjs');
    expect(scripts.test).not.toMatch(/stage/);
    expect(fs.readFileSync(path.join(root, '.gitignore'), 'utf8').split(/\r?\n/)).toContain('/build/');
});
