import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { fileURLToPath } from 'node:url';
import { findPostgresql, type Probe, thisComputer } from '../src/installation.js';

/** A computer with the given files. `pg_config --bindir` answers `bindir`; `postgres --version` answers from `versions`. */
function computer(platform: NodeJS.Platform, files: string[], options: { bindir?: string, versions?: Record<string, string>, env?: Record<string, string> } = {}): Probe {
    const join = platform === 'win32' ? path.win32.join : path.posix.join;
    const all = new Set(files);
    return {
        platform,
        env: options.env ?? {},
        join,
        exists: file => all.has(file),
        list: folder => [...new Set(files.filter(file => file.startsWith(folder + (platform === 'win32' ? '\\' : '/')))
            .map(file => file.substring(folder.length + 1).split(/[\\/]/)[0]))],
        run: (file, args) => {
            if (file === 'pg_config' && args[0] === '--bindir') {
                return options.bindir;
            }
            if (args[0] === '--version') {
                const folder = file.substring(0, file.lastIndexOf(platform === 'win32' ? '\\' : '/'));
                return options.versions?.[folder] ? `postgres (PostgreSQL) ${options.versions[folder]}` : undefined;
            }
            return undefined;
        },
    };
}

const binaries = (folder: string, windows = false) => ['initdb', 'pg_ctl', 'postgres'].map(name => (windows ? `${folder}\\${name}.exe` : `${folder}/${name}`));

// M4.4-AC-27
describe('The PostgreSQL that the temporary server uses', () => {
    test('is first the folder of the machine setting', () => {
        const probe = computer('linux', [...binaries('/opt/pg/bin'), ...binaries('/usr/lib/postgresql/18/bin')],
            { env: { MIGACE_POSTGRESQL_BINARIES: '/opt/pg' }, bindir: '/usr/lib/postgresql/18/bin', versions: { '/opt/pg/bin': '17.2' } });

        expect(findPostgresql(probe)).toEqual({ bin: '/opt/pg/bin', version: '17.2', foundBy: 'the setting MIGACE_POSTGRESQL_BINARIES' });
    });

    test('a machine setting that names a folder without PostgreSQL is an error, not a reason to look elsewhere', () => {
        const probe = computer('linux', binaries('/usr/lib/postgresql/18/bin'), { env: { MIGACE_POSTGRESQL_BINARIES: '/no/such/folder' } });

        expect(() => findPostgresql(probe)).toThrow('No PostgreSQL binaries in "/no/such/folder". The folder must hold initdb, pg_ctl and postgres, directly or in "bin".');
    });

    test('then the folder that pg_config names', () => {
        const probe = computer('linux', [...binaries('/usr/lib/postgresql/17/bin'), ...binaries('/usr/lib/postgresql/18/bin')],
            { bindir: '/usr/lib/postgresql/17/bin', versions: { '/usr/lib/postgresql/17/bin': '17.6' } });

        expect(findPostgresql(probe)).toEqual({ bin: '/usr/lib/postgresql/17/bin', version: '17.6', foundBy: 'pg_config' });
    });

    test('a pg_config of the client alone, without a server beside it, is passed over', () => {
        const probe = computer('linux', ['/usr/bin/pg_config', ...binaries('/usr/lib/postgresql/18/bin')],
            { bindir: '/usr/bin', versions: { '/usr/lib/postgresql/18/bin': '18.1' } });

        expect(findPostgresql(probe).bin).toBe('/usr/lib/postgresql/18/bin');
    });

    test.each([
        ['linux', ['/usr/lib/postgresql/15/bin', '/usr/lib/postgresql/18/bin'], '/usr/lib/postgresql/18/bin'],
        ['linux', ['/usr/pgsql-16/bin', '/usr/pgsql-17/bin'], '/usr/pgsql-17/bin'],
        ['linux', ['/usr/local/pgsql/bin'], '/usr/local/pgsql/bin'],
        ['darwin', ['/opt/homebrew/opt/postgresql@16/bin', '/opt/homebrew/opt/postgresql@18/bin'], '/opt/homebrew/opt/postgresql@18/bin'],
        ['darwin', ['/usr/local/opt/postgresql@17/bin'], '/usr/local/opt/postgresql@17/bin'],
        ['darwin', ['/Applications/Postgres.app/Contents/Versions/18/bin'], '/Applications/Postgres.app/Contents/Versions/18/bin'],
        ['darwin', ['/Library/PostgreSQL/17/bin'], '/Library/PostgreSQL/17/bin'],
    ] as const)('then the usual places of the system, the newest version first: %s %j', (platform, folders, expected) => {
        const probe = computer(platform, folders.flatMap(folder => binaries(folder)), { versions: { [expected]: '18.0' } });

        expect(findPostgresql(probe)).toEqual({ bin: expected, version: '18.0', foundBy: 'a usual place of the system' });
    });

    test('on Windows, the folder of the installer of the PostgreSQL project, newest version first', () => {
        const probe = computer('win32', [...binaries('C:\\Program Files\\PostgreSQL\\16\\bin', true), ...binaries('C:\\Program Files\\PostgreSQL\\18\\bin', true)],
            { env: { ProgramFiles: 'C:\\Program Files' }, versions: { 'C:\\Program Files\\PostgreSQL\\18\\bin': '18.1' } });

        expect(findPostgresql(probe)).toEqual({ bin: 'C:\\Program Files\\PostgreSQL\\18\\bin', version: '18.1', foundBy: 'a usual place of the system' });
    });

    test('versions are compared as numbers, not as text', () => {
        const probe = computer('linux', [...binaries('/usr/lib/postgresql/9.6/bin'), ...binaries('/usr/lib/postgresql/18/bin')], { versions: { '/usr/lib/postgresql/18/bin': '18.1' } });

        expect(findPostgresql(probe).bin).toBe('/usr/lib/postgresql/18/bin');
    });
});

describe('Details of the search', () => {
    test('a folder with only some of the three programs is passed over', () => {
        const probe = computer('linux', ['/usr/lib/postgresql/19/bin/initdb', ...binaries('/usr/lib/postgresql/18/bin')], { versions: { '/usr/lib/postgresql/18/bin': '18.1' } });

        expect(findPostgresql(probe).bin).toBe('/usr/lib/postgresql/18/bin');
    });

    test('the folder of pg_config is read without the line end that the program prints', () => {
        const probe = computer('linux', binaries('/usr/lib/postgresql/17/bin'), { bindir: '/usr/lib/postgresql/17/bin\n', versions: { '/usr/lib/postgresql/17/bin': '17.6' } });

        expect(findPostgresql(probe)).toMatchObject({ bin: '/usr/lib/postgresql/17/bin', foundBy: 'pg_config' });
    });

    test.each([['17.10', '17.10'], ['9.6.24', '9.6.24'], [undefined, 'unknown']])('the version %s is read as %s', (written, read) => {
        const probe = computer('linux', binaries('/usr/lib/postgresql/17/bin'), { versions: written ? { '/usr/lib/postgresql/17/bin': written } : {} });

        expect(findPostgresql(probe).version).toBe(read);
    });

    test.each([
        ['linux', '/usr/lib/postgresql', ['18', 'pg19', '20-old', '19.x'], '/usr/lib/postgresql/18/bin'],
        ['linux', '/usr', ['pgsql-17', 'mypgsql-19', 'pgsql-19x'], '/usr/pgsql-17/bin'],
        ['darwin', '/opt/homebrew/opt', ['postgresql@17', 'postgresql@19-old', 'xpostgresql@19'], '/opt/homebrew/opt/postgresql@17/bin'],
    ] as const)('only folders named by a version count: %s %s %j', (platform, parent, names, expected) => {
        const probe = computer(platform, names.flatMap(name => binaries(`${parent}/${name}/bin`)), { versions: { [expected]: '17.0' } });

        expect(findPostgresql(probe).bin).toBe(expected);
    });

    test.each([
        [['15', '15.1'], '15.1'],
        [['15.2', '15.10'], '15.10'],
        [['15.1', '15'], '15.1'],
    ])('versions of different length are compared part by part: %j gives %s', (names, expected) => {
        const probe = computer('linux', names.flatMap(name => binaries(`/usr/lib/postgresql/${name}/bin`)), { versions: {} });

        expect(findPostgresql(probe).bin).toBe(`/usr/lib/postgresql/${expected}/bin`);
    });

    test('on Windows without the setting ProgramFiles, the usual folder is C:\\Program Files', () => {
        const probe = computer('win32', binaries('C:\\Program Files\\PostgreSQL\\17\\bin', true), { env: {} });

        expect(findPostgresql(probe).bin).toBe('C:\\Program Files\\PostgreSQL\\17\\bin');
    });

    test('on another system the message names the general download page', () => {
        expect(() => findPostgresql(computer('freebsd', []))).toThrow('names: https://www.postgresql.org/download/ - or set');
    });
});

// M4.4-AC-28
describe('A computer without PostgreSQL', () => {
    test.each([
        ['linux', 'https://www.postgresql.org/download/linux/'],
        ['darwin', 'https://www.postgresql.org/download/macosx/'],
        ['win32', 'https://www.postgresql.org/download/windows/'],
    ] as const)('%s: the error names the official source for the system and the machine setting', (platform, source) => {
        expect(() => findPostgresql(computer(platform, []))).toThrow(
            `No PostgreSQL is installed on this computer. The tests on a real server need one. Install it from the source that the PostgreSQL project names: ${source} ` +
            '- or set MIGACE_POSTGRESQL_BINARIES to the folder of an installed PostgreSQL.');
    });
});

describe('The probe of this computer', () => {
    const probe = thisComputer();

    test('finds files and folders, and lists nothing for a folder that is not there', () => {
        const here = path.dirname(fileURLToPath(import.meta.url));

        expect(probe.exists(path.join(here, 'installation.test.ts'))).toBe(true);
        expect(probe.exists(path.join(here, 'no-such-file'))).toBe(false);
        expect(probe.list(here)).toContain('installation.test.ts');
        expect(probe.list(path.join(here, 'no-such-folder'))).toEqual([]);
        expect(probe.join('a', 'b')).toBe(path.join('a', 'b'));
        expect(probe.platform).toBe(process.platform);
    });

    test('runs a program and gives its output, and nothing for a program that is not there', () => {
        expect(probe.run(process.execPath, ['--version'])?.trim()).toBe(process.version);
        expect(probe.run('no-such-program-of-migace', ['--version'])).toBeUndefined();
    });
});
