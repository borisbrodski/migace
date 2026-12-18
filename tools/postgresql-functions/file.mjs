// The text of migql/generators/postgresql/built-in-functions.ts. tools/postgresql-functions.mjs writes it.

/** "15.20" of "15.20 (Ubuntu 15.20-1.pgdg22.04+1)", the setting server_version. */
export function minorOf(serverVersion) {
    return serverVersion.split(' ')[0];
}

export function majorOf(serverVersion) {
    return Number(minorOf(serverVersion).split('.')[0]);
}

/** The file: the names of each major version, and the exact version of the server that gave them. */
export function listsFile(lists, writtenFrom) {
    const versions = Object.keys(lists).map(Number).sort((a, b) => a - b);
    return [
        '// Written by tools/postgresql-functions.mjs from the catalogue of each version. Do not change it by hand.',
        '',
        '/** The names of the functions and procedures in pg_catalog, for each major version of PostgreSQL that has a list. */',
        'export const BUILT_IN_FUNCTIONS: Record<number, readonly string[]> = {',
        ...versions.map(version => `    ${version}: [\n${chunks(lists[version]).map(line => `        ${line}`).join('\n')}\n    ],`),
        '};',
        '',
        '/** The version of the server that each list was written from. A minor release may add a name. */',
        'export const WRITTEN_FROM: Record<number, string> = {',
        ...versions.map(version => `    ${version}: '${writtenFrom[version]}',`),
        '};',
        '',
    ].join('\n');
}

/** The names, quoted, as lines of at most 140 characters. */
function chunks(names) {
    const lines = [];
    let line = '';
    for (const name of names.map(each => `'${each}',`)) {
        if (line.length + name.length + 1 > 132) {
            lines.push(line);
            line = '';
        }
        line = line === '' ? name : `${line} ${name}`;
    }
    return line === '' ? lines : [...lines, line];
}
