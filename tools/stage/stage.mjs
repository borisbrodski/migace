// The staging folder of MIG-Ace: every artifact as a stranger would get it, before anything is published.
// build/staging/npm/ holds the npm package as a file, build/staging/vscode/ the extension for VS Code as a file, and
// build/staging/maven/ is a Maven repository as files.
import * as fs from 'node:fs';
import * as path from 'node:path';

export const GROUP = 'org/openbrod/migace';
const SUMS = ['md5', 'sha1', 'sha256', 'sha512'];
const ARTIFACT = ['.jar', '-sources.jar', '-javadoc.jar', '.pom'];

/** The Maven artifacts of a release, and the files of each without its checksums. */
export const mavenArtifacts = [
    { artifact: 'migace-check', files: ARTIFACT },
    // The runner is published with the download of a host, which the Gradle plugin takes by these coordinates.
    { artifact: 'migace-runner', files: [...ARTIFACT, '-download.zip', '-download.tar.gz'] },
    { artifact: 'migace-gradle-plugin', files: ARTIFACT },
    // The marker lets a build name the plugin by its id: plugins { id("org.openbrod.migace") version "…" }.
    { artifact: 'org.openbrod.migace.gradle.plugin', files: ['.pom'] },
];

/** The version of the Maven artifacts for a version of the repository: between two releases it is a snapshot. */
export function mavenVersion(version) {
    return version.replace(/-dev$/, '-SNAPSHOT');
}

function filesIn(folder, base = folder) {
    if (!fs.existsSync(folder)) {
        return [];
    }
    return fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(folder, entry.name);
        return entry.isDirectory() ? filesIn(full, base) : [path.relative(base, full).replace(/\\/g, '/')];
    });
}

/**
 * The files of a staging folder, as paths from it. A snapshot is published with the time of its build in the names
 * of its files; here they have the version in place of it, so that a list does not change from build to build.
 */
export function staged(folder, version) {
    const maven = mavenVersion(version);
    const base = maven.replace(/-SNAPSHOT$/, '');
    return filesIn(folder).map(file => file.replace(new RegExp(`-${base.replace(/\./g, '\\.')}-\\d{8}\\.\\d{6}-\\d+`), `-${maven}`)).sort();
}

/** The download of a host, as files of a staging folder: the runner as a folder, packed as a zip and as a tar, with the version of the Maven artifacts. */
export function downloads(version) {
    return ['.zip', '.tar.gz'].map(ending => `runner/migace-runner-${mavenVersion(version)}${ending}`);
}

/** What a complete staging folder holds for a version: the npm package, the extension for VS Code, and every Maven file with its checksums. */
export function expectedIn(version) {
    const maven = mavenVersion(version);
    return [
        `npm/migace-${version}.tgz`,
        `vscode/migace-${version}.vsix`,
        ...downloads(version),
        ...mavenArtifacts.flatMap(({ artifact, files }) => files.flatMap(ending => {
            const file = `maven/${GROUP}/${artifact}/${maven}/${artifact}-${maven}${ending}`;
            return [file, ...SUMS.map(sum => `${file}.${sum}`)];
        })),
    ];
}

/** The files that a staging folder lacks for a version. */
export function missingFrom(folder, version) {
    const there = new Set(staged(folder, version));
    return expectedIn(version).filter(file => !there.has(file));
}

/** What Maven Central asks of every POM, beyond the coordinates. */
const POM_ELEMENTS = ['name', 'description', 'url', 'licenses', 'developers', 'scm'];

/**
 * What a public release needs and the staging folder lacks, one sentence each. The staging is for trying the
 * artifacts out; a release to Maven Central, to npm and to the marketplace of VS Code asks for more, and some of it
 * only the owner can give. `extensionManifest` is the package.json of the extension for VS Code.
 */
export function releaseGaps(folder, version, extensionManifest) {
    const gaps = [];
    if (mavenVersion(version) !== version) {
        gaps.push(`The version ${version} is a version between two releases. Maven Central and a release on npm take a version without -dev: node tools/version.mjs <version>.`);
    }
    const there = staged(folder, version);
    const signed = there.filter(file => file.startsWith('maven/') && !new RegExp(`\\.(${SUMS.join('|')})$`).test(file) && !file.endsWith('.asc') && !file.endsWith('maven-metadata.xml'));
    const unsigned = signed.filter(file => !there.includes(`${file}.asc`));
    if (signed.length > 0 && unsigned.length === signed.length) {
        gaps.push('No file has a signature (.asc). Maven Central takes only signed files; the signing key is the owner\'s.');
    } else {
        gaps.push(...unsigned.map(file => `The file ${file} has no signature (.asc).`));
    }
    if (extensionManifest !== undefined && extensionManifest.repository === undefined) {
        gaps.push('The manifest of the extension for VS Code names no repository. The marketplace asks for one; it is the owner\'s to give.');
    }
    for (const { artifact } of mavenArtifacts) {
        const pom = filesIn(path.join(folder, 'maven', GROUP, artifact, mavenVersion(version))).find(file => file.endsWith('.pom'));
        if (pom === undefined) {
            continue;
        }
        const text = fs.readFileSync(path.join(folder, 'maven', GROUP, artifact, mavenVersion(version), pom), 'utf8');
        for (const element of POM_ELEMENTS) {
            if (!new RegExp(`<${element}>`).test(text)) {
                gaps.push(`The POM of ${artifact} has no <${element}>. Maven Central asks for it.`);
            }
        }
    }
    return gaps;
}
