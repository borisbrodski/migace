import { Ajv2020 } from 'ajv/dist/2020.js';
import { parse as parseYaml } from 'yaml';
import { describe, expect, test } from 'vitest';
import { settingsSchema } from '../src/schemas.js';
import { DEFINITIONS } from '../src/settings.js';

const ajv = () => new Ajv2020({ allErrors: true, strict: true, strictRequired: false, allowUnionTypes: true });
const problems = (schema: object, yaml: string): string[] => {
    const validate = ajv().compile(schema);
    return validate(parseYaml(yaml)) ? [] : validate.errors!.map(error => `${error.instancePath} ${error.message}`);
};

/** For every setting: values that its check takes, and values that it refuses. The schema says the same. */
const VALUES: Record<string, { right: unknown[], wrong: unknown[] }> = {
    'name': { right: ['bookshop', 'a', 'book-shop.2'], wrong: ['', '-bookshop', 'book shop', 7, 'b'.repeat(64)] },
    'dialects': { right: [['postgresql'], []], wrong: ['postgresql', ['oracle'], [7]] },
    'postgresql.version': { right: [15, 18], wrong: [14, 16.5, '16'] },
    'postgresql.schema': { right: ['public', 'shop'], wrong: ['', 7, null] },
    // M7.21-AC-22
    'postgresql.native-sql.standard-conforming-strings': { right: ['on', 'off', true, false], wrong: ['sometimes', 'ON', 1, null, ['off']] },
    // M7.39-AC-06
    'postgresql.time-zone': { right: ['UTC', 'Europe/Berlin', 'Etc/GMT+5'], wrong: ['', 'Berlin time', "UTC'; drop", 7, null] },
    'schema': { right: ['schema', 'db/schema/'], wrong: ['', '  ', 7] },
    'migrations': { right: ['migrations'], wrong: ['', true] },
    'baselines': { right: ['baselines'], wrong: ['', []] },
    'releases': { right: ['releases'], wrong: ['', 1] },
    'archive': { right: ['archive'], wrong: ['', null] },
    'ledger.prefix': { right: ['mig_', '_m2'], wrong: ['Mig_', '2mig', '', 7] },
    'ha.enabled': { right: [true, false], wrong: ['true', 1] },
    'ha.baseline': { right: ['1.2.0', '1.10'], wrong: [1.1, true] },
    'ha.max-releases': { right: [1, 7], wrong: [0, 1.5, '7'] },
    'ha.triggers.track': { right: [true, false], wrong: ['yes'] },
    'ha.triggers.allowed': { right: [[], ['audit_book']], wrong: ['audit_book', [7]] },
    'ha.triggers.unknown': { right: ['ignore', 'warning', 'error'], wrong: ['stop', true] },
    'color': { right: ['auto', 'always', 'never'], wrong: ['yes', true] },
    'llm.endpoint': { right: ['http://localhost:8080/v1', 'https://llm.example.org', 'file:answers.json'], wrong: ['localhost', 'http://', 7] },
    'llm.model': { right: ['a-model'], wrong: ['', 7] },
    'llm.api-key': { right: ['a-key'], wrong: ['', 7] },
    'llm.timeout': { right: [300, 1, '300'], wrong: [0, -1, 1.5, '0', 'soon'] },
    'llm.context-length': { right: [1000, 8000, '8000'], wrong: [999, '999', 8000.5, 'long'] },
    'make.doc': { right: ['short', 'full'], wrong: ['long', true] },
    'editor.schema-state': { right: ['on', 'off'], wrong: ['', 'auto', true, false] },
    'editor.schema-state-seconds': { right: [1, 30, '45'], wrong: [0, -1, 1.5, 'soon'] },
    'editor.schema-state-memory': { right: [256, 4096, '512'], wrong: [255, 0, 1.5, 'much'] },
};

const taken = (name: string, value: unknown): boolean => {
    try {
        DEFINITIONS.find(each => each.name === name)!.check(value);
        return true;
    } catch {
        return false;
    }
};

// M8.1-AC-01
describe('The JSON Schema of every setting', () => {
    test('there are values to try for every setting', () => {
        expect(Object.keys(VALUES)).toEqual(DEFINITIONS.map(each => each.name));
    });

    test.each(DEFINITIONS.map(each => [each.name, each] as const))('%s: the schema takes what the check takes, refuses what it refuses, and describes the setting', (name, definition) => {
        const validate = ajv().compile(definition.schema);

        for (const value of VALUES[name].right) {
            expect([value, taken(name, value), validate(value)]).toEqual([value, true, true]);
        }
        for (const value of VALUES[name].wrong) {
            expect([value, taken(name, value), validate(value)]).toEqual([value, false, false]);
        }
        expect(definition.doc).toMatch(/^[A-Z].*\.$/s);
    });
});

// M8.1-AC-01
describe('The JSON Schema of the project file', () => {
    const schema = settingsSchema('project');

    test('takes every setting that the project file may hold, nested by the dots of its name, with its description', () => {
        expect(problems(schema, [
            'name: bookshop', 'dialects: [postgresql]', 'postgresql:', '  version: 16', '  schema: shop', 'schema: db/schema', 'ledger:', '  prefix: m_',
            'ha:', '  enabled: true', '  baseline: "1.10"', '  triggers:', '    allowed: [audit_book]', '    unknown: error', 'color: never', 'llm:', '  timeout: 60', 'make:', '  doc: full',
        ].join('\n'))).toEqual([]);
        const { properties } = schema as { properties: Record<string, { description?: string, properties?: Record<string, { description?: string, default?: unknown }> }> };
        expect(properties.ha.properties!.enabled).toMatchObject({ type: 'boolean', default: false, description: DEFINITIONS.find(each => each.name === 'ha.enabled')!.doc });
        expect(properties.ha.description).toBe('The settings of rolling upgrades.');
    });

    test('takes an empty file, and a group with nothing below it', () => {
        expect(problems(schema, '')).toEqual([]);
        expect(problems(schema, 'ha:\n')).toEqual([]);
    });

    test('refuses a setting that does not exist, a wrong value, a secret, and a value where settings belong', () => {
        expect(problems(schema, 'dialect: [postgresql]')).toEqual([' must NOT have additional properties']);
        expect(problems(schema, 'ha:\n  enabled: "yes"')).toEqual(['/ha/enabled must be boolean']);
        expect(problems(schema, 'llm:\n  api-key: a-key')).toEqual(['/llm must NOT have additional properties']);
        expect(problems(schema, 'ha: true')).toEqual(['/ha must be object,null']);
    });

    test('names itself', () => {
        expect(schema).toMatchObject({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'MIG-Ace project file, migace.yaml' });
    });
});

// M8.1-AC-01
describe('The JSON Schema of the local file and of the user file', () => {
    test.each(['local', 'user'] as const)('%s: takes the settings of a computer, the secret among them, and no setting of the project', kind => {
        const schema = settingsSchema(kind);

        expect(problems(schema, 'color: always\nllm:\n  endpoint: http://localhost:8080/v1\n  api-key: a-key\nmake:\n  doc: full')).toEqual([]);
        expect(problems(schema, 'dialects: [postgresql]')).toEqual([' must NOT have additional properties']);
        expect(problems(schema, 'llm:\n  timeout: soon')).not.toEqual([]);
    });

    test('each names its file', () => {
        expect(settingsSchema('local')).toMatchObject({ title: 'MIG-Ace local file, migace.local.yaml' });
        expect(settingsSchema('user')).toMatchObject({ title: 'MIG-Ace user file, config.yaml' });
    });
});
