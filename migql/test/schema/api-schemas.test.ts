import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { releaseFileSchema, SNIPPET_SCHEMA_FILE, snippetSchema } from '../../src/api.js';

const committed = (name: string) => JSON.parse(fs.readFileSync(fileURLToPath(new URL(`../../schema/${name}`, import.meta.url)), 'utf8')) as unknown;

// M8.1-AC-01
describe('The schemas that the commands write into a project', () => {
    test('the schema of a snippet is the one of the grammar, without a file of MigQL at hand', () => {
        expect(snippetSchema()).toEqual(committed(SNIPPET_SCHEMA_FILE));
    });

    test('the schema of a release file refers to that of a snippet by the name of its file', () => {
        expect(releaseFileSchema()).toEqual(committed('release.schema.json'));
        expect(JSON.stringify(releaseFileSchema())).toContain(`"$ref":"${SNIPPET_SCHEMA_FILE}"`);
    });
});
