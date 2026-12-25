import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import { parse as parseYaml } from 'yaml';
import { describe, expect, test } from 'vitest';
import { SCHEMA_FILES, schemaProblems, SCHEMAS_FOLDER } from '../src/schemas.js';
import { version } from '../src/version.js';
import { BOOKSHOP, bookshopCopy, mig } from './support.js';

const root = (folder: string) => fileURLToPath(new URL(`../../${folder}`, import.meta.url));

/** The projects that the repository holds, the bookshop and the two samples, and how many snippets and release files each has at least. */
const PROJECTS = [
    ['the bookshop', BOOKSHOP, 10, 4],
    ['the plain Java sample', root('samples/plain-java/migace'), 0, 0],
    ['the Spring Boot sample', root('samples/spring-boot-bookshop/src/main/migace'), 1, 1],
] as const;

type Kind = keyof typeof SCHEMA_FILES;

/** A plain JSON Schema validator over the schema files of a project, as an editor reads them. */
function validators(project: string): Record<Kind, ValidateFunction> {
    const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false, allowUnionTypes: true });
    const schema = (kind: Kind) => JSON.parse(fs.readFileSync(path.join(project, SCHEMAS_FOLDER, SCHEMA_FILES[kind]), 'utf8')) as object;
    ajv.addSchema(schema('snippet'), SCHEMA_FILES.snippet);
    const compiled = (kind: Kind) => (kind === 'snippet' ? ajv.getSchema(SCHEMA_FILES.snippet)! : ajv.compile(schema(kind)));
    return Object.fromEntries((Object.keys(SCHEMA_FILES) as Kind[]).map(kind => [kind, compiled(kind)])) as Record<Kind, ValidateFunction>;
}

const files = (folder: string, ending: string): string[] => (fs.existsSync(folder)
    ? fs.readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith(ending)).sort().map(file => path.join(folder, file))
    : []);

// M8.1-AC-04
describe.each(PROJECTS)('The files of %s', (_name, project, leastSnippets, leastReleases) => {
    const valid = validators(project);
    const problems = (kind: Kind, file: string): string[] => {
        const text = fs.readFileSync(file, 'utf8');
        return valid[kind](file.endsWith('.json') ? JSON.parse(text) : parseYaml(text)) ? [] : valid[kind].errors!.map(error => `${path.basename(file)}${error.instancePath} ${error.message}`);
    };

    test('its schemas are those that this version of MIG-Ace writes', () => {
        expect(schemaProblems(project, version())).toEqual([]);
    });

    test('the project file, every snippet and every release file is valid against its schema', () => {
        const snippets = [...files(path.join(project, 'migrations'), '.migql.yaml'), ...files(path.join(project, 'archive'), '.migql.yaml')];
        const releases = files(path.join(project, 'releases'), '.yaml');

        expect(snippets.length).toBeGreaterThanOrEqual(leastSnippets);
        expect(releases.length).toBeGreaterThanOrEqual(leastReleases);
        expect(problems('project', path.join(project, 'migace.yaml'))).toEqual([]);
        expect(snippets.flatMap(file => problems('snippet', file))).toEqual([]);
        expect(releases.flatMap(file => problems('release', file))).toEqual([]);
    });
});

// M8.1-AC-04
describe('The other files of a project', () => {
    test('the fingerprint file that mig compile writes for the bookshop is valid against its schema', async () => {
        const folder = bookshopCopy();
        await mig(['compile'], { cwd: folder });

        const valid = validators(folder).fingerprint;

        expect(valid(JSON.parse(fs.readFileSync(path.join(folder, 'build/migace/migration-script-pg.json'), 'utf8'))), JSON.stringify(valid.errors)).toBe(true);
    });

    test('a local file and a user file as the manual shows them are valid against their schemas', () => {
        const valid = validators(BOOKSHOP);
        const text = 'color: never\nllm:\n  endpoint: http://localhost:8080/v1\n  model: a-model\n  api-key: a-key\n';

        expect(valid.local(parseYaml(text))).toBe(true);
        expect(valid.user(parseYaml(text))).toBe(true);
    });
});

/** For each kind of file: a file that is right, and the same with one thing wrong. */
const SNIPPET = 'migration: 20260302-0900-order-note\nuid: 01JG0000000000000000000001\nparts:\n  - add-note:\n      do: alter table orders add column note varchar(200)\n';
const RELEASE = 'format: 2\nrelease: 1.0.0\ndate: 2026-03-20\nbased-on: []\nchecksums: {}\nobjects: []\nsnippets: []\n';
const FINGERPRINT = JSON.stringify({ fingerprint: `s1:${'ab12'.repeat(16)}`, script: 'migration-script-pg.sql', 'ledger-prefix': 'mig_', format: 3 });
const WRONG: Array<[Kind, string, string, string, string]> = [
    ['snippet', 'an unknown key', SNIPPET, 'uid: ', 'uuid: '],
    ['snippet', 'a wrong type', SNIPPET, 'parts:\n  - add-note:\n      do: alter table orders add column note varchar(200)\n', 'parts: add a note\n'],
    ['snippet', 'a missing mandatory key', SNIPPET, 'migration: 20260302-0900-order-note\n', ''],
    ['project', 'an unknown key', 'dialects: [postgresql]\n', 'dialects', 'dialect'],
    ['project', 'a wrong type', 'ha:\n  enabled: true\n', 'true', 'sometimes'],
    ['local', 'an unknown key', 'color: never\n', 'color', 'colour'],
    ['local', 'a wrong type', 'color: never\n', 'never', 'blue'],
    ['user', 'an unknown key', 'make:\n  doc: full\n', 'doc', 'docs'],
    ['user', 'a wrong type', 'make:\n  doc: full\n', 'full', '7'],
    ['release', 'an unknown key', RELEASE, 'date: ', 'day: '],
    ['release', 'a wrong type', RELEASE, 'objects: []', 'objects: none'],
    ['release', 'a missing mandatory key', RELEASE, 'format: 2\n', ''],
    ['fingerprint', 'an unknown key', FINGERPRINT, '"script"', '"skript"'],
    ['fingerprint', 'a wrong type', FINGERPRINT, '"format":3', '"format":"3"'],
    ['fingerprint', 'a missing mandatory key', FINGERPRINT, ',"ledger-prefix":"mig_"', ''],
];

// M8.1-AC-04
describe('A wrong file is refused by a plain JSON Schema validator', () => {
    const valid = validators(BOOKSHOP);
    const read = (kind: Kind, text: string): unknown => (kind === 'fingerprint' ? JSON.parse(text) : parseYaml(text));

    test.each(WRONG)('%s with %s', (kind, _what, right, from, to) => {
        expect(right).toContain(from);

        expect(valid[kind](read(kind, right)), JSON.stringify(valid[kind].errors)).toBe(true);
        expect(valid[kind](read(kind, right.replace(from, to)))).toBe(false);
    });

    test('the list has every kind of file, each with an unknown key and a wrong type', () => {
        for (const kind of Object.keys(SCHEMA_FILES)) {
            expect(WRONG.filter(([each]) => each === kind).map(([, what]) => what)).toEqual(expect.arrayContaining(['an unknown key', 'a wrong type']));
        }
    });
});
