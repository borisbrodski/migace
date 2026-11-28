import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

/** The machine setting that names the folder of an installed PostgreSQL. Its name is provisional. */
export const BINARIES_VARIABLE = 'MIGACE_POSTGRESQL_BINARIES';

/** The oldest major version that the PostgreSQL project still supports. MIG-Ace supports the same versions. */
export const OLDEST_SUPPORTED = 15;

/** An installed PostgreSQL: the folder of its programs, its version, and how it was found. */
export interface Installation {
    bin: string;
    version: string;
    foundBy: string;
}

/** What the search asks of the computer. Tests give a computer of their own. */
export interface Probe {
    platform: NodeJS.Platform;
    env: Record<string, string | undefined>;
    join: (...parts: string[]) => string;
    exists: (file: string) => boolean;
    /** The names in a folder; nothing if it is not there. */
    list: (folder: string) => string[];
    /** The output of a program, or nothing if it cannot be run. */
    run: (file: string, args: string[]) => string | undefined;
}

/** The download pages of the PostgreSQL project, which name the official sources for each system. */
const SOURCES: Partial<Record<NodeJS.Platform, string>> = {
    linux: 'https://www.postgresql.org/download/linux/',
    darwin: 'https://www.postgresql.org/download/macosx/',
    win32: 'https://www.postgresql.org/download/windows/',
};

/**
 * Finds the PostgreSQL that is installed on this computer. MIG-Ace brings none of its own.
 * The machine setting comes first, then the folder that `pg_config` names, then the usual places of the system,
 * the newest version first.
 */
export function findPostgresql(probe: Probe = thisComputer(), setting = probe.env[BINARIES_VARIABLE]): Installation {
    const programs = (folder: string) => ['initdb', 'pg_ctl', 'postgres'].map(name => probe.join(folder, probe.platform === 'win32' ? `${name}.exe` : name));
    const complete = (folder: string) => programs(folder).every(probe.exists);
    const found = (bin: string, foundBy: string): Installation => {
        const output = probe.run(programs(bin)[2], ['--version']) ?? '';
        return { bin, version: /(\d+(?:\.\d+)*)/.exec(output)?.[1] ?? 'unknown', foundBy };
    };
    if (setting) {
        const bin = [setting, probe.join(setting, 'bin')].find(complete);
        if (!bin) {
            throw new Error(`No PostgreSQL binaries in "${setting}". The folder must hold initdb, pg_ctl and postgres, directly or in "bin".`);
        }
        return found(bin, `the setting ${BINARIES_VARIABLE}`);
    }
    const fromPgConfig = probe.run('pg_config', ['--bindir'])?.trim();
    if (fromPgConfig && complete(fromPgConfig)) {
        return found(fromPgConfig, 'pg_config');
    }
    const usual = usualPlaces(probe).filter(complete);
    if (usual.length > 0) {
        return found(usual[0], 'a usual place of the system');
    }
    throw new Error('No PostgreSQL is installed on this computer. The tests on a real server need one. ' +
        `Install it from the source that the PostgreSQL project names: ${SOURCES[probe.platform] ?? 'https://www.postgresql.org/download/'} ` +
        `- or set ${BINARIES_VARIABLE} to the folder of an installed PostgreSQL.`);
}

/** The folders where the installers that the PostgreSQL project names put the programs, newest version first. */
function usualPlaces(probe: Probe): string[] {
    const versions = (folder: string, pattern: RegExp) => probe.list(folder)
        .map(name => ({ name, version: pattern.exec(name)?.[1] }))
        .filter((entry): entry is { name: string, version: string } => entry.version !== undefined)
        .sort((a, b) => compareVersions(b.version, a.version))
        .map(entry => entry.name);
    const each = (folder: string, pattern: RegExp, bin: (name: string) => string) => versions(folder, pattern).map(name => bin(probe.join(folder, name)));
    const number = /^(\d+(?:\.\d+)?)$/;
    switch (probe.platform) {
        case 'win32':
            return each(probe.join(probe.env.ProgramFiles ?? 'C:\\Program Files', 'PostgreSQL'), number, folder => probe.join(folder, 'bin'));
        case 'darwin':
            return [
                ...['/opt/homebrew/opt', '/usr/local/opt'].flatMap(folder => each(folder, /^postgresql@(\d+)$/, found => `${found}/bin`)),
                ...each('/Applications/Postgres.app/Contents/Versions', number, folder => `${folder}/bin`),
                ...each('/Library/PostgreSQL', number, folder => `${folder}/bin`),
            ];
        default:
            return [
                ...each('/usr/lib/postgresql', number, folder => `${folder}/bin`),
                ...each('/usr', /^pgsql-(\d+)$/, folder => `${folder}/bin`),
                '/usr/local/pgsql/bin',
            ];
    }
}

function compareVersions(a: string, b: string): number {
    const [x, y] = [a, b].map(version => version.split('.').map(Number));
    for (let index = 0; index < Math.max(x.length, y.length); index++) {
        const difference = (x[index] ?? 0) - (y[index] ?? 0);
        if (difference !== 0) {
            return difference;
        }
    }
    return 0;
}

/** The real computer. */
export function thisComputer(): Probe {
    return {
        platform: process.platform,
        env: process.env,
        join: path.join,
        exists: file => fs.existsSync(file),
        list: folder => {
            try {
                return fs.readdirSync(folder);
            } catch {
                return [];
            }
        },
        run: (file, args) => {
            try {
                return execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
            } catch {
                return undefined;
            }
        },
    };
}
