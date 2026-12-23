import type { Checksum } from '../../src/checksum/checksum.js';
import { type ReleaseFile, type ReleaseObject, shortChecksum } from '../../src/releases/release-file.js';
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

/**
 * The digest of the definition of every view, function and procedure of a release, as `view <name>`: what the proof
 * of rolling upgrades compares with `schema/`. A release that was made with rolling upgrades records them; for another
 * one they follow from its objects. Nothing for a release file of the form before that records none.
 */
export function definitionsOf(file: ReleaseFile): Map<string, string> | undefined {
    return file.definitions ?? definitionsOfObjects(schemaOfRelease(file)?.objects);
}

/** The digests as `mig release` records them with rolling upgrades: a trigger has none. */
export function definitionsOfObjects(objects: Array<Pick<SchemaObject, 'kind' | 'identity' | 'checksum'>>): Map<string, string>;
export function definitionsOfObjects(objects: Array<Pick<SchemaObject, 'kind' | 'identity' | 'checksum'>> | undefined): Map<string, string> | undefined;
export function definitionsOfObjects(objects: Array<Pick<SchemaObject, 'kind' | 'identity' | 'checksum'>> | undefined): Map<string, string> | undefined {
    return objects && new Map(objects.filter(object => object.kind !== 'trigger').map(object => [`${object.kind} ${object.identity}`, shortChecksum(object.checksum as Checksum)]));
}
