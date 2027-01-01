import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { folderWith, mig, temporaryFolder } from './support.js';

/** `mig config` in a project with the given files; the result without the line about PGlite. */
async function config(files: Record<string, string>, options: { env?: Record<string, string>, home?: string, cwd?: string, args?: string[] } = {}) {
    const folder = folderWith({ 'migace.yaml': '', ...files });
    const result = await mig(['config', ...(options.args ?? [])], { cwd: options.cwd ? path.join(folder, options.cwd) : folder, env: options.env, home: options.home });
    return { ...result, rows: settingRows(result.stdout), folder };
}

/** The lines of `mig config` as [name, value, source]. */
function settingRows(stdout: string): string[][] {
    return stdout.split('\n').filter(line => /^\S+ {2,}\S/.test(line) && !line.startsWith('MIG-Ace')).map(line => line.trim().split(/ {2,}/));
}

const DEFAULTS = [
    // M7.10 choice 3
    ['name', 'none', 'default'],
    ['dialects', 'postgresql', 'default'],
    ['postgresql.version', '18', 'default'],
    ['postgresql.schema', 'public', 'default'],
    // M7.21-AC-22
    ['postgresql.native-sql.standard-conforming-strings', 'on', 'default'],
    // M7.39-AC-06
    ['postgresql.time-zone', 'UTC', 'default'],
    ['schema', 'schema/', 'default'],
    ['migrations', 'migrations/', 'default'],
    ['baselines', 'baselines/', 'default'],
    ['releases', 'releases/', 'default'],
    ['archive', 'archive/', 'default'],
    ['ledger.prefix', 'mig_', 'default'],
    // M7.8, choice 1
    ['ha.enabled', 'false', 'default'],
    // M7.9-AC-01, M7.9-AC-15
    ['ha.baseline', 'none', 'default'],
    ['ha.max-releases', '7', 'default'],
    ['ha.triggers.track', 'true', 'default'],
    ['ha.triggers.allowed', 'none', 'default'],
    ['ha.triggers.unknown', 'warning', 'default'],
    ['color', 'auto', 'default'],
    ['llm.endpoint', 'none', 'default'],
    ['llm.model', 'none', 'default'],
    ['llm.api-key', 'none', 'default'],
    ['llm.timeout', '300', 'default'],
    ['llm.context-length', '8000', 'default'],
    ['make.doc', 'short', 'default'],
    // M8.2-AC-08
    ['editor.schema-state', 'on', 'default'],
    ['editor.schema-state-seconds', '30', 'default'],
    ['editor.schema-state-memory', '2048', 'default'],
];

// M5.1-AC-09
describe('The project folder', () => {
    test('is the current folder or the nearest folder above it with migace.yaml', async () => {
        const { code, rows } = await config({ 'migrations/x.txt': '', 'migace.yaml': 'postgresql:\nmigrations: snippets/\n', 'snippets/deeper/x.txt': '' }, { cwd: 'snippets/deeper' });

        expect(code).toBe(0);
        expect(rows).toContainEqual(['migrations', 'snippets/', 'migace.yaml']);
    });

    test('is named by --project', async () => {
        const project = folderWith({ 'migace.yaml': 'postgresql:\n  schema: shop\n' });

        const { code, stdout } = await mig(['config', '--project', project]);

        expect(code).toBe(0);
        expect(settingRows(stdout)).toContainEqual(['postgresql.schema', 'shop', 'migace.yaml']);
    });

    // M7.21-AC-22
    test.each([['off', 'off'], ['false', 'off'], ['on', 'on'], ['true', 'on'], ['"off"', 'off']])('the way native SQL reads a backslash is written as %s and is %s', async (written, value) => {
        const project = folderWith({ 'migace.yaml': `postgresql:\n  native-sql:\n    standard-conforming-strings: ${written}\n` });

        const { code, stdout } = await mig(['config', '--project', project]);

        expect(code).toBe(0);
        expect(settingRows(stdout)).toContainEqual(['postgresql.native-sql.standard-conforming-strings', value, 'migace.yaml']);
    });

    test('named by --project must have migace.yaml', async () => {
        const { code, stderr } = await mig(['config', '--project', 'elsewhere'], { cwd: folderWith({ 'elsewhere/x.txt': '' }) });

        expect(code).toBe(2);
        expect(stderr).toBe('mig config: there is no migace.yaml in the folder elsewhere.\n');
    });

    test('without migace.yaml the command ends with exit code 2 and shows the smallest project file that works', async () => {
        const { code, stdout, stderr } = await mig(['config'], { cwd: temporaryFolder() });

        expect(code).toBe(2);
        expect(stdout).toBe('');
        expect(stderr).toBe([
            'mig config: there is no migace.yaml in this folder or above it. A project is the folder with that file.',
            'The smallest one that works is empty; this one says what it takes from the defaults:',
            '',
            '  # migace.yaml',
            '  dialects: [postgresql]',
            '',
        ].join('\n'));
    });
});

// M5.1-AC-10, M5.1-AC-13, M5.1-AC-20
describe('The project file', () => {
    test('that is empty or has only comments is valid; every setting has its default', async () => {
        for (const content of ['', '# nothing yet\n']) {
            const { code, rows } = await config({ 'migace.yaml': content });

            expect(code).toBe(0);
            expect(rows).toEqual(DEFAULTS);
        }
    });

    test('knows the settings of the table, and mig config shows each with its value and its source', async () => {
        const { code, rows } = await config({
            'migace.yaml': [
                'name: bookshop', 'dialects: [postgresql]', 'postgresql:', '  version: 16', '  schema: Shop One', 'schema: db/schema', 'migrations: db/migrations',
                'baselines: db/baselines', 'releases: db/releases', 'archive: db/archive', 'ledger:', '  prefix: lg_',
            ].join('\n'),
        });

        expect(code).toBe(0);
        expect(rows).toEqual([
            ['name', 'bookshop', 'migace.yaml'],
            ['dialects', 'postgresql', 'migace.yaml'],
            ['postgresql.version', '16', 'migace.yaml'],
            ['postgresql.schema', 'Shop One', 'migace.yaml'],
            ['postgresql.native-sql.standard-conforming-strings', 'on', 'default'],
            ['postgresql.time-zone', 'UTC', 'default'],
            ['schema', 'db/schema/', 'migace.yaml'],
            ['migrations', 'db/migrations/', 'migace.yaml'],
            ['baselines', 'db/baselines/', 'migace.yaml'],
            // M7.1-AC-02
            ['releases', 'db/releases/', 'migace.yaml'],
            // M7.3 choice 1
            ['archive', 'db/archive/', 'migace.yaml'],
            ['ledger.prefix', 'lg_', 'migace.yaml'],
            ...DEFAULTS.slice(12),
        ]);
    });

    test('that is not YAML is an error with the file, the line and the message of the parser', async () => {
        const { code, stderr } = await config({ 'migace.yaml': 'postgresql:\n  schema: [shop\n' });

        expect(code).toBe(2);
        expect(stderr).toMatch(/^mig config: migace\.yaml:\d+: this is not YAML: .+\n$/);
    });
});

// M5.1-AC-11
describe('A key that this version does not know', () => {
    test('is an error with the file, the line and the key', async () => {
        const { code, stderr } = await config({ 'migace.yaml': 'dialects: [postgresql]\nmigration: db/migrations\n' });

        expect(code).toBe(2);
        expect(stderr).toBe('mig config: migace.yaml:2: there is no setting "migration". The settings: name, dialects, postgresql.version, postgresql.schema, postgresql.native-sql.standard-conforming-strings, ' +
            'postgresql.time-zone, schema, migrations, baselines, releases, archive, ledger.prefix, ha.enabled, ha.baseline, ha.max-releases, ha.triggers.track, ha.triggers.allowed, ha.triggers.unknown, color, llm.endpoint, llm.model, llm.api-key, llm.timeout, llm.context-length, make.doc, editor.schema-state, editor.schema-state-seconds, editor.schema-state-memory.\n');
    });

    // M7.9-AC-01, M7.9-AC-15
    test('the settings of rolling upgrades are read from the project file, three levels deep, and mig config shows them', async () => {
        const { code, stdout } = await config({ 'migace.yaml': 'ha:\n  enabled: true\n  baseline: 1.2.0\n  max-releases: 3\n  triggers:\n    track: false\n    allowed: [audit_book, audit_orders]\n    unknown: error\n' });

        expect(code).toBe(0);
        const shown = Object.fromEntries(stdout.split('\n').map(line => line.trim().split(/\s{2,}/)).filter(cells => cells[0]?.startsWith('ha.')).map(cells => [cells[0], cells[1]]));
        expect(shown).toEqual({
            'ha.enabled': 'true', 'ha.baseline': '1.2.0', 'ha.max-releases': '3',
            'ha.triggers.track': 'false', 'ha.triggers.allowed': 'audit_book, audit_orders', 'ha.triggers.unknown': 'error',
        });
    });

    // M7.10 choice 3
    test('the name of the setup is read and shown', async () => {
        for (const name of ['bookshop', 'Book_Shop.2', 'b', 'b'.repeat(63)]) {
            const { code, stdout } = await config({ 'migace.yaml': `name: ${name}\n` });

            expect(code).toBe(0);
            expect(stdout.split('\n')[0].trim().split(/\s{2,}/)).toEqual(['name', name, 'migace.yaml']);
        }
    });

    test('also below a key', async () => {
        expect((await config({ 'migace.yaml': 'postgresql:\n  shema: shop\n' })).stderr).toMatch(/^mig config: migace\.yaml:2: there is no setting "postgresql\.shema"\./);
    });

    test.each([
        ['upgrade-from: [1.0.0]', 'upgrade-from'], ['reference-tables: [order_status]', 'reference-tables'],
        ['proxy: http://proxy:3128', 'proxy'], ['batch: 10000', 'batch'],
        ['postgresql:\n  server: localhost', 'postgresql.server'], ['postgresql:\n  binaries: /usr/lib/postgresql/16', 'postgresql.binaries'],
    ])('a setting that the website describes and that is not built is an error that says so: %s', async (content, name) => {
        const { code, stderr } = await config({ 'migace.yaml': `${content}\n` });

        expect(code).toBe(2);
        expect(stderr).toMatch(new RegExp(`^mig config: migace\\.yaml:\\d+: the setting "${name.replace('.', '\\.')}" is not built yet\\.\n$`));
    });
});

// M5.1-AC-12, M5.1-AC-13, M5.1-AC-22
describe('A value of the wrong kind', () => {
    test.each([
        ['just a text', 'migace.yaml:1: the file holds settings: one name and its value per line.'],
        ['postgresql: 16', 'migace.yaml:1: postgresql takes the settings below it: postgresql.version, postgresql.schema, postgresql.native-sql.standard-conforming-strings, postgresql.time-zone, postgresql.server, postgresql.binaries.'],
        // M7.21-AC-22
        ['postgresql:\n  native-sql:\n    standard-conforming-strings: sometimes', 'migace.yaml:3: postgresql.native-sql.standard-conforming-strings takes on or off.'],
        ['postgresql:\n  native-sql: off', 'migace.yaml:2: postgresql.native-sql takes the settings below it: postgresql.native-sql.standard-conforming-strings.'],
        // Found by the tester on 1 January 2027: the database of the proof knows every old name, and the official images of PostgreSQL do not.
        ['postgresql:\n  time-zone: US/Eastern', 'migace.yaml:2: postgresql.time-zone takes the name that a time zone has today: US/Eastern is a second name of America/New_York, and many servers do not have such names. Write America/New_York.'],
        ['postgresql:\n  time-zone: Asia/Calcutta', 'migace.yaml:2: postgresql.time-zone takes the name that a time zone has today: Asia/Calcutta is a second name of Asia/Kolkata, and many servers do not have such names. Write Asia/Kolkata.'],
        ['postgresql:\n  time-zone: GMT', 'migace.yaml:2: postgresql.time-zone takes the name that a time zone has today: GMT is a second name of Etc/GMT, and many servers do not have such names. Write Etc/GMT.'],
        ['postgresql:\n  time-zone: Berlin time', 'migace.yaml:2: postgresql.time-zone takes the name of a time zone, such as UTC or Europe/Berlin.'],
        ['schema:', 'migace.yaml:1: schema takes a folder, relative to the project folder.'],
        ['schema: { path: db }', 'migace.yaml:1: schema takes a folder, relative to the project folder.'],
        ['postgresql:\n  version: "16"', 'migace.yaml:2: postgresql.version takes a whole number, the major version of PostgreSQL in production, such as 16.'],
        ['postgresql:\n  version: sixteen', 'migace.yaml:2: postgresql.version takes a whole number, the major version of PostgreSQL in production, such as 16.'],
        ['postgresql:\n  version: 16.2', 'migace.yaml:2: postgresql.version takes a whole number, the major version of PostgreSQL in production, such as 16.'],
        // M6.5-AC-05
        ['postgresql:\n  version: 14', 'migace.yaml:2: postgresql.version is 14; MIG-Ace supports PostgreSQL 15 and newer.'],
        ['dialects: [postgresql, oracle]', 'migace.yaml:1: dialects lists the databases of the project; this version knows postgresql only, not oracle.'],
        ['dialects: postgresql', 'migace.yaml:1: dialects takes a list: dialects: [postgresql].'],
        ['ledger:\n  prefix: 1mig_', 'migace.yaml:2: ledger.prefix takes the start of a name: small letters, digits and _, and no digit first.'],
        ['postgresql:\n  schema: [a, b]', 'migace.yaml:2: postgresql.schema takes a name.'],
        ['ha:\n  enabled: sometimes', 'migace.yaml:2: ha.enabled takes true or false.'],
        // M7.10 choice 3: the name of the setup is the value of a label of Kubernetes.
        ['name: [bookshop]', 'migace.yaml:1: name takes the name of the setup, such as bookshop: at most 63 letters, digits, "-", "_" and ".", with a letter or a digit at both ends.'],
        ['name: book shop', 'migace.yaml:1: name takes the name of the setup, such as bookshop: at most 63 letters, digits, "-", "_" and ".", with a letter or a digit at both ends.'],
        ['name: -bookshop', 'migace.yaml:1: name takes the name of the setup, such as bookshop: at most 63 letters, digits, "-", "_" and ".", with a letter or a digit at both ends.'],
        [`name: ${'b'.repeat(64)}`, 'migace.yaml:1: name takes the name of the setup, such as bookshop: at most 63 letters, digits, "-", "_" and ".", with a letter or a digit at both ends.'],
        // M7.9-AC-01
        ['ha:\n  baseline: [1.2.0]', 'migace.yaml:2: ha.baseline takes the name of a release, such as 1.2.0. mig ha-baseline <release> sets it.'],
        ['ha:\n  baseline: 1.10', 'migace.yaml:2: ha.baseline takes the name of a release as a text. Write a release that looks like a number in quotes: "1.10". mig ha-baseline <release> sets it.'],
        ['ha:\n  max-releases: 0', 'migace.yaml:2: ha.max-releases takes a whole number above 0.'],
        ['ha:\n  max-releases: many', 'migace.yaml:2: ha.max-releases takes a whole number above 0.'],
        ['ha:\n  max-releases: 2.5', 'migace.yaml:2: ha.max-releases takes a whole number above 0.'],
        // M7.9-AC-15
        ['ha:\n  triggers:\n    track: sometimes', 'migace.yaml:3: ha.triggers.track takes true or false.'],
        ['ha:\n  triggers:\n    allowed: audit_book', 'migace.yaml:3: ha.triggers.allowed takes a list of names of triggers: ha.triggers.allowed: [audit_book].'],
        ['ha:\n  triggers:\n    allowed: [audit_book, 12]', 'migace.yaml:3: ha.triggers.allowed takes a list of names of triggers: ha.triggers.allowed: [audit_book].'],
        ['ha:\n  triggers:\n    unknown: loud', 'migace.yaml:3: ha.triggers.unknown takes ignore, warning or error.'],
        ['ha:\n  enabled: "true"', 'migace.yaml:2: ha.enabled takes true or false.'],
        ['schema: 12', 'migace.yaml:1: schema takes a folder, relative to the project folder.'],
        ['color: sometimes', 'migace.yaml:1: color takes auto, always or never.'],
    ])('%s', async (content, message) => {
        const { code, stderr } = await config({ 'migace.yaml': `${content}\n` });

        expect(code).toBe(2);
        expect(stderr).toBe(`mig config: ${message}\n`);
    });
});

// M5.1-AC-14, M5.1-AC-15, M5.1-AC-16, M5.1-AC-17, M5.1-AC-19
describe('The machine setting color', () => {
    test('comes from the first source that has it: option, variable, local file, project file, user file, default', async () => {
        const home = folderWith({ '.config/migace/config.yaml': 'color: never\n' });
        const files = { 'migace.yaml': 'color: always\n', 'migace.local.yaml': 'color: never\n' };
        const env = { MIGACE_COLOR: 'always' };

        expect((await config(files, { home, env, args: ['--color', 'never'] })).rows.find(row => row[0] === 'color')).toEqual(['color', 'never', 'option']);
        expect((await config(files, { home, env })).rows.find(row => row[0] === 'color')).toEqual(['color', 'always', 'MIGACE_COLOR']);
        expect((await config(files, { home })).rows.find(row => row[0] === 'color')).toEqual(['color', 'never', 'migace.local.yaml']);
        expect((await config({ 'migace.yaml': 'color: always\n' }, { home })).rows.find(row => row[0] === 'color')).toEqual(['color', 'always', 'migace.yaml']);
        expect((await config({}, { home })).rows.find(row => row[0] === 'color')).toEqual(['color', 'never', '~/.config/migace/config.yaml']);
        expect((await config({})).rows.find(row => row[0] === 'color')).toEqual(['color', 'auto', 'default']);
    });

    test('the user file follows XDG_CONFIG_HOME, and on Windows APPDATA', async () => {
        const configHome = folderWith({ 'migace/config.yaml': 'color: always\n' });
        const folder = folderWith({ 'migace.yaml': '' });

        const xdg = await mig(['config'], { cwd: folder, env: { XDG_CONFIG_HOME: configHome } });
        const windows = await mig(['config'], { cwd: folder, env: { APPDATA: configHome }, platform: 'win32' });

        expect(settingRows(xdg.stdout).find(row => row[0] === 'color')).toEqual(['color', 'always', path.join(configHome, 'migace/config.yaml').split(path.sep).join('/')]);
        expect(settingRows(windows.stdout).find(row => row[0] === 'color')?.[1]).toBe('always');
    });

    test('on Windows without APPDATA the user file is in AppData/Roaming of the home folder', async () => {
        const home = folderWith({ 'AppData/Roaming/migace/config.yaml': 'color: never\n' });

        const { stdout } = await mig(['config'], { cwd: folderWith({ 'migace.yaml': '' }), home, platform: 'win32' });

        expect(settingRows(stdout).find(row => row[0] === 'color')).toEqual(['color', 'never', '~/AppData/Roaming/migace/config.yaml']);
    });

    test('a wrong value in the user file or the local file is an error as in the project file', async () => {
        const home = folderWith({ '.config/migace/config.yaml': 'color: blue\n' });

        expect((await config({}, { home })).stderr).toBe('mig config: ~/.config/migace/config.yaml:1: color takes auto, always or never.\n');
        expect((await config({ 'migace.local.yaml': 'colour: always\n' })).stderr)
            .toBe('mig config: migace.local.yaml:1: there is no setting "colour". The settings: color, llm.endpoint, llm.model, llm.api-key, llm.timeout, llm.context-length, make.doc, editor.schema-state, editor.schema-state-seconds, editor.schema-state-memory.\n');
        expect((await config({}, { env: { MIGACE_COLOR: 'blue' } })).stderr).toBe('mig config: MIGACE_COLOR: color takes auto, always or never.\n');
    });
});

// M5.1-AC-18
describe('A project setting in another source than migace.yaml', () => {
    test.each([
        [{ 'migace.local.yaml': 'postgresql:\n  schema: shop\n' }, {}, undefined, 'migace.local.yaml:2: postgresql.schema is a project setting. Set it in migace.yaml.'],
        [{}, { MIGACE_POSTGRESQL_SCHEMA: 'shop' }, undefined, 'MIGACE_POSTGRESQL_SCHEMA: postgresql.schema is a project setting. Set it in migace.yaml.'],
        [{}, { MIGACE_LEDGER_PREFIX: 'lg_' }, undefined, 'MIGACE_LEDGER_PREFIX: ledger.prefix is a project setting. Set it in migace.yaml.'],
        [{}, {}, 'migrations: db\n', '~/.config/migace/config.yaml:1: migrations is a project setting. Set it in migace.yaml.'],
    ])('is an error that names the source: %j %j %j', async (files, env, user, message) => {
        const home = user ? folderWith({ '.config/migace/config.yaml': user }) : undefined;

        const { code, stderr } = await config(files, { env, home });

        expect(code).toBe(2);
        expect(stderr).toBe(`mig config: ${message}\n`);
    });
});

// M5.4-AC-19, M5.4-AC-20, M5.4-AC-21, M5.4-AC-24
describe('The settings of the LLM', () => {
    test('are machine settings with the sources of every machine setting; mig config shows a key as (set)', async () => {
        const home = folderWith({ '.config/migace/config.yaml': 'llm:\n  api-key: secret-key\n  timeout: 60\n' });

        const { code, rows, stdout } = await config({ 'migace.yaml': 'llm:\n  endpoint: http://localhost:8080/v1\n  model: gemma\n' },
            { home, env: { MIGACE_LLM_MODEL: 'other' } });

        expect(code).toBe(0);
        expect(rows.slice(-9, -5)).toEqual([
            ['llm.endpoint', 'http://localhost:8080/v1', 'migace.yaml'],
            ['llm.model', 'other', 'MIGACE_LLM_MODEL'],
            ['llm.api-key', '(set)', '~/.config/migace/config.yaml'],
            ['llm.timeout', '60', '~/.config/migace/config.yaml'],
        ]);
        expect(stdout).not.toContain('secret-key');
    });

    test('an endpoint is the address of a server, or file: and the path of a file of the fake', async () => {
        expect((await config({ 'migace.yaml': 'llm:\n  endpoint: file:test/answers.yaml\n' })).code).toBe(0);
        expect((await config({ 'migace.yaml': 'llm:\n  endpoint: localhost:8080\n' })).stderr)
            .toBe('mig config: migace.yaml:2: llm.endpoint takes the address of a server, such as http://localhost:8080/v1, or file: and a file of answers.\n');
    });

    test('a key in migace.yaml is an error that says where it belongs, and does not show the key', async () => {
        const { code, stderr } = await config({ 'migace.yaml': 'llm:\n  api-key: secret-key\n' });

        expect(code).toBe(2);
        expect(stderr).toBe('mig config: migace.yaml:2: a secret never goes into a committed file. Set llm.api-key in MIGACE_LLM_API_KEY or in the user file.\n');
    });

    test('a time limit is a whole number of seconds above 0', async () => {
        expect((await config({}, { env: { MIGACE_LLM_TIMEOUT: '0' } })).stderr).toBe('mig config: MIGACE_LLM_TIMEOUT: llm.timeout takes a whole number of seconds above 0.\n');
        expect((await config({}, { env: { MIGACE_LLM_TIMEOUT: '120' } })).rows.at(-6)).toEqual(['llm.timeout', '120', 'MIGACE_LLM_TIMEOUT']);
        // M6.3-AC-06
        expect((await config({}, { env: { MIGACE_LLM_CONTEXT_LENGTH: '999' } })).stderr)
            .toBe('mig config: MIGACE_LLM_CONTEXT_LENGTH: llm.context-length takes a whole number of tokens, 1000 or more.\n');
        expect((await config({}, { env: { MIGACE_LLM_CONTEXT_LENGTH: '32000' } })).rows.at(-5)).toEqual(['llm.context-length', '32000', 'MIGACE_LLM_CONTEXT_LENGTH']);
    });

    test('a model and a key are not empty', async () => {
        expect((await config({ 'migace.yaml': "llm:\n  model: ''\n" })).stderr).toBe('mig config: migace.yaml:2: llm.model takes the name of a model of the server.\n');
        expect((await config({}, { env: { MIGACE_LLM_API_KEY: '' } })).stderr).toBe('mig config: MIGACE_LLM_API_KEY: llm.api-key takes the key of the server.\n');
    });
});

// M6.5-AC-23
describe('The machine setting make.doc', () => {
    const doc = (rows: string[][]) => rows.find(row => row[0] === 'make.doc');

    test('is short or full, and comes from a variable, the local file, the project file or the user file; mig config shows it', async () => {
        const home = folderWith({ '.config/migace/config.yaml': 'make:\n  doc: full\n' });
        const files = { 'migace.yaml': 'make:\n  doc: short\n', 'migace.local.yaml': 'make:\n  doc: full\n' };

        expect(doc((await config(files, { home, env: { MIGACE_MAKE_DOC: 'short' } })).rows)).toEqual(['make.doc', 'short', 'MIGACE_MAKE_DOC']);
        expect(doc((await config(files, { home })).rows)).toEqual(['make.doc', 'full', 'migace.local.yaml']);
        expect(doc((await config({ 'migace.yaml': 'make:\n  doc: short\n' }, { home })).rows)).toEqual(['make.doc', 'short', 'migace.yaml']);
        expect(doc((await config({}, { home })).rows)).toEqual(['make.doc', 'full', '~/.config/migace/config.yaml']);
        expect(doc((await config({})).rows)).toEqual(['make.doc', 'short', 'default']);
    });

    test('takes no other value', async () => {
        expect((await config({ 'migace.yaml': 'make:\n  doc: long\n' })).stderr).toBe('mig config: migace.yaml:2: make.doc takes short or full.\n');
    });
});

// M8.2-AC-08
describe('The settings of the names in an editor', () => {
    const editor = (rows: string[][]) => rows.filter(row => row[0].startsWith('editor.'));

    test('are machine settings: on with limits by default, and each source can say otherwise', async () => {
        const home = temporaryFolder();

        expect(editor((await config({})).rows)).toEqual([
            ['editor.schema-state', 'on', 'default'], ['editor.schema-state-seconds', '30', 'default'], ['editor.schema-state-memory', '2048', 'default'],
        ]);
        expect(editor((await config({ 'migace.yaml': 'editor:\n  schema-state: off\n' })).rows)[0]).toEqual(['editor.schema-state', 'off', 'migace.yaml']);
        expect(editor((await config({ 'migace.local.yaml': 'editor:\n  schema-state-seconds: 5\n  schema-state-memory: 512\n' }, { home })).rows).slice(1)).toEqual([
            ['editor.schema-state-seconds', '5', 'migace.local.yaml'], ['editor.schema-state-memory', '512', 'migace.local.yaml'],
        ]);
        expect(editor((await config({}, { env: { MIGACE_EDITOR_SCHEMA_STATE: 'off' } })).rows)[0]).toEqual(['editor.schema-state', 'off', 'MIGACE_EDITOR_SCHEMA_STATE']);
    });

    test('take no other values', async () => {
        expect((await config({ 'migace.yaml': 'editor:\n  schema-state: maybe\n' })).stderr).toBe('mig config: migace.yaml:2: editor.schema-state takes on or off.\n');
        expect((await config({ 'migace.yaml': 'editor:\n  schema-state-seconds: 0\n' })).stderr).toBe('mig config: migace.yaml:2: editor.schema-state-seconds takes a whole number of seconds above 0.\n');
        expect((await config({ 'migace.yaml': 'editor:\n  schema-state-memory: 100\n' })).stderr)
            .toBe('mig config: migace.yaml:2: editor.schema-state-memory takes a whole number of megabytes, 256 or more.\n');
    });
});
