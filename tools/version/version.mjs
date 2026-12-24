// The one version of MIG-Ace. The file version.txt at the root of the repository holds it; the packages of the
// workspace and the lock of the dependencies repeat it, and the Java build reads it.
import * as fs from 'node:fs';
import * as path from 'node:path';

/** The packages of the workspace, by their folders. */
export const PACKAGES = ['core', 'migql', 'databases/postgresql', 'cli'];

/** The extension for VS Code: a project of its own, with a lock of its own. */
export const EXTENSION = 'editors/vscode';

/** The projects of the repository that hold the schemas of `mig schemas`: each schema says which version wrote it. */
export const SCHEMA_PROJECTS = ['examples/bookshop', 'samples/plain-java/migace', 'samples/spring-boot-bookshop/src/main/migace'];

const VERSION = /^\d+\.\d+\.\d+(-dev)?$/;

/** The version of the repository at a folder. */
export function readVersion(root) {
    return fs.readFileSync(path.join(root, 'version.txt'), 'utf8').trim();
}

/** The version as a Maven artifact has it: between two releases it is a snapshot. */
export function mavenVersion(version) {
    return version.replace(/-dev$/, '-SNAPSHOT');
}

/** Writes another version into version.txt, every package of the workspace, the lock of the dependencies, the extension for VS Code, the chart for Kubernetes, and the schemas of the projects of the repository. */
export function writeVersion(root, version) {
    if (!VERSION.test(version)) {
        throw new Error(`"${version}" is no version of MIG-Ace. Write three numbers, such as 0.1.0, or 0.2.0-dev between two releases.`);
    }
    // Only the line of the version changes: the files keep their form.
    const inPackage = text => text.replace(/^( {2}"version": ")[^"]*(")/m, `$1${version}$2`);
    for (const folder of PACKAGES) {
        const file = path.join(root, folder, 'package.json');
        fs.writeFileSync(file, inPackage(fs.readFileSync(file, 'utf8')));
    }
    const lockFile = path.join(root, 'package-lock.json');
    const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
    for (const folder of PACKAGES) {
        lock.packages[folder].version = version;
    }
    fs.writeFileSync(lockFile, `${JSON.stringify(lock, undefined, 2)}\n`);
    // The extension for VS Code: its manifest, and the two places of its lock that repeat the version of the manifest.
    const manifest = path.join(root, EXTENSION, 'package.json');
    fs.writeFileSync(manifest, inPackage(fs.readFileSync(manifest, 'utf8')));
    const extensionLockFile = path.join(root, EXTENSION, 'package-lock.json');
    const extensionLock = JSON.parse(fs.readFileSync(extensionLockFile, 'utf8'));
    extensionLock.version = version;
    extensionLock.packages[''].version = version;
    fs.writeFileSync(extensionLockFile, `${JSON.stringify(extensionLock, undefined, 2)}\n`);
    // The chart for Kubernetes is an artifact of MIG-Ace, and the example chart names it as a dependency.
    const inChart = (file, line) => {
        const chart = path.join(root, 'clients/kubernetes', file);
        fs.writeFileSync(chart, fs.readFileSync(chart, 'utf8').replace(line, `$1${version}`));
    };
    inChart('chart/migace/Chart.yaml', /^(version: ).*$/m);
    inChart('example/bookshop/Chart.yaml', /^( {2}- name: migace\n {4}version: ).*$/m);
    // A schema of a project names the version that wrote it; a project with schemas of another version gets a warning.
    for (const project of SCHEMA_PROJECTS) {
        const folder = path.join(root, project, '.migace/schemas');
        for (const file of fs.existsSync(folder) ? fs.readdirSync(folder).filter(each => each.endsWith('.schema.json')) : []) {
            const schema = path.join(folder, file);
            fs.writeFileSync(schema, fs.readFileSync(schema, 'utf8').replace(/^( {2}"\$comment": "Written by \\"mig schemas\\" of MIG-Ace )\S+(\. )/m, `$1${version}$2`));
        }
    }
    fs.writeFileSync(path.join(root, 'version.txt'), `${version}\n`);
}
