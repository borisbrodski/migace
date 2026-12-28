import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { compileProject, PlanError } from '../../generators/postgresql/plan.js';
import { loadProject } from '../../src/project.js';
import { RELEASED_PART } from '../../src/releases/project-guard.js';
import { lines } from '../support.js';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';

const folders: string[] = [];

afterEach(() => {
    for (const folder of folders.splice(0)) {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});

function projectWith(files: Record<string, string>): string {
    const folder = temporaryFolder('migql-archive-');
    folders.push(folder);
    fs.mkdirSync(path.join(folder, 'migrations'));
    for (const [file, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
        fs.writeFileSync(path.join(folder, file), text);
    }
    return folder;
}

const load = (folder: string) => loadProject(path.join(folder, 'migrations'), { releases: path.join(folder, 'releases'), archive: path.join(folder, 'archive') });
const snippet = (name: string, uid: string, ...rest: string[]) => lines(`migration: ${name}`, `uid: ${uid}`, ...rest);
const OLD = snippet('20250301-0900-old-table', '01JA0000000000000000000001', 'parts:', '  - create:', '      do: create table old_one (id bigint)', '  - fill:', '      do: delete from old_one');
const NEW = snippet('20260302-0900-new-column', '01JB0000000000000000000002', 'parts:', '  - add:', '      do: alter table old_one add column a integer');
const shown = (problems: Array<{ file: string, line: number, column: number, severity: string, message: string }>) => problems.map(each => `${each.file}:${each.line}:${each.column}: ${each.severity}: ${each.message}`);

describe('The archive of a project', () => {
    // M7.3 choice 3
    test('is read with the project: its snippets are marked as archived, with their file relative to the folder of the snippets', async () => {
        const project = await load(projectWith({ 'archive/2025/20250301-0900-old-table.migql.yaml': OLD, 'migrations/20260302-0900-new-column.migql.yaml': NEW }));

        expect(project.problems).toEqual([]);
        expect(project.snippets.map(each => [each.file, each.archived])).toEqual([
            ['../archive/2025/20250301-0900-old-table.migql.yaml', true],
            ['20260302-0900-new-column.migql.yaml', false],
        ]);
        expect(project.files).toEqual(['../archive/2025/20250301-0900-old-table.migql.yaml', '20260302-0900-new-column.migql.yaml']);
    });

    test('is not there in a project that never archived: the folder does not have to exist', async () => {
        const project = await load(projectWith({ 'migrations/20260302-0900-new-column.migql.yaml': NEW }));

        expect(project.snippets.map(each => each.archived)).toEqual([false]);
    });

    test('is not read when nobody names it', async () => {
        const folder = projectWith({ 'archive/2025/20250301-0900-old-table.migql.yaml': OLD, 'migrations/20260302-0900-new-column.migql.yaml': NEW });

        expect((await loadProject(path.join(folder, 'migrations'))).files).toEqual(['20260302-0900-new-column.migql.yaml']);
    });

    // M7.3-AC-05
    test('leaves the plan: the plan has no part of an archived snippet, and names the snippet as archived', async () => {
        const project = await load(projectWith({ 'archive/2025/20250301-0900-old-table.migql.yaml': OLD, 'migrations/20260302-0900-new-column.migql.yaml': NEW }));

        const { plan } = await compileProject(project);

        expect(plan.snippets.map(each => each.name)).toEqual(['20260302-0900-new-column']);
        expect(plan.archived).toEqual([{ uid: '01JA0000000000000000000001', name: '20250301-0900-old-table' }]);
    });

    test('is not in the plan of a project without archived snippets', async () => {
        const { plan } = await compileProject(await load(projectWith({ 'migrations/20260302-0900-new-column.migql.yaml': NEW })));

        expect('archived' in plan).toBe(false);
    });

    // M7.3-AC-05
    test('changes nothing in the plan of the snippets that stay', async () => {
        const both = projectWith({ 'migrations/20250301-0900-old-table.migql.yaml': OLD, 'migrations/20260302-0900-new-column.migql.yaml': NEW });
        const before = (await compileProject(await load(both))).plan.snippets.find(each => each.name === '20260302-0900-new-column');
        fs.mkdirSync(path.join(both, 'archive/2025'), { recursive: true });
        fs.renameSync(path.join(both, 'migrations/20250301-0900-old-table.migql.yaml'), path.join(both, 'archive/2025/20250301-0900-old-table.migql.yaml'));

        const after = (await compileProject(await load(both))).plan.snippets;

        expect(after).toEqual([before]);
    });

    // M7.3-AC-08
    test('makes "ran" on an archived part true in the script, without a look into the ledger', async () => {
        const repair = snippet('20260401-0900-repair', '01JC0000000000000000000003', 'parts:', '  - fix:', '      when: ran old-table.fill', '      do: delete from old_one where id < 0',
            '  - other:', '      when: ran new-column.add', '      do: delete from old_one where id < 1');
        const project = await load(projectWith({
            'archive/2025/20250301-0900-old-table.migql.yaml': OLD, 'migrations/20260302-0900-new-column.migql.yaml': NEW, 'migrations/20260401-0900-repair.migql.yaml': repair,
        }));

        const { plan } = await compileProject(project);
        const [fix, other] = plan.snippets.find(each => each.name === '20260401-0900-repair')!.parts;

        expect(fix.when).toEqual({ sql: 'true', text: 'ran old-table.fill' });
        expect(other.when!.sql).toContain('migace_ran');
    });

    // M7.3-AC-09
    test('keeps its slugs taken: a slug of an archived and an active snippet is the error of today', async () => {
        const twin = snippet('20260501-0900-old-table', '01JD0000000000000000000004', 'parts:', '  - p:', '      do: delete from old_one');
        const project = await load(projectWith({ 'archive/2025/20250301-0900-old-table.migql.yaml': OLD, 'migrations/20260501-0900-old-table.migql.yaml': twin }));

        expect(shown(project.problems).map(line => line.split('. Slugs')[0])).toEqual([
            '../archive/2025/20250301-0900-old-table.migql.yaml:1:12: error: The slug "old-table" is also used by 20260501-0900-old-table.migql.yaml',
            '20260501-0900-old-table.migql.yaml:1:12: error: The slug "old-table" is also used by 20250301-0900-old-table.migql.yaml',
        ]);
        await expect(compileProject(project)).rejects.toBeInstanceOf(PlanError);
    });

    // M7.3-AC-09
    test('is still watched by the guard of released snippets', async () => {
        const folder = projectWith({ 'archive/2025/20250301-0900-old-table.migql.yaml': OLD, 'migrations/20260302-0900-new-column.migql.yaml': NEW });
        const { toRelease } = await import('../../src/releases/guard.js');
        const { guardSnippets } = await import('../../src/releases/project-guard.js');
        const { writeReleaseFile } = await import('../../src/releases/release-file.js');
        const { ReleaseSet } = await import('../../src/releases/guard.js');
        fs.mkdirSync(path.join(folder, 'releases'));
        fs.writeFileSync(path.join(folder, 'releases/1.0.0.yaml'), writeReleaseFile({ release: '1.0.0', date: '2026-03-20', ...toRelease(guardSnippets((await load(folder)).snippets), new ReleaseSet([])) }));
        expect((await load(folder)).problems).toEqual([]);

        fs.writeFileSync(path.join(folder, 'archive/2025/20250301-0900-old-table.migql.yaml'), OLD.replace('delete from old_one', 'delete from old_one where id > 0'));
        const { problems } = await load(folder);

        expect(problems.map(each => `${each.file}:${each.line}: ${each.code}`)).toEqual([`../archive/2025/20250301-0900-old-table.migql.yaml:6: ${RELEASED_PART}`]);
    });

    // M7.3-AC-11
    test('warns about a file outside the folder of its year, with the folder where it belongs', async () => {
        const project = await load(projectWith({
            'archive/20250301-0900-old-table.migql.yaml': OLD,
            'archive/2024/20260302-0900-new-column.migql.yaml': NEW,
        }));

        expect(shown(project.problems)).toEqual([
            '../archive/20250301-0900-old-table.migql.yaml:1:12: warning: An archived snippet stands in the folder of its year. This one belongs in 2025/ of the archive.',
            '../archive/2024/20260302-0900-new-column.migql.yaml:1:12: warning: An archived snippet stands in the folder of its year. This one belongs in 2026/ of the archive.',
        ].sort());
    });
});
