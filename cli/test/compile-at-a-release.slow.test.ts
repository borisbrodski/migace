import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { TestRepository } from './git-support.js';
import { folderWith, mig } from './support.js';

const NOTE = 'migrations/20260302-0900-order-note.migql.yaml';
const TABLES = 'schema/10-tables.sql';
const VIEWS = 'schema/20-views.sql';
const orders = (more = '') => `create table orders (id bigint primary key, total integer not null, note varchar(200)${more});\n`;
const FILES = {
    'migace.yaml': '',
    // What the command writes is no file of the project.
    '.gitignore': 'build/\n',
    [TABLES]: orders(),
    [VIEWS]: 'create view v_orders as select id, total from orders;\n',
    [NOTE]: ['migration: 20260302-0900-order-note', 'uid: 01JG0000000000000000000001', 'parts:', '  - add-note:', '      do: alter table orders add column note varchar(200)', ''].join('\n'),
};
const inFolder = (folder: string, files: Record<string, string>) => Object.fromEntries(Object.entries(files).map(([file, text]) => [path.posix.join(folder, file), text]));

/** A repository with the project in its folder `shop`, released as 1.0.0 and committed. */
async function releasedProject(): Promise<{ git: TestRepository, shop: string, released: string, compile: () => Promise<{ code: number, stdout: string, stderr: string }> }> {
    const git = new TestRepository();
    git.write(inFolder('shop', FILES)).write({ 'readme.md': 'A shop.\n' });
    const shop = path.join(git.folder, 'shop');
    expect(await mig(['release', '1.0.0'], { cwd: shop, env: git.env })).toMatchObject({ code: 0, stderr: '' });
    git.commit('The release 1.0.0', '1.0.0');
    const released = /^fingerprint: (s1:[0-9a-f]{64})$/m.exec(fs.readFileSync(path.join(shop, 'releases/1.0.0.yaml'), 'utf8'))![1];
    return { git, shop, released, compile: () => mig(['compile'], { cwd: shop, env: git.env }) };
}

const fingerprintIn = (stdout: string) => /^ {2}fingerprint (s1:[0-9a-f]{64})$/m.exec(stdout)![1];

// M7.32-AC-04, by the answer to question 179
describe('mig compile at a release whose script it does not write', () => {
    test('warns where the snippets and the objects are those of the newest release, the fingerprint is another one and nothing is uncommitted: both fingerprints and the two causes', async () => {
        const { git, released, compile } = await releasedProject();
        git.write(inFolder('shop', { [TABLES]: orders(', seen boolean') }));
        git.commit('A column more, by hand');

        const { code, stdout, stderr } = await compile();

        const now = fingerprintIn(stdout);
        expect(now).not.toBe(released);
        expect(stderr).toBe(`warning: the snippets, views, functions, procedures and triggers of this project are those of the release 1.0.0, and its script is another one: the fingerprint is ${now} `
            + `here and ${released} in releases/1.0.0.yaml. Either a table in schema/ has changed since the release, or this version of MIG-Ace writes another script than the one that wrote `
            + 'the release file. This command cannot tell the two apart.\n');
        // A warning: the script is written, and the command ends as ever.
        expect(code).toBe(0);
        expect(stdout).not.toContain('This is the script of the release');
    });

    test('says nothing of it where the script is that of the release', async () => {
        const { released, compile } = await releasedProject();

        const { stdout, stderr } = await compile();

        expect(stderr).toBe('');
        expect(stdout.split('\n').slice(2)).toEqual([`  fingerprint ${released}`, '  This is the script of the release 1.0.0.', '']);
    });

    test.each([
        ['a changed file that is not committed', (git: TestRepository) => git.write(inFolder('shop', { [TABLES]: orders(', seen boolean') }))],
        ['a new file that is not committed', (git: TestRepository) => {
            git.write(inFolder('shop', { [TABLES]: orders(', seen boolean') })).commit('A column more');
            git.write(inFolder('shop', { 'notes.txt': 'to do\n' }));
        }],
    ])('says nothing where the project folder has %s: a developer at work expects another fingerprint', async (_, change) => {
        const { git, released, compile } = await releasedProject();
        change(git);

        const { code, stdout, stderr } = await compile();

        expect(fingerprintIn(stdout)).not.toBe(released);
        expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
    });

    test('warns with something uncommitted outside the project folder: the folder of the project is what counts', async () => {
        const { git, compile } = await releasedProject();
        git.write(inFolder('shop', { [TABLES]: orders(', seen boolean') })).commit('A column more');
        git.write({ 'readme.md': 'A shop with a note.\n', 'new.txt': 'new\n' });

        expect((await compile()).stderr).toMatch(/^warning: the snippets, views, functions, procedures and triggers of this project are those of the release 1\.0\.0, /);
    });

    test('asks git before it writes: the script that it writes is no change of the project', async () => {
        const { git, shop, compile } = await releasedProject();
        git.write(inFolder('shop', { '.gitignore': '', [TABLES]: orders(', seen boolean') })).commit('A column more, and the build folder is not ignored');
        expect(fs.existsSync(path.join(shop, 'build'))).toBe(false);

        expect((await compile()).stderr).toMatch(/^warning: the snippets, views, functions, procedures and triggers of this project are those of the release 1\.0\.0, /);
        expect(fs.existsSync(path.join(shop, 'build/migace/migration-script-pg.sql'))).toBe(true);
    });

    test.each([
        ['a snippet more', { 'migrations/20260401-0900-gift.migql.yaml': ['migration: 20260401-0900-gift', 'uid: 01JG0000000000000000000002', 'parts:', '  - add:', '      do: alter table orders add column gift boolean', ''].join('\n'), [TABLES]: orders(', gift boolean') }],
        ['another view', { [VIEWS]: 'create view v_orders as select id, total, note from orders;\n' }],
        ['a view more', { [VIEWS]: `${FILES[VIEWS]}create view v_notes as select id, note from orders;\n` }],
        ['a view less', { [VIEWS]: '' }],
    ])('says nothing where the project has gone on since the release, with %s', async (_, files) => {
        const { git, released, compile } = await releasedProject();
        git.write(inFolder('shop', files)).commit('The project goes on');

        const { code, stdout, stderr } = await compile();

        expect(fingerprintIn(stdout)).not.toBe(released);
        expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
    });

    test('says nothing in a folder that is in no git repository', async () => {
        const git = new TestRepository();
        const shop = folderWith(FILES);
        expect(await mig(['release', '1.0.0'], { cwd: shop, env: git.env })).toMatchObject({ code: 0, stderr: '' });
        fs.writeFileSync(path.join(shop, TABLES), orders(', seen boolean'));

        const { code, stdout, stderr } = await mig(['compile'], { cwd: shop, env: git.env });

        expect(stdout).not.toContain('This is the script of the release');
        expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
    });

    test('says nothing on a computer without git: the command cannot ask, and does not stop for it', async () => {
        const { git, released, shop } = await releasedProject();
        git.write(inFolder('shop', { [TABLES]: orders(', seen boolean') })).commit('A column more');

        const { code, stdout, stderr } = await mig(['compile'], { cwd: shop, env: { PATH: path.join(os.tmpdir(), 'migace-no-such-folder') } });

        expect(fingerprintIn(stdout)).not.toBe(released);
        expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
    });

    test('says nothing in a project that has no release yet', async () => {
        const git = new TestRepository();
        git.write(inFolder('shop', FILES)).commit('A project');

        const { code, stdout, stderr } = await mig(['compile'], { cwd: path.join(git.folder, 'shop'), env: git.env });

        expect(stdout).toContain('  fingerprint s1:');
        expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
    });

    test('names the newest release: the one that no other release builds on', async () => {
        const { git, shop, compile } = await releasedProject();
        expect(await mig(['release', '1.0.1'], { cwd: shop, env: git.env })).toMatchObject({ code: 0 });
        git.write(inFolder('shop', { [TABLES]: orders(', seen boolean') })).commit('The release 1.0.1, and a column more');

        expect((await compile()).stderr).toMatch(/ are those of the release 1\.0\.1, .* in releases\/1\.0\.1\.yaml\. /);
    });
});
