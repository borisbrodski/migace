import * as fs from 'node:fs';
import * as path from 'node:path';
import { PGLITE } from '@openbrod/migace-postgresql';
import { uriOfFile } from '@openbrod/migace-migql/server';
import { describe, expect, test } from 'vitest';
import { ProjectsOfAnEditor } from '../src/ls-findings.js';
import { bookshopCopy, folderWith, mig, temporaryFolder } from './support.js';

const WIDENING = 'migrations/20260615-0900-order-total-bigint.migql.yaml';
const NO_UID = ['migration: 20261206-0900-order-total', 'parts:', '  - double-the-total:', '      do: update orders set total = total * 2', ''].join('\n');
const NEW = 'migrations/20261206-0900-order-total.migql.yaml';

/** The projects of an editor on a computer of its own: no variable, no user file and no home folder of the real one. */
const projectsOfAnEditor = () => new ProjectsOfAnEditor(PGLITE, { env: {}, home: temporaryFolder(), platform: 'linux', temporary: temporaryFolder() });

/** What an editor shows for a file: `line:column kind: message`, as the command prints it behind the name of the file. */
const shown = (found: ReadonlyMap<string, Array<{ range: { start: { line: number, character: number }, end: { line: number, character: number } }, severity?: number, message: string }>>, file: string) =>
    (found.get(uriOfFile(file)) ?? []).map(each => `${each.range.start.line + 1}:${each.range.start.character + 1}: ${each.severity === 1 ? 'error' : 'warning'}: ${each.message}`);

/** The lines that `mig compile` prints for a file of the project, without the name of the file. */
async function compiled(folder: string, file: string): Promise<string[]> {
    const { stderr } = await mig(['compile'], { cwd: folder });
    return stderr.split('\n').filter(line => line.startsWith(`${file}:`)).map(line => line.slice(file.length + 1));
}

// M8.1-AC-06
describe('The findings of mig compile for an editor', () => {
    test('are those that the command prints for the project, at the same places: a warning of the plan in the bookshop', async () => {
        const folder = bookshopCopy();
        const projects = projectsOfAnEditor();

        const { files, findings } = (await projects.findings(folder, () => undefined))!;

        expect(shown(findings, path.join(folder, WIDENING))).toEqual(await compiled(folder, WIDENING));
        expect(shown(findings, path.join(folder, WIDENING))).toHaveLength(1);
        expect([...findings.keys()]).toEqual([uriOfFile(path.join(folder, WIDENING))]);
        // Every snippet of the project is named, so that a finding that is gone can be taken away.
        expect(files).toHaveLength(fs.readdirSync(path.join(folder, 'migrations')).length);
        expect(files).toContain(uriOfFile(path.join(folder, WIDENING)));
    });

    test('are those of the text that the author has typed, not of the file: a snippet without a uid', async () => {
        const folder = bookshopCopy();
        const file = path.join(folder, NEW);
        fs.writeFileSync(file, NO_UID.replace('parts:', 'uid: 01JG0000000000000000000009\nparts:'));
        const projects = projectsOfAnEditor();
        expect(shown((await projects.findings(folder, () => undefined))!.findings, file)).toEqual([]);

        const typed = (await projects.findings(folder, each => (each === file ? NO_UID : undefined)))!.findings;

        expect(shown(typed, file)).toEqual(['1:12: error: the snippet has no uid. Every snippet needs one; the ledger knows a snippet by it.']);
        fs.writeFileSync(file, NO_UID);
        expect(shown(typed, file)).toEqual(await compiled(folder, NEW));
    });

    test('mark the word at their place', async () => {
        const folder = bookshopCopy();
        const file = path.join(folder, NEW);
        fs.writeFileSync(file, NO_UID);

        const [finding] = (await projectsOfAnEditor().findings(folder, () => undefined))!.findings.get(uriOfFile(file))!;

        // "migration: 20261206-0900-order-total": the name of the snippet, from column 12 to the end of the line.
        expect(finding.range).toEqual({ start: { line: 0, character: 11 }, end: { line: 0, character: 36 } });
        expect(finding.source).toBe('mig compile');
    });

    test('a folder that is no project has none and stops nothing', async () => {
        expect(await projectsOfAnEditor().findings(folderWith({ 'notes.txt': '' }), () => undefined)).toBeUndefined();
    });

    // M8.1: validation in every file of MIG-Ace
    test('a project that the commands refuse has its finding in the file that is wrong, with the text and the line of the command', async () => {
        const wrongValue = folderWith({ 'migace.yaml': '# the bookshop\ndialects: [oracle]\n', 'migrations/keep.txt': '', 'schema/10.sql': '' });
        const local = folderWith({ 'migace.yaml': '', 'migace.local.yaml': 'color: never\ncolour: always\n', 'migrations/keep.txt': '', 'schema/10.sql': '' });

        const refused = (await projectsOfAnEditor().findings(wrongValue, () => undefined))!;
        const inLocal = (await projectsOfAnEditor().findings(local, () => undefined))!;

        expect(refused.files).toEqual([]);
        expect(refused.refused).toEqual({
            file: uriOfFile(path.join(wrongValue, 'migace.yaml')),
            finding: { range: { start: { line: 1, character: 0 }, end: { line: 1, character: 9 } }, severity: 1, source: 'mig compile', message: 'dialects lists the databases of the project; this version knows postgresql only, not oracle.' },
        });
        expect((await mig(['compile'], { cwd: wrongValue })).stderr).toBe(`mig compile: migace.yaml:2: ${refused.refused!.finding.message}\n`);
        expect(inLocal.refused).toMatchObject({ file: uriOfFile(path.join(local, 'migace.local.yaml')), finding: { range: { start: { line: 1, character: 0 } }, message: expect.stringMatching(/^there is no setting "colour"/) } });
    });

    test('a refusal that names no line stands at the top of the project file: a folder that a setting names and that is not there', async () => {
        const folder = folderWith({ 'migace.yaml': '' });

        const { refused } = (await projectsOfAnEditor().findings(folder, () => undefined))!;

        expect(refused).toMatchObject({ file: uriOfFile(path.join(folder, 'migace.yaml')), finding: { range: { start: { line: 0, character: 0 } }, message: expect.stringMatching(/^the folder migrations\/ of the setting migrations does not exist\./) } });
    });

    test('a project that is fine is not refused', async () => {
        expect((await projectsOfAnEditor().findings(bookshopCopy(), () => undefined))!.refused).toBeUndefined();
    });

    test('a finding of mig compile in a file of schema/ has no snippet to stand in, and is left to the command', async () => {
        const folder = bookshopCopy();
        fs.appendFileSync(path.join(folder, 'schema', '101-generated.sql'), '\ncreate tabel oops (id bigint);\n');
        const { stderr } = await mig(['compile'], { cwd: folder });
        expect(stderr).toMatch(/^schema\/101-generated\.sql:\d+:\d+: error: /m);

        const { findings } = (await projectsOfAnEditor().findings(folder, () => undefined))!;

        expect([...findings.keys()].filter(uri => uri.endsWith('.sql'))).toEqual([]);
    });

    test('a defect of MIG-Ace is not swallowed', async () => {
        const broken = { ...PGLITE, describe: () => Promise.reject(new Error('the engine fell over')) };

        await expect(new ProjectsOfAnEditor(broken, { env: {}, home: temporaryFolder(), platform: 'linux', temporary: temporaryFolder() }).findings(bookshopCopy(), () => undefined))
            .rejects.toThrow('the engine fell over');
    });

    test('a project is loaded once and then only read again where it changed', async () => {
        const folder = bookshopCopy();
        const file = path.join(folder, NEW);
        const projects = projectsOfAnEditor();
        await projects.findings(folder, () => undefined);

        fs.writeFileSync(file, NO_UID);
        const after = (await projects.findings(folder, () => undefined))!;

        expect(shown(after.findings, file)).toHaveLength(1);
        expect(after.files).toContain(uriOfFile(file));
        expect(projects.loaded).toBe(1);
    });
});
