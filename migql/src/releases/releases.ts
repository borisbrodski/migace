import { readText } from '@openbrod/migace-core';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { checksumsOfText } from '../checksum/of-text.js';
import { ReleaseSet } from './guard.js';
import { objectLabel, readReleaseFile, type ReleaseDigests, type ReleaseFile, type ReleasePlace, type ReleasePlaces, sameChecksum, sameDigest } from './release-file.js';

export const RELEASE_ENDING = '.yaml';

/** A problem of a release file, with its place. Line and column start at 1. */
export interface ReleaseProblem {
    /** The name of the file in the folder of the releases. */
    file: string;
    line: number;
    column: number;
    message: string;
}

/** The release files of a project. A file with a problem is not among the files. */
export interface Releases {
    files: Array<{ name: string, file: ReleaseFile, places: ReleasePlaces }>;
    set: ReleaseSet;
    problems: ReleaseProblem[];
}

/** Reads the release files of a folder: the files that end in `.yaml`. A project without a release has no such folder. */
export function readReleases(folder: string): Releases {
    const names = fs.existsSync(folder)
        ? fs.readdirSync(folder, { withFileTypes: true }).filter(entry => entry.isFile() && entry.name.endsWith(RELEASE_ENDING)).map(entry => entry.name)
        : [];
    // By characters, not by the rules of a language: the order is the same on every computer.
    names.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const problems: ReleaseProblem[] = [];
    const files: Releases['files'] = [];
    for (const name of names) {
        const read = readReleaseFile(readText(path.join(folder, name), `${path.basename(folder)}/${name}`));
        problems.push(...read.problems.map(problem => ({ file: name, ...problem })));
        if (!read.file || !read.places) {
            continue;
        }
        const version = name.slice(0, -RELEASE_ENDING.length);
        if (read.file.release !== version) {
            problems.push({ file: name, ...read.places.release, message: `The file ${name} is the release ${version}, and "release" says ${read.file.release}. A release file is written by "mig release" and not renamed.` });
            continue;
        }
        const edited = copyProblems(read.file, read.places, read.digests ?? new Map());
        problems.push(...edited.map(problem => ({ file: name, ...problem })));
        if (edited.length === 0) {
            files.push({ name, file: read.file, places: read.places });
        }
    }
    const byName = new Map(files.map(each => [each.file.release, each.file]));
    for (const { name, file, places } of files) {
        file.basedOn.forEach((other, index) => {
            if (!byName.has(other) && !names.includes(other + RELEASE_ENDING)) {
                problems.push({ file: name, ...places.basedOn[index], message: `The release ${file.release} builds on the release ${other}, and there is no file ${other}${RELEASE_ENDING}.` });
            } else if (buildsOn(byName, other, file.release)) {
                problems.push({ file: name, ...places.basedOn[index], message: `The release ${file.release} builds on the release ${other}, which builds on the release ${file.release} again.` });
            }
        });
    }
    return { files, set: new ReleaseSet(files.map(each => each.file)), problems };
}

/** Whether a release builds on another one, directly or through others. */
function buildsOn(byName: Map<string, ReleaseFile>, from: string, target: string, seen = new Set<string>()): boolean {
    if (from === target) {
        return true;
    }
    if (seen.has(from)) {
        return false;
    }
    seen.add(from);
    return (byName.get(from)?.basedOn ?? []).some(each => buildsOn(byName, each, target, seen));
}

/**
 * A release file holds a copy of every snippet that it records, and the checksums guard the copy: a copy that does not
 * give them, a record without a copy and a copy without a record each say that somebody edited the file. The digests
 * guard every character of a copy and of the statement of an object, a comment and a `doc` too.
 * A file of the form before has no copies and nothing to check.
 */
function copyProblems(file: ReleaseFile, places: ReleasePlaces, digests: ReleaseDigests): Array<ReleasePlace & { message: string }> {
    if (file.texts === undefined) {
        return [];
    }
    const problems: Array<ReleasePlace & { message: string }> = [];
    const edited = (place: ReleasePlace, what: string) => problems.push({ ...place, message: `The release file was edited: ${what}. A release file is written by "mig release" and never edited.` });
    const records = new Map([...file.snippets, ...file.changed]);
    for (const [uid, record] of records) {
        const text = file.texts.get(uid);
        const copy = `its copy of the snippet ${record.name} (${uid})`;
        if (text === undefined) {
            edited(places.uids.get(uid)!, `the snippet ${record.name} (${uid}) is recorded, and the list "snippets" does not have it`);
            continue;
        }
        const place = places.texts.get(uid)!;
        const name = /^(?:migration|repair):[ \t]*(\S+)/m.exec(text)?.[1];
        const checksums = checksumsOfText(text);
        const more = [...checksums.keys()].find(part => !record.parts.has(part));
        const wrong = [...record.parts].find(([part, checksum]) => !checksums.has(part) || !sameChecksum(checksum, checksums.get(part)!))?.[0];
        if (name !== record.name) {
            edited(place, `${copy} has the name ${name ?? ''}`);
        } else if (wrong !== undefined) {
            edited(place, checksums.has(wrong) ? `${copy} does not give the recorded checksum of the part "${wrong}"` : `${copy} has no part "${wrong}"`);
        } else if (more !== undefined) {
            edited(place, `${copy} has the part "${more}", which the file does not record`);
        } else if (!digests.has(uid)) {
            edited(place, `${copy} has no digest under "digests"`);
        } else if (!sameDigest(digests.get(uid)!.digest, text)) {
            edited(place, `${copy} does not give the recorded digest of its text`);
        }
    }
    for (const uid of [...file.texts.keys()].filter(each => !records.has(each))) {
        edited(places.texts.get(uid)!, `the list "snippets" has the snippet ${uid}, which the file does not record`);
    }
    const objects = file.objects ?? [];
    objects.forEach((object, index) => {
        const recorded = digests.get(objectLabel(object));
        if (recorded === undefined) {
            edited(places.objects[index], `the ${objectLabel(object)} has no digest under "digests"`);
        } else if (!sameDigest(recorded.digest, object.statement)) {
            edited(places.objects[index], `the statement of the ${objectLabel(object)} does not give its recorded digest`);
        }
    });
    // A record without its copy is reported above: its digest is no second finding.
    const known = new Set([...records.keys(), ...file.texts.keys(), ...objects.map(objectLabel)]);
    for (const [name, recorded] of [...digests].filter(([each]) => !known.has(each))) {
        edited({ line: recorded.line, column: places.digests?.column ?? recorded.column }, `"digests" has ${name}, which the file does not have`);
    }
    return problems;
}
