import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { parse as parseYaml } from 'yaml';
import { describe, expect, test } from 'vitest';
import { RELEASE_FORMAT } from '../../src/releases/release-file.js';
import { releaseFileSchema, SNIPPET_SCHEMA_FILE } from '../../src/schema/release-schema.js';
import { yamlSchema } from '../../src/schema/yaml-schema.js';
import { createMigql, lines } from '../support.js';

const { services } = createMigql();

const SCHEMA_FILE = fileURLToPath(new URL('../../schema/release.schema.json', import.meta.url));
const RELEASES = fileURLToPath(new URL('../../../examples/bookshop/releases', import.meta.url));

const schema = releaseFileSchema();
const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false, allowUnionTypes: true });
ajv.addSchema(yamlSchema(services.migql.Grammar), SNIPPET_SCHEMA_FILE);
const validate = ajv.compile(schema);
const problems = (yaml: string) => (validate(parseYaml(yaml)) ? [] : validate.errors!.map(error => `${error.instancePath} ${error.message}`));

const HEAD = ['format: 2', 'release: 1.1.0', 'date: 2026-03-20', 'based-on: [ 1.0.0 ]', 'checksums: {}', 'objects: []'];
const file = (...more: string[]) => lines(...HEAD, ...more);

// M7.11-AC-01
describe('The JSON Schema of a release file', () => {
    test('is a file next to the schema of a snippet, generated and up to date', () => {
        const text = JSON.stringify(schema, null, 2) + '\n';
        if (process.env.GENERATOR_TEST === 'generate') {
            fs.writeFileSync(SCHEMA_FILE, text);
        }

        expect(fs.readFileSync(SCHEMA_FILE, 'utf8')).toBe(text);
        expect(fs.existsSync(path.join(path.dirname(SCHEMA_FILE), SNIPPET_SCHEMA_FILE))).toBe(true);
    });

    test('uses the schema of a snippet for the entries of the list "snippets"', () => {
        expect((schema as never as { properties: { snippets: { items: unknown } } }).properties.snippets.items).toEqual({ $ref: SNIPPET_SCHEMA_FILE });
        expect(problems(file('snippets:', '  - migration: 20260302-0900-a', '    uid: 01JF2A6QW3ZK8M4T7R9B5X0C1D', '    parts:', '      - p:', '          do: delete from t'))).toEqual([]);
        expect(problems(file('snippets:', '  - migration: 20260302-0900-a', '    part: []'))).toEqual(['/snippets/0 must NOT have additional properties']);
    });

    test('accepts every release file of the bookshop', () => {
        const names = fs.readdirSync(RELEASES);

        expect(names.length).toBeGreaterThan(3);
        for (const name of names) {
            expect(problems(fs.readFileSync(path.join(RELEASES, name), 'utf8')), name).toEqual([]);
        }
    });

    test('says the format that this version writes', () => {
        expect((schema as never as { properties: { format: unknown } }).properties.format).toMatchObject({ const: RELEASE_FORMAT });
        expect(problems(file('snippets: []').replace('format: 2', 'format: 3'))).toEqual(['/format must be equal to constant']);
    });

    test('accepts the keys of a release with rolling upgrades, and of one that changed a snippet on purpose', () => {
        expect(problems(lines('format: 2', 'release: 1.10', 'date: 2026-03-20', `fingerprint: s1:${'ab12'.repeat(16)}`, 'ha-relevant: true', 'based-on: []',
            'checksums:', '  A: { name: 20260302-0900-a, parts: { p: v1:9f3e21ab77c0 } }',
            'changed:', '  B:', '    name: 20260309-1400-b', '    parts: { p: v1:9f3e21ab77c0 }', '    reason: A reason',
            'definitions:', '  view v: v1:9f3e21ab77c0',
            'objects:', '  - kind: view', '    name: v', '    statement: |', '      create view v as select 1 as one', 'snippets: []'))).toEqual([]);
    });

    test.each([
        ['a file of the form before, without a format', lines('release: 1', 'date: 2026-03-20', 'based-on: []', 'snippets: {}'), "must have required property 'format'"],
        ['a key that a release file does not have', file('snippets: []', 'more: 1'), 'must NOT have additional properties'],
        ['a checksum without its rule', file('snippets: []').replace('checksums: {}', 'checksums: { A: { name: a, parts: { p: 9f3e21 } } }'), '/checksums/A/parts/p must match pattern'],
        ['an object of a kind that is none', file('snippets: []').replace('objects: []', 'objects: [ { kind: table, name: t, statement: s } ]'), '/objects/0/kind must be equal to one of the allowed values'],
        ['a changed snippet without its reason', file('changed: { A: { name: a, parts: {} } }', 'snippets: []'), "/changed/A must have required property 'reason'"],
    ])('refuses %s', (_, text, message) => {
        expect(problems(text).join('\n')).toContain(message);
    });
});
