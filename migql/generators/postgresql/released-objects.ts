import type { ReleaseFile, ReleaseObject } from '../../src/releases/release-file.js';
import { readSchemaText, type SchemaFolder, type SchemaObject } from './schema-folder.js';

/**
 * The views, functions, procedures and triggers of `schema/` as a release file keeps them: each with its statement
 * as written, and with the comments and grants that belong to it. With them a database of the release can be built
 * again long after `schema/` has changed.
 *
 * Call `loadModule()` of libpg-query before reading.
 */
export function releaseObjectsOf(objects: Array<Pick<SchemaObject, 'kind' | 'identity' | 'sql' | 'extras' | 'phase'>>): ReleaseObject[] {
    return objects.map(object => ({
        kind: object.kind,
        name: object.identity,
        statement: [`${object.phase === 'finish' ? '-- @migace phase finish\n' : ''}${object.sql}`, ...object.extras].join(';\n\n'),
    }));
}

/**
 * What a release file keeps of `schema/`: its views, functions, procedures and triggers, in the order of the file,
 * and no statement of an install. Nothing for a release file of the form before, which keeps none: what the release
 * had is not known then.
 */
export function schemaOfRelease(file: ReleaseFile): SchemaFolder | undefined {
    if (file.objects === undefined) {
        return undefined;
    }
    const schema: SchemaFolder = { install: [], objects: [], extensions: [], problems: [] };
    file.objects.forEach((object, index) => readSchemaText(schema, `release ${file.release}, object ${index + 1}`, object.statement));
    return schema;
}
