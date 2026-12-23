import { RELEASE_FORMAT } from '../releases/release-file.js';

/** The file of the JSON Schema of a snippet, which stands next to the schema of a release file. */
export const SNIPPET_SCHEMA_FILE = 'migql.schema.json';

const SCALAR = ['string', 'number', 'boolean', 'null'];
const CHECKSUM = { type: 'string', pattern: '^v\\d+:[0-9a-f]{12,64}$' };

/** What a release file records of a snippet: its name and the checksum of every part. `more` adds the keys of a changed snippet. */
function recorded(description: string, more: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        description,
        type: 'object',
        additionalProperties: {
            type: 'object',
            properties: {
                name: { description: 'The name of the snippet with its time stamp, as its file has it without the folder.', type: SCALAR },
                parts: { description: 'The checksum of every part, by the name of the part.', type: 'object', additionalProperties: CHECKSUM },
                ...more,
            },
            required: ['name', 'parts', ...Object.keys(more)],
            additionalProperties: false,
        },
    };
}

/**
 * The JSON Schema of a release file, `releases/<version>.yaml`, in the form that `mig release` writes. The entries
 * of its list `snippets` are snippets, so their schema is the one of a snippet file, which stands in the same folder.
 */
export function releaseFileSchema(): Record<string, unknown> {
    return {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        title: 'MIG-Ace release file',
        description: 'What one release of a project ships. "mig release" writes the file, and nobody edits it.',
        type: 'object',
        properties: {
            format: { description: 'The form of the file.', const: RELEASE_FORMAT },
            release: { description: 'The version of the release, which is the name of the file.', type: SCALAR },
            date: { description: 'The day of the release.', type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
            fingerprint: { description: 'The fingerprint of the migration script of the release.', type: 'string', pattern: '^s\\d+:[0-9a-f]{64}$' },
            'ha-relevant': { description: 'With rolling upgrades: whether instances of this release can be running when the next upgrade starts.', type: 'boolean' },
            'based-on': { description: 'The releases that this one builds on.', type: 'array', items: { type: SCALAR } },
            checksums: recorded('The snippets that are new in the release, by their uid.'),
            changed: recorded('The released snippets that were changed on purpose, by their uid.', { reason: { description: 'Why the snippet was changed.', type: 'string' } }),
            definitions: {
                description: 'With rolling upgrades: every view, function and procedure of the release with the digest of its definition.',
                type: 'object',
                additionalProperties: CHECKSUM,
            },
            digests: {
                description: 'The digest of the text of every snippet of the list "snippets", by its uid, and of the statement of every object, by its kind and name.',
                type: 'object',
                additionalProperties: { type: 'string', pattern: '^t\\d+:[0-9a-f]{12,64}$' },
            },
            objects: {
                description: 'The views, functions, procedures and triggers that schema/ had at the release, in the order of its files.',
                type: 'array',
                items: {
                    type: 'object',
                    properties: {
                        kind: { enum: ['view', 'function', 'procedure', 'trigger'] },
                        name: { description: 'The name; of a function and a procedure with the types of its parameters, of a trigger with its table.', type: 'string' },
                        statement: { description: 'The statement that creates the object, with the comments and grants that belong to it.', type: 'string' },
                    },
                    required: ['kind', 'name', 'statement'],
                    additionalProperties: false,
                },
            },
            snippets: {
                description: 'The snippets that are new or changed in the release, each as its file had it.',
                type: 'array',
                items: { $ref: SNIPPET_SCHEMA_FILE },
            },
        },
        required: ['format', 'release', 'date', 'based-on', 'checksums', 'objects', 'snippets'],
        additionalProperties: false,
    };
}
