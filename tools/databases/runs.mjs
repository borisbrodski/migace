// Which databases MIG-Ace generates for, and whether each plays the cases of a renamed column on a real server.
import * as fs from 'node:fs';
import * as path from 'node:path';

/** The databases that MIG-Ace generates statements for: the folders of its generators. */
export function databases(generators) {
    return fs.readdirSync(generators, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
}

/**
 * Why a database has no run of the cases of a renamed column, or nothing. The run is a test of the server stage,
 * `renamed-column-<database>.test.ts`, that plays every case of the list in `core/`.
 */
export function missingRun(database, tests) {
    const file = path.join(tests, `renamed-column-${database}.test.ts`);
    if (!fs.existsSync(file)) {
        return `${database}: there is no ${path.basename(file)} in the tests of the server stage. Every database plays the cases of a renamed column on a real server.`;
    }
    const text = fs.readFileSync(file, 'utf8');
    const plays = /RENAMED_COLUMN_CASES\s*\.map\(/.test(text) && /playRenamedColumnCase\(/.test(text);
    return plays ? undefined : `${database}: ${path.basename(file)} does not play every case of RENAMED_COLUMN_CASES with playRenamedColumnCase.`;
}
