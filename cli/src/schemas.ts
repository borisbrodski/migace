import { readText } from '@openbrod/migace-core';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { releaseFileSchema, SNIPPET_SCHEMA_FILE, snippetSchema } from '@openbrod/migace-migql';
import { type Definition, DEFINITIONS, GROUP_DOCS, LOCAL_FILE, PROJECT_FILE } from './settings.js';

type Schema = Record<string, unknown>;

const DRAFT = 'https://json-schema.org/draft/2020-12/schema';

/** The three files that hold settings. The local file and the user file hold the settings of a computer only. */
export type SettingsFile = 'project' | 'local' | 'user';

const SETTINGS_FILES: Record<SettingsFile, { title: string, description: string, holds(definition: Definition): boolean }> = {
    project: {
        title: `MIG-Ace project file, ${PROJECT_FILE}`,
        description: 'The settings of a project. The file is committed, so it holds no secret.',
        holds: definition => !definition.secret,
    },
    local: {
        title: `MIG-Ace local file, ${LOCAL_FILE}`,
        description: 'The settings of this computer for one project. The file stands next to the project file and is not committed.',
        holds: definition => definition.kind === 'machine',
    },
    user: {
        title: 'MIG-Ace user file, config.yaml',
        description: 'The settings of this computer for every project of the user.',
        holds: definition => definition.kind === 'machine',
    },
};

/**
 * The JSON Schema of a file of settings. A setting with dots in its name stands below the keys before the dots, as the
 * reader of the files takes it; a key that groups settings can stand with nothing below it.
 */
export function settingsSchema(file: SettingsFile): Schema {
    const { title, description, holds } = SETTINGS_FILES[file];
    const group = (prefix: string): { properties: Schema, additionalProperties: false } => {
        const properties: Schema = {};
        for (const definition of DEFINITIONS.filter(each => holds(each) && each.name.startsWith(prefix))) {
            const [key, ...below] = definition.name.slice(prefix.length).split('.');
            if (below.length === 0) {
                properties[key] = { description: definition.doc, ...definition.schema, ...(definition.default === undefined ? {} : { default: definition.default }) };
            } else if (!(key in properties)) {
                properties[key] = { description: GROUP_DOCS[`${prefix}${key}`], type: ['object', 'null'], ...group(`${prefix}${key}.`) };
            }
        }
        return { properties, additionalProperties: false };
    };
    return { $schema: DRAFT, title, description, type: ['object', 'null'], ...group('') };
}

/** The version of the form of the fingerprint file. */
export const FINGERPRINT_FILE_FORMAT = 3;

/** The JSON Schema of the fingerprint file that `mig compile` writes next to the script. The client contract holds a copy. */
export function fingerprintFileSchema(): Schema {
    return {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        title: 'The fingerprint file of a migration script of MIG-Ace',
        description: 'A build writes this file next to the migration script. An application reads the fingerprint from it and compares it with the one that the last run without a failure stored in the database, in the meta table of the ledger: the table "<ledger-prefix>meta" in the schema of the application.',
        type: 'object',
        required: ['fingerprint', 'script', 'ledger-prefix', 'format'],
        additionalProperties: false,
        properties: {
            $schema: {
                type: 'string',
                description: 'Where an editor finds the JSON Schema of this file: a path relative to the file, written by mig compile.',
            },
            fingerprint: {
                type: 'string',
                pattern: '^s1:[0-9a-f]{64}$',
                description: 'The fingerprint of the script: "s1:" and the SHA-256 digest, in hexadecimal digits, of the script without its line "-- @migace fingerprint …" and without the lines behind it that say what the script is: "-- @migace release", "revision", "built", "migace" and "releases".',
            },
            release: {
                type: 'string',
                minLength: 1,
                description: 'Only where the build knows it: the release whose release file holds this fingerprint, the newest when several do. A script that was built between two releases has none. A message names a release together with its fingerprint, never alone: two builds can carry the same version.',
            },
            revision: {
                type: 'string',
                minLength: 1,
                description: 'Which revision of the project the script was built from: the commit of its git repository, with a word when the working tree had changes, or what the build gave with --revision. No part of the fingerprint: two builds of the same sources have one fingerprint.',
            },
            built: {
                type: 'string',
                pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z$',
                description: 'When the script was built, in UTC. No part of the fingerprint.',
            },
            script: {
                type: 'string',
                minLength: 1,
                description: 'The file name of the script, without a folder. The script is in the folder of this file.',
            },
            'ledger-prefix': {
                type: 'string',
                pattern: '^[a-z_][a-z0-9_]*$',
                description: 'The start of the names of the tables of the ledger, as the database holds them. The meta table, which holds the fingerprint under the key "fingerprint" and the state of the last run under the key "run", has this prefix and the name "meta".',
            },
            name: {
                type: 'string',
                pattern: '^[A-Za-z0-9]([A-Za-z0-9_.-]{0,61}[A-Za-z0-9])?$',
                description: 'Only in the file of a project that names its setup: the name of the setup. In a cluster, every pod that uses the schema carries it as the value of the label "migace.openbrod.org/setup".',
            },
            compatible: {
                type: 'array',
                items: {
                    type: 'object',
                    required: ['fingerprint'],
                    additionalProperties: false,
                    properties: {
                        release: {
                            type: 'string',
                            minLength: 1,
                            description: 'The release behind the fingerprint, the newest when several releases have the same script.',
                        },
                        fingerprint: {
                            type: 'string',
                            pattern: '^s1:[0-9a-f]{64}$',
                            description: 'The fingerprint of the script of that release.',
                        },
                    },
                },
                description: 'Only in the file of a script with phases: the releases from which the phase start of the script may run, the oldest first, each with the fingerprint of its script. A database that is finished at one of them can be upgraded while its application runs.',
            },
            format: {
                const: FINGERPRINT_FILE_FORMAT,
                description: 'The version of the form of this file.',
            },
        },
    };
}

/**
 * The JSON Schema of `migace-runner.yaml`, the file with which a host names the databases that the runner upgrades.
 * The runner reads the file itself and refuses the same things with the line; the schema is for the editor of a host.
 * `migace-runner init` writes an example, and a test holds the example against this schema.
 */
export function runnerFileSchema(): Schema {
    const text = (description: string) => ({ type: ['string', 'null'], description });
    return {
        $schema: DRAFT,
        title: 'The connections of the runner of MIG-Ace',
        description: 'The databases that "migace-runner" upgrades, each by a name. No password stands in this file, only the place it comes from.',
        type: 'object',
        additionalProperties: false,
        properties: {
            connections: {
                type: ['object', 'null'],
                description: 'The connections by their names. "--connection <name>" or the environment variable MIGACE_CONNECTION picks one.',
                additionalProperties: { $ref: '#/$defs/connection' },
            },
        },
        $defs: {
            connection: {
                type: 'object',
                required: ['url'],
                additionalProperties: false,
                properties: {
                    url: {
                        type: 'string',
                        description: 'The address of the database for the JDBC driver, with its options, such as jdbc:postgresql://db.example.org:5432/bookshop?sslmode=verify-full. It holds no password.',
                        // What the runner takes for a password in an address: an option "password", or a user with a password before the host.
                        not: { anyOf: [{ pattern: '[Pp][Aa][Ss][Ss][Ww][Oo][Rr][Dd]=[^&;\\s]' }, { pattern: '://[^/:@\\s]*:[^@/\\s]*@' }] },
                    },
                    user: text('The user that runs the migration. Without it the driver takes the user of the system.'),
                    schema: text('The schema of the migration. Without it, the schema of the session.'),
                    password: {
                        description: 'Where the password comes from: a file, an environment variable, a command whose output is the password, or "ask" for the keyboard. Never the password itself.',
                        oneOf: [
                            { type: 'null' },
                            { const: 'ask', description: 'The password is asked for at the keyboard.' },
                            {
                                type: 'object',
                                additionalProperties: false,
                                minProperties: 1,
                                maxProperties: 1,
                                properties: {
                                    file: { type: 'string', minLength: 1, description: 'The path of a file that holds the password and nothing else. Only its owner should be able to read it.' },
                                    env: { type: 'string', minLength: 1, description: 'The name of an environment variable that holds the password.' },
                                    command: {
                                        type: 'array',
                                        minItems: 1,
                                        items: { type: ['string', 'number', 'boolean'] },
                                        description: 'A program and its arguments, as a list. No shell reads it. It runs at every connect; what it prints is the password, and what it writes to its error output is shown.',
                                    },
                                },
                            },
                        ],
                    },
                },
            },
        },
    };
}

/** The folder of the schemas in a project, relative to the project folder. It is committed. */
export const SCHEMAS_FOLDER = '.migace/schemas';

/** The file of the schema of each kind of file. The release file refers to the schema of a snippet by its name. */
export const SCHEMA_FILES = {
    snippet: SNIPPET_SCHEMA_FILE,
    release: 'release.schema.json',
    project: 'migace.schema.json',
    local: 'migace.local.schema.json',
    user: 'user.schema.json',
    fingerprint: 'fingerprint.schema.json',
    runner: 'migace-runner.schema.json',
} as const;

/** The line by which a schema says which version of MIG-Ace wrote it. */
const writtenBy = (version: string) => `Written by "mig schemas" of MIG-Ace ${version}. Do not edit this file: the command writes it again.`;
const WRITTEN_BY = /"\$comment": "Written by \\"mig schemas\\" of MIG-Ace (\S+)\. /;

/**
 * What a command says about schemas that another version of MIG-Ace wrote, or nothing: for schemas of this version,
 * and for a project that has none. One file of another version is enough.
 */
export function schemasWarning(project: string, version: string): string | undefined {
    const folder = path.join(project, SCHEMAS_FOLDER);
    const versions = Object.values(SCHEMA_FILES).filter(file => fs.existsSync(path.join(folder, file)))
        .map(file => WRITTEN_BY.exec(readText(path.join(folder, file)))?.[1]);
    const other = versions.filter(each => each !== version);
    if (other.length === 0) {
        return undefined;
    }
    const theirs = other.find(each => each !== undefined);
    return `the schemas in ${SCHEMAS_FOLDER}/ are ${other.includes(undefined) ? `not those of this MIG-Ace, ${version}` : `of MIG-Ace ${theirs}, and this is MIG-Ace ${version}`}. Write them again: mig schemas`;
}

/** The text of every schema file as this version writes it, by the name of the file, in the order of the names. */
export function schemaTexts(version: string): Map<string, string> {
    const schemas: Record<keyof typeof SCHEMA_FILES, Schema> = {
        snippet: snippetSchema(),
        release: releaseFileSchema(),
        project: settingsSchema('project'),
        local: settingsSchema('local'),
        user: settingsSchema('user'),
        fingerprint: fingerprintFileSchema(),
        runner: runnerFileSchema(),
    };
    const text = ({ $schema, ...rest }: Schema) => `${JSON.stringify({ $schema, $comment: writtenBy(version), ...rest }, null, 2)}\n`;
    return new Map(Object.entries(SCHEMA_FILES).map(([kind, file]) => [file, text(schemas[kind as keyof typeof SCHEMA_FILES])] as const)
        .sort(([one], [other]) => (one < other ? -1 : 1)));
}

/** The schema files of a project that are not as this version writes them, in the order of their names. */
export function schemaProblems(project: string, version: string): Array<{ file: string, problem: 'missing' | 'different' }> {
    return [...schemaTexts(version)].flatMap(([file, text]): Array<{ file: string, problem: 'missing' | 'different' }> => {
        const at = path.join(project, SCHEMAS_FOLDER, file);
        if (!fs.existsSync(at)) {
            return [{ file, problem: 'missing' }];
        }
        return readText(at) === text ? [] : [{ file, problem: 'different' }];
    });
}

/** Writes the schema files that are missing or different. The result names them. */
export function writeSchemas(project: string, version: string): string[] {
    const texts = schemaTexts(version);
    const files = schemaProblems(project, version).map(each => each.file);
    fs.mkdirSync(path.join(project, SCHEMAS_FOLDER), { recursive: true });
    for (const file of files) {
        fs.writeFileSync(path.join(project, SCHEMAS_FOLDER, file), texts.get(file)!);
    }
    return files;
}

/** Writes the schemas of a project that lacks one of them. Schemas of another version stay as they are: a command warns about them. */
export function ensureSchemas(project: string, version: string): void {
    if (Object.values(SCHEMA_FILES).some(file => !fs.existsSync(path.join(project, SCHEMAS_FOLDER, file)))) {
        writeSchemas(project, version);
    }
}

/**
 * The path from a folder of the project to one of its schemas, with `/`: an editor reads it relative to the file that
 * names it. A folder outside the project gets none, because nothing ties that place to the project.
 */
export function schemaReference(project: string, folder: string, kind: keyof typeof SCHEMA_FILES): string | undefined {
    const inside = path.relative(project, folder);
    if (inside.startsWith('..') || path.isAbsolute(inside)) {
        return undefined;
    }
    return path.relative(folder, path.join(project, SCHEMAS_FOLDER, SCHEMA_FILES[kind])).split(path.sep).join('/');
}

/** The line at the top of a YAML file by which the YAML server of an editor finds the schema of the file. */
export function yamlSchemaLine(reference: string): string {
    return `# yaml-language-server: $schema=${reference}\n`;
}
