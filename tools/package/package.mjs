// What the package "migace" is made of: its manifest, the lock of its dependencies, and the notices of the code that
// is bundled into it. tools/package.mjs builds the package with these.

/**
 * The dependencies of the package. They carry WebAssembly and files of their own, so npm installs them; every
 * other package that the code needs is bundled into it.
 */
export const DEPENDENCIES = ['@electric-sql/pglite', '@electric-sql/pglite-tools', 'libpg-query', 'web-tree-sitter'];

/** What the package holds, besides its manifest. */
const FILES = ['bin/', 'out/', 'schemas/', 'grammars/', 'README.md', 'LICENSE', 'LICENSE-GENERATED-OUTPUT.md', 'NOTICE', 'THIRD-PARTY-LICENSES.txt', 'npm-shrinkwrap.json'];

/**
 * The package.json of the package. The dependencies have the exact versions of the lock of the repository: the
 * versions that the tests ran with. It has no script, so an install runs nothing of MIG-Ace.
 */
export function manifestOf(version, lock) {
    return {
        name: 'migace',
        version,
        description: 'MIG-Ace: schema migrations for PostgreSQL and Hibernate, written from the difference to an older database and proven on a database with data.',
        license: 'Apache-2.0',
        homepage: 'https://migace.openbrod.org',
        repository: { type: 'git', url: 'git+https://github.com/borisbrodski/migace.git' },
        keywords: ['migration', 'schema', 'postgresql', 'hibernate'],
        type: 'module',
        bin: { mig: 'bin/mig.mjs', migace: 'bin/mig.mjs' },
        engines: { node: '>=22' },
        files: FILES,
        dependencies: Object.fromEntries(DEPENDENCIES.map(name => [name, lock.packages[`node_modules/${name}`].version])),
    };
}

/**
 * The lock that the package brings, npm-shrinkwrap.json: every dependency and what it needs in turn, each taken
 * from the lock of the repository as it is, so that every user gets the versions that the tests ran with.
 */
export function shrinkwrapOf(manifest, lock) {
    const found = new Map();
    // npm looks for a dependency next to the package that needs it, then in every folder above.
    const placeOf = (from, name) => {
        for (let folder = from; ; folder = folder.slice(0, Math.max(folder.lastIndexOf('/node_modules/'), 0))) {
            const place = `${folder === '' ? '' : `${folder}/`}node_modules/${name}`;
            if (lock.packages[place]) {
                return place;
            }
            if (folder === '') {
                return undefined;
            }
        }
    };
    const take = (place, needs) => {
        for (const name of Object.keys(needs)) {
            const at = placeOf(place, name);
            if (at === undefined) {
                throw new Error(`The lock of the repository has no package "${name}", which ${place === '' ? 'the package' : place} needs.`);
            }
            if (found.has(at)) {
                continue;
            }
            const entry = lock.packages[at];
            if (entry.hasInstallScript) {
                throw new Error(`${at} runs a script at its install. The package migace brings no dependency that does.`);
            }
            found.set(at, entry);
            take(at, { ...entry.dependencies, ...entry.peerDependencies });
        }
    };
    take('', manifest.dependencies);
    const own = Object.fromEntries(['name', 'version', 'license', 'dependencies', 'bin', 'engines'].filter(key => manifest[key] !== undefined).map(key => [key, manifest[key]]));
    const byPlace = [...found].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return { name: manifest.name, version: manifest.version, lockfileVersion: 3, requires: true, packages: { '': own, ...Object.fromEntries(byPlace) } };
}

/** The packages whose code the bundler took, by their folders, from the list of its input files. */
export function bundledPackages(metafile) {
    const folders = new Set();
    for (const file of Object.keys(metafile.inputs)) {
        const at = file.lastIndexOf('node_modules/');
        if (at >= 0) {
            const [first, second] = file.slice(at + 'node_modules/'.length).split('/');
            folders.add(file.slice(0, at) + 'node_modules/' + (first.startsWith('@') ? `${first}/${second}` : first));
        }
    }
    return [...folders].sort();
}
