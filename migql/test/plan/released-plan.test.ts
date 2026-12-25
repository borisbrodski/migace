import * as fs from 'node:fs';
import * as path from 'node:path';
import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { compileProject, PlanError } from '../../generators/postgresql/plan.js';
import { releaseObjectsOf } from '../../generators/postgresql/released-objects.js';
import { releasedPlan } from '../../generators/postgresql/released-plan.js';
import { readSchemaFolder } from '../../generators/postgresql/schema-folder.js';
import { loadProject } from '../../src/project.js';
import { toRelease } from '../../src/releases/guard.js';
import { guardSnippets } from '../../src/releases/project-guard.js';
import { readReleaseFile, writeReleaseFile } from '../../src/releases/release-file.js';
import { readReleases } from '../../src/releases/releases.js';
import { lines } from '../support.js';
import { folderWith } from './project-folder.js';

beforeAll(() => loadModule());

const LOYALTY = 'migrations/20260302-0900-customer-loyalty.migql.yaml';
const loyalty = (statement: string, ...more: string[]) => lines('migration: 20260302-0900-customer-loyalty', 'uid: 01JF2A6QW3ZK8M4T7R9B5X0C1D', ...more,
    'parts:', '  - add-column:', `      do: ${statement}`, 'testdata:', '  - table: customer', '    fill: all', '    row: { loyalty_points: 7 }');
const REVIEW = 'migrations/20260309-1400-review-table.migql.yaml';
const review = lines('migration: 20260309-1400-review-table', 'uid: 01JF4C9S2M7H5K3P8V6N1Y0E4R', 'parts:', '  - create-table:', '      do: create table review (id bigint not null)');
const VIEWS = 'schema/110-views.sql';

function write(folder: string, files: Record<string, string>): void {
    for (const [file, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
        fs.writeFileSync(path.join(folder, file), text);
    }
}

/** Writes the release file of a version from the project as it is, as `mig release` does. */
async function release(folder: string, version: string): Promise<void> {
    const project = await loadProject(path.join(folder, 'migrations'), { releases: path.join(folder, 'releases') });
    expect(project.problems.filter(problem => problem.severity === 'error')).toEqual([]);
    const listed = toRelease(guardSnippets(project.snippets), readReleases(path.join(folder, 'releases')).set);
    const objects = releaseObjectsOf(readSchemaFolder(path.join(folder, 'schema')).objects);
    write(folder, { [`releases/${version}.yaml`]: writeReleaseFile({ release: version, date: '2026-03-20', ...listed, objects }) });
}

/** A project with the releases 1.1.0 and 1.2.0; after them, the loyalty snippet and the view are edited again. */
async function project(): Promise<string> {
    const folder = folderWith({ [LOYALTY]: loyalty('alter table customer add column loyalty_points integer'), [VIEWS]: 'create view v_customer as select id from customer;\n' });
    await release(folder, '1.1.0');
    write(folder, { [LOYALTY]: loyalty('alter table customer add column loyalty_points bigint', 'changed: An integer is too small'), [REVIEW]: review,
        [VIEWS]: 'create view v_customer as select id, loyalty_points from customer;\ncreate view v_review as select id from review;\n' });
    await release(folder, '1.2.0');
    write(folder, { [LOYALTY]: loyalty('alter table customer add column loyalty_points numeric', 'changed: Parts of a point'), [VIEWS]: 'create view v_other as select 1 as one;\n' });
    return folder;
}

const releasesOf = (folder: string) => {
    const releases = readReleases(path.join(folder, 'releases'));
    expect(releases.problems).toEqual([]);
    return releases.set;
};
const steps = (plan: { snippets: Array<{ name: string, parts: Array<{ steps: Array<{ sql?: string }> }> }> }) =>
    plan.snippets.map(snippet => `${snippet.name}: ${snippet.parts.flatMap(part => part.steps.map(step => step.sql?.replace(/\s+/g, ' '))).join('; ')}`);

// M7.11-AC-06, M7.11-AC-07, M7.11-AC-08
describe('The plan that brings a database to a release', () => {
    test('has the snippets as the release shipped them, not as their files are now, with their test data', async () => {
        const releases = releasesOf(await project());

        const first = await releasedPlan(releases, '1.1.0');
        const second = await releasedPlan(releases, '1.2.0');

        expect(first.lacking).toEqual([]);
        expect(steps(first.plan!)).toEqual(['20260302-0900-customer-loyalty: alter table customer add column loyalty_points integer']);
        expect(steps(second.plan!)).toEqual([
            '20260302-0900-customer-loyalty: alter table customer add column loyalty_points bigint',
            '20260309-1400-review-table: create table review ( id bigint not null )',
        ]);
        expect(first.plan!.snippets[0].testData).toHaveLength(1);
    });

    test('has the views, functions, procedures and triggers of the release, and installs no table', async () => {
        const releases = releasesOf(await project());

        const first = (await releasedPlan(releases, '1.1.0')).plan!;
        const second = (await releasedPlan(releases, '1.2.0')).plan!;

        expect(first.objects.map(object => object.sql)).toEqual(['create view v_customer as select id from customer']);
        expect(second.objects.map(object => object.sql)).toEqual(['create view v_customer as select id, loyalty_points from customer', 'create view v_review as select id from review']);
        expect(second.install).toEqual([]);
    });

    test('takes the settings of the project: the prefix of the ledger, and the phases of a rolling upgrade', async () => {
        const releases = releasesOf(await project());

        const plain = (await releasedPlan(releases, '1.1.0')).plan!;
        const rolling = (await releasedPlan(releases, '1.1.0', { ledgerPrefix: 'shop_', ha: true })).plan!;

        expect([plain.ledgerPrefix, plain.ha]).toEqual(['mig_', undefined]);
        expect([rolling.ledgerPrefix, rolling.ha]).toEqual(['shop_', { compatible: [] }]);
    });

    // M7.11-AC-09
    test('is not known where a release file of the form before lacks a snippet or the objects: the file and what it lacks', async () => {
        const folder = await project();
        const before = (file: string) => fs.writeFileSync(path.join(folder, 'releases', file), lines('release: 1.1.0', 'date: 2026-03-20', 'based-on: []', 'snippets:',
            '  01JF2A6QW3ZK8M4T7R9B5X0C1D: { name: 20260302-0900-customer-loyalty, parts: { add-column: v1:9f3e21ab77c0 } }',
            '  01JF000000000000000000000A: { name: 20260301-0900-older, parts: { p: v1:9f3e21ab77c0 } }'));
        before('1.1.0.yaml');
        const releases = releasesOf(folder);

        expect(await releasedPlan(releases, '1.1.0')).toEqual({ lacking: [{ release: '1.1.0', what: 'snippets' }, { release: '1.1.0', what: 'objects' }] });
        // 1.2.0 has the loyalty snippet again, as it changed it, and its own objects: only the older snippet is missing.
        expect(await releasedPlan(releases, '1.2.0')).toEqual({ lacking: [{ release: '1.1.0', what: 'snippets' }] });
    });

    // M7.11-AC-09
    test('needs no text of a snippet that the database has run: such a snippet is left out, as an archived one is', async () => {
        const folder = await project();
        fs.writeFileSync(path.join(folder, 'releases/1.1.0.yaml'), lines('release: 1.1.0', 'date: 2026-03-20', 'based-on: []', 'snippets:',
            '  01JF000000000000000000000A: { name: 20260301-0900-older, parts: { p: v1:9f3e21ab77c0 } }'));

        const { plan, lacking } = await releasedPlan(releasesOf(folder), '1.2.0', {}, new Set(['01JF000000000000000000000A']));

        expect(lacking).toEqual([]);
        expect(plan!.snippets.map(snippet => snippet.name)).toEqual(['20260302-0900-customer-loyalty', '20260309-1400-review-table']);
    });

    test('of a release that has no file is not known either', async () => {
        expect(await releasedPlan(releasesOf(await project()), '0.9.0')).toEqual({ lacking: [{ release: '0.9.0', what: 'objects' }] });
    });

    test('fails with the problems of a released snippet that this version of MIG-Ace cannot compile', async () => {
        const folder = folderWith({ [LOYALTY]: loyalty('alter table customer add column loyalty_points integer'), [VIEWS]: '' });
        await release(folder, '1.1.0');
        const file = path.join(folder, 'releases/1.1.0.yaml');
        // A view of the release that a snippet names: the build refuses it, as it does for the working tree.
        const released = readReleaseFile(fs.readFileSync(file, 'utf8')).file!;
        fs.writeFileSync(file, writeReleaseFile({ ...released, objects: [{ kind: 'view', name: 'customer', statement: 'create view customer as select 1 as id' }] }));

        await expect(releasedPlan(releasesOf(folder), '1.1.0')).rejects.toThrow(PlanError);
    });
});

// M7.11-AC-02
describe('A snippet that is read back from a release file', () => {
    const BOOKSHOP = path.resolve(import.meta.dirname, '../../../examples/bookshop/migrations');
    const names = fs.readdirSync(BOOKSHOP).sort();
    /** Windows line ends, a comment in the first line, and the line of the schema for editors: what a file may have and a release keeps or evens out. */
    const variants: Array<[string, (text: string) => string]> = [
        ['as its file has it', text => text],
        ['with Windows line ends', text => text.replace(/\n/g, '\r\n')],
        ['with a comment in the first line', text => `# What the shop needed in spring.\n${text}`],
        ['with the line of the schema for editors', text => `# yaml-language-server: $schema=../.migace/migql.schema.json\n${text}`],
    ];

    test.each(variants)('gives the same parts, checksums, test data and doc as its file had, for every snippet of the bookshop, %s', async (_, variant) => {
        const folder = folderWith(Object.fromEntries(names.map(name => [`migrations/${name}`, variant(fs.readFileSync(path.join(BOOKSHOP, name), 'utf8'))])));
        write(folder, { 'schema/10.sql': '' });
        const files = await loadProject(path.join(folder, 'migrations'), { releases: path.join(folder, 'releases') });
        const { compileProject } = await import('../../generators/postgresql/plan.js');
        const expected = (await compileProject(files)).plan.snippets;
        await release(folder, '1.0.0');

        const { plan, lacking } = await releasedPlan(releasesOf(folder), '1.0.0');

        expect(lacking).toEqual([]);
        expect(expected).toHaveLength(names.length);
        expect(plan!.snippets).toEqual(expected);
        expect(expected.some(snippet => snippet.doc !== undefined && (snippet.testData ?? []).length > 0 && snippet.parts.some(part => part.doc !== undefined))).toBe(true);
    });

    test('keeps every comment of its file, and the line of the schema for editors', async () => {
        const commented = (text: string) => `# yaml-language-server: $schema=../.migace/migql.schema.json\n${text.replace('\nparts:\n', '\nparts:\n  # The parts, in their order.\n')}`;
        const folder = folderWith(Object.fromEntries(names.map(name => [`migrations/${name}`, commented(fs.readFileSync(path.join(BOOKSHOP, name), 'utf8'))])));
        write(folder, { 'schema/10.sql': '' });
        await release(folder, '1.0.0');

        const records = releasesOf(folder).at('1.0.0');

        for (const name of names) {
            const written = fs.readFileSync(path.join(folder, 'migrations', name), 'utf8');
            expect(records.find(record => `${record.name}.migql.yaml` === name)?.text, name).toBe(written);
        }
        expect(records.every(record => record.text!.includes('\n  # The parts, in their order.\n') && record.text!.startsWith('# yaml-language-server: '))).toBe(true);
    });
});

// M7.15-AC-07
describe('The plan of a release whose schema/ lost its last object', () => {
    async function withoutObjects(): Promise<string> {
        const folder = folderWith({ [LOYALTY]: loyalty('alter table customer add column loyalty_points integer'), [VIEWS]: 'create view v_customer as select id from customer;\n' });
        await release(folder, '1.1.0');
        write(folder, { [REVIEW]: review, [VIEWS]: '' });
        await release(folder, '1.2.0');
        await release(folder, '1.3.0');
        return folder;
    }

    test('says that a release before it shipped objects, so that its script drops what the ledger records', async () => {
        const releases = releasesOf(await withoutObjects());

        expect((await releasedPlan(releases, '1.2.0')).plan).toMatchObject({ objects: [], shippedObjects: true });
        expect((await releasedPlan(releases, '1.3.0')).plan).toMatchObject({ objects: [], shippedObjects: true });
    });

    test('does not say so of a release that has objects for the first time after it', async () => {
        const folder = folderWith({ [LOYALTY]: loyalty('alter table customer add column loyalty_points integer'), [VIEWS]: '' });
        await release(folder, '1.1.0');
        write(folder, { [VIEWS]: 'create view v_customer as select id from customer;\n' });
        await release(folder, '1.2.0');

        expect((await releasedPlan(releasesOf(folder), '1.1.0')).plan?.shippedObjects).toBeUndefined();
    });
});

// M7.15-AC-03: found in the walks of the bookshop
describe('The plan of a release in a project with rolling upgrades', () => {
    test('is built also when a released snippet takes a view away for a time: the way to a release is the past, and no rolling upgrade runs it', async () => {
        const folder = folderWith({ [LOYALTY]: loyalty('alter table customer alter column loyalty_points type bigint'), [VIEWS]: 'create view v_points as select sum(loyalty_points) as points from customer;\n' });
        await release(folder, '1.1.0');

        const { plan, lacking } = await releasedPlan(releasesOf(folder), '1.1.0', { ha: true });

        expect(lacking).toEqual([]);
        expect(plan!.snippets.map(snippet => snippet.name)).toEqual(['20260302-0900-customer-loyalty']);
    });

    // M7.17-AC-15: the way to a release runs in one go, with the application stopped
    test('has every part in the form for a stopped application: a rename is one statement that keeps what the column has, and a drop and an index are as written', async () => {
        const folder = folderWith({ [LOYALTY]: lines('migration: 20260302-0900-customer-loyalty', 'uid: 01JF2A6QW3ZK8M4T7R9B5X0C1D', 'parts:',
            '  - rename:', '      column-rename: { table: customer, from: mail, to: email }',
            '  - drop:', '      do: alter table customer drop column note',
            '  - index:', '      do: create index ix_customer_email on customer (email)',
            '  - later:', '      do: alter table customer drop column fax', '      phase: finish') });
        fs.mkdirSync(path.join(folder, 'schema'));
        await release(folder, '1.1.0');

        const { plan } = await releasedPlan(releasesOf(folder), '1.1.0', { ha: true });

        expect(steps(plan!)).toEqual(['20260302-0900-customer-loyalty: alter table customer rename column mail to email; alter table customer drop column note; '
            + 'create index ix_customer_email on customer (email); alter table customer drop column fax']);
        expect(plan!.snippets[0].parts.map(part => part.phase)).toEqual([undefined, undefined, undefined, 'finish']);
    });

    // M7.17-AC-16
    test('a snippet that a release has gets no note about what is generated in another form: the note is for the author of a new part', async () => {
        const folder = folderWith({ [LOYALTY]: loyalty('alter table customer drop column fax') });
        fs.mkdirSync(path.join(folder, 'schema'));
        await release(folder, '1.1.0');
        write(folder, { [REVIEW]: lines('migration: 20260309-1400-review-table', 'uid: 01JF4C9S2M7H5K3P8V6N1Y0E4R', 'parts:', '  - drop:', '      do: alter table customer drop column note') });

        const { notes } = await compileProject(await loadProject(path.join(folder, 'migrations')), { ha: true, releases: releasesOf(folder) });

        expect(notes.map(note => note.file)).toEqual(['20260309-1400-review-table.migql.yaml']);
    });
});
