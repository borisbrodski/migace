import { findPostgresql, OLDEST_SUPPORTED } from '../../src/installation.js';

/**
 * Runs once before the tests on a real server. It says which installed PostgreSQL they use.
 * On a computer without one it fails, so that no test is left out without a word.
 */
export function setup(): void {
    const installation = findPostgresql();
    if (Number(installation.version.split('.')[0]) < OLDEST_SUPPORTED) {
        throw new Error(`PostgreSQL ${installation.version} from ${installation.bin} is no longer supported by the PostgreSQL project. ` +
            `Install ${OLDEST_SUPPORTED} or newer, or set MIGACE_POSTGRESQL_BINARIES to the folder of one.`);
    }
    process.stdout.write(`\nPostgreSQL ${installation.version} from ${installation.bin}, found by ${installation.foundBy}\n\n`);
}
