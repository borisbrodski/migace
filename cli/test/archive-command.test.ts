import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { PGLITE } from '@migace/postgresql';
import { COMMANDS } from '../src/main.js';
import { makeCommand } from '../src/make-command.js';
import { folderWith, mig } from './support.js';

const snippet = (name: string, uid: string, ...parts: string[]) => [`migration: ${name}`, `uid: ${uid}`, 'parts:', ...parts].join('\n') + '\n';
const NOTE = 'migrations/20250302-0900-order-note.migql.yaml';
const STATUS = 'migrations/20260518-1000-order-status.migql.yaml';
const PAID = 'migrations/20260601-0900-order-paid.migql.yaml';
const NOTE_TEXT = snippet('20250302-0900-order-note', '01JG0000000000000000000001', '  - add-note:', '      do: alter table orders add column note varchar(200)');
const STATUS_TEXT = snippet('20260518-1000-order-status', '01JG0000000000000000000002', '  - add-status:', '      do: alter table orders add column status_id bigint', '  # a comment that stays', '  - fill:', '      do: update orders set status_id = 1 where status_id is null   ');
const PAID_TEXT = snippet('20260601-0900-order-paid', '01JG0000000000000000000003', '  - add-paid:', '      do: alter table orders add column paid boolean',
    'testdata:', '  - table: orders', '    fill: all', '    row: { paid: true }');
const TABLES = 'create table orders (id bigint primary key, total integer not null, note varchar(200), status_id bigint);\n';

const read = (folder: string, file: string) => fs.readFileSync(path.join(folder, file), 'utf8');
const exists = (folder: string, file: string) => fs.existsSync(path.join(folder, file));
const write = (folder: string, file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.writeFileSync(path.join(folder, file), text);
};
const snippets = (folder: string) => (fs.readdirSync(folder, { recursive: true }) as string[]).map(file => file.split(path.sep).join('/')).filter(file => file.endsWith('.migql.yaml')).sort();

/**
 * A project whose baseline `base` has run the two snippets order-note and order-status. The snippet order-paid
 * came after the baseline.
 */
async function project(files: Record<string, string> = {}): Promise<string> {
    const folder = folderWith({ 'migace.yaml': '', 'schema/10-tables.sql': TABLES, [NOTE]: NOTE_TEXT, [STATUS]: STATUS_TEXT, ...files });
    expect((await mig(['baseline', 'base'], { cwd: folder })).code).toBe(0);
    write(folder, PAID, PAID_TEXT);
    write(folder, 'schema/10-tables.sql', TABLES.replace('status_id bigint)', 'status_id bigint, paid boolean)'));
    return folder;
}

describe('mig archive', () => {
    // M7.3-AC-01, M7.3-AC-03
    test('moves the snippets that the baseline records into the folder of their year, prints them, and leaves the others', async () => {
        const folder = await project();

        const { code, stdout, stderr } = await mig(['archive'], { cwd: folder });

        expect(stderr).toBe('');
        expect(code).toBe(0);
        expect(stdout).toBe([
            'base       loaded from baselines/base/                      ok',
            '',
            'moved 2 snippets, which the baseline base records as run',
            '  migrations/20250302-0900-order-note.migql.yaml -> archive/2025/20250302-0900-order-note.migql.yaml',
            '  migrations/20260518-1000-order-status.migql.yaml -> archive/2026/20260518-1000-order-status.migql.yaml',
            '',
        ].join('\n'));
        expect(snippets(folder)).toEqual(['archive/2025/20250302-0900-order-note.migql.yaml', 'archive/2026/20260518-1000-order-status.migql.yaml', PAID]);
        // Nothing in a file changes, not even white space.
        expect(read(folder, 'archive/2026/20260518-1000-order-status.migql.yaml')).toBe(STATUS_TEXT);
        expect(read(folder, 'archive/2025/20250302-0900-order-note.migql.yaml')).toBe(NOTE_TEXT);
    });

    // M7.3-AC-02
    test('with --dry-run prints the same list and moves nothing', async () => {
        const folder = await project();
        const before = snippets(folder);

        const dry = await mig(['archive', '--dry-run'], { cwd: folder });
        const real = await mig(['archive'], { cwd: folder });

        expect(dry.code).toBe(0);
        expect(dry.stdout).toBe(`${real.stdout.replace('moved 2 snippets', 'would move 2 snippets')}Nothing was moved.\n`);
        expect(before).toEqual([NOTE, STATUS, PAID]);
        expect(exists(folder, 'archive')).toBe(true);
    });

    // M7.3-AC-02
    test('with --dry-run creates no folder', async () => {
        const folder = await project();

        await mig(['archive', '--dry-run'], { cwd: folder });

        expect(exists(folder, 'archive')).toBe(false);
        expect(snippets(folder)).toEqual([NOTE, STATUS, PAID]);
    });

    // M7.3-AC-03
    test('leaves a snippet of which the baseline has run only some parts', async () => {
        const folder = await project();
        const dump = 'baselines/base/base.sql';
        expect(read(folder, dump)).toMatch(/'20260518-1000-order-status', 'included'/);
        write(folder, dump, read(folder, dump).replace("'20260518-1000-order-status', 'included'", "'20260518-1000-order-status', 'failed'"));

        const { stdout } = await mig(['archive', '--dry-run'], { cwd: folder });

        expect(stdout).toContain('would move 1 snippet, which the baseline base records as run\n  migrations/20250302-0900-order-note.migql.yaml -> ');
        expect(stdout).not.toContain('order-status');
    });

    test('says so when there is nothing to move', async () => {
        const folder = await project();
        await mig(['archive'], { cwd: folder });

        const { code, stdout } = await mig(['archive'], { cwd: folder });

        expect(code).toBe(0);
        expect(stdout).toMatch(/\nNo snippet to move: the baseline base records none of the snippets of migrations\/\.\n$/);
    });

    // M7.3-AC-04
    test('leaves a project that mig test proves, with the baseline as it was', async () => {
        const folder = await project();
        const baseline = read(folder, 'baselines/base/base.sql');
        await mig(['archive'], { cwd: folder });

        const { code, stdout, stderr } = await mig(['test'], { cwd: folder });

        expect(stderr).toBe('');
        expect(code).toBe(0);
        expect(stdout).toContain('base       migrated: 1 snippet, 1 part                      ok\n');
        expect(stdout).toMatch(/\nProven with 1 baseline\.\n$/);
        expect(read(folder, 'baselines/base/base.sql')).toBe(baseline);
    });

    // M7.3-AC-05
    test('takes the archived snippets out of the script, and leaves the statements of the others as they were', async () => {
        const folder = await project();
        const script = 'build/migace/migration-script-pg.sql';
        const ofPaid = (text: string) => text.slice(text.indexOf('-- snippet 20260601-0900-order-paid'), text.indexOf('-- @migace finally'));
        await mig(['compile'], { cwd: folder });
        const before = read(folder, script);
        await mig(['archive'], { cwd: folder });

        await mig(['compile'], { cwd: folder });
        const after = read(folder, script);

        expect(before).toContain('add column status_id bigint');
        expect(after).not.toContain('add column status_id bigint');
        expect(after).not.toContain('add column note');
        expect(ofPaid(after).length).toBeGreaterThan(100);
        expect(ofPaid(after)).toBe(ofPaid(before));
        expect(after).toContain("select pg_temp.migace_archived(array['01JG0000000000000000000001', '01JG0000000000000000000002']::text[], ");
    });

    // M7.3-AC-07
    test('leaves a project whose install records the archived snippets as included: a baseline made afterwards has them', async () => {
        const folder = await project();
        await mig(['archive'], { cwd: folder });

        expect((await mig(['baseline', 'later'], { cwd: folder })).code).toBe(0);

        const dump = read(folder, 'baselines/later/later.sql');
        for (const name of ['20250302-0900-order-note', '20260518-1000-order-status', '20260601-0900-order-paid']) {
            expect(dump).toContain(`'${name}', 'included'`);
        }
    });

    // M7.3-AC-08
    test('needs --from when the project has several baselines', async () => {
        const folder = await project();
        fs.cpSync(path.join(folder, 'baselines/base'), path.join(folder, 'baselines/other'), { recursive: true });

        expect(await mig(['archive'], { cwd: folder })).toEqual({ code: 2, stdout: '', stderr: 'mig archive: the project has several baselines: base, other. Name the one to start from: --from <baseline>.\n' });
        expect((await mig(['archive', '--from', 'other', '--dry-run'], { cwd: folder })).stdout).toContain('which the baseline other records as run');
    });

    test('needs a baseline: without one nobody knows which snippets are old', async () => {
        const folder = folderWith({ 'migace.yaml': '', 'schema/10-tables.sql': TABLES, [NOTE]: NOTE_TEXT });

        expect(await mig(['archive'], { cwd: folder })).toEqual({ code: 2, stdout: '', stderr: 'mig archive: there is no baseline. The snippets that the baseline records as run are the ones to archive; mig baseline makes one.\n' });
    });

    test('ends with exit code 1 for a project with an error, and moves nothing', async () => {
        const folder = await project();
        write(folder, PAID, PAID_TEXT.replace('      do:', '      does:'));

        const { code, stdout } = await mig(['archive'], { cwd: folder });

        expect(code).toBe(1);
        expect(stdout).toBe('');
        expect(snippets(folder)).toEqual([NOTE, STATUS, PAID]);
    });

    // M7.3 choice 1
    test('moves into the folder of the setting "archive"', async () => {
        const folder = await project({ 'migace.yaml': 'archive: db/old/\n' });

        const { stdout } = await mig(['archive'], { cwd: folder });

        expect(stdout).toContain(' -> db/old/2025/20250302-0900-order-note.migql.yaml\n');
        expect(exists(folder, 'db/old/2026/20260518-1000-order-status.migql.yaml')).toBe(true);
        expect((await mig(['test'], { cwd: folder })).code).toBe(0);
    });

    test('takes no argument', async () => {
        expect((await mig(['archive', '1.0.0'], { cwd: await project() })).stderr).toBe('mig archive: the command takes no argument: the baseline says which snippets are old. The options: --from <baseline>, --dry-run.\n');
    });
});

describe('A project with an archive', () => {
    // M7.3-AC-10
    test('is not proven when a snippet in the archive is not recorded as run by the baseline', async () => {
        const folder = await project();
        await mig(['archive'], { cwd: folder });
        fs.renameSync(path.join(folder, PAID), path.join(folder, 'archive/2026/20260601-0900-order-paid.migql.yaml'));

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(1);
        expect(stdout).toContain([
            'base       archive: 1 snippet that the baseline has not run FAILED',
            '  ✗ the archived snippet 20260601-0900-order-paid is not recorded as run by the baseline base.',
            '    The proof cannot run it, and no database is known to have it. Move it back to migrations/, or move the baseline.',
            '',
        ].join('\n'));
        expect(stdout).toMatch(/\nNot proven: 1 of 1 baseline failed/);
    });

    // M7.3-AC-11
    test('gets a warning for a file of the archive outside the folder of its year', async () => {
        const folder = await project();
        await mig(['archive'], { cwd: folder });
        fs.renameSync(path.join(folder, 'archive/2025/20250302-0900-order-note.migql.yaml'), path.join(folder, 'archive/20250302-0900-order-note.migql.yaml'));

        const { code, stderr } = await mig(['compile'], { cwd: folder });

        expect(code).toBe(0);
        expect(stderr).toBe('archive/20250302-0900-order-note.migql.yaml:1:12: warning: An archived snippet stands in the folder of its year. This one belongs in 2025/ of the archive.\n');
    });

    // M7.3-AC-09
    test('reports an error of an archived snippet with its place in the archive', async () => {
        const folder = await project();
        await mig(['archive'], { cwd: folder });
        write(folder, 'archive/2025/20250302-0900-order-note.migql.yaml', NOTE_TEXT.replace('      do:', '      does:'));

        const { code, stderr } = await mig(['compile'], { cwd: folder });

        expect(code).toBe(1);
        expect(stderr).toMatch(/^archive\/2025\/20250302-0900-order-note\.migql\.yaml:\d+:\d+: error: /);
    });

    // M7.3-AC-12
    test('gets new snippets of mig make in migrations/ only, with time stamps later than every snippet, archived ones included', async () => {
        const folder = await project();
        await mig(['archive'], { cwd: folder });
        // An archived snippet from the future: the clock of the computer that wrote it was wrong.
        fs.mkdirSync(path.join(folder, 'archive/2027'));
        fs.renameSync(path.join(folder, 'archive/2026/20260518-1000-order-status.migql.yaml'), path.join(folder, 'archive/2027/20270101-1000-order-status.migql.yaml'));
        write(folder, 'archive/2027/20270101-1000-order-status.migql.yaml', STATUS_TEXT.replace('20260518-1000-order-status', '20270101-1000-order-status'));
        write(folder, 'schema/10-tables.sql', TABLES.replace('status_id bigint)', 'status_id bigint, paid boolean, shipped boolean)'));
        const commands = [makeCommand(PGLITE, { now: () => new Date(2026, 6, 1, 12, 0), uid: () => '01JM0000000000000000000009' }), ...COMMANDS.filter(each => each.name !== 'make')];

        const { code, stdout } = await mig(['make', '--batch'], { cwd: folder, commands });

        expect(stdout).toContain('migrations/20270101-1001-');
        expect(code).toBe(0);
        expect(snippets(folder).filter(file => file.startsWith('migrations/'))).toEqual([PAID, expect.stringMatching(/^migrations\/20270101-1001-.*\.migql\.yaml$/)]);
        expect(snippets(folder).filter(file => file.startsWith('archive/'))).toHaveLength(2);
    });
});
