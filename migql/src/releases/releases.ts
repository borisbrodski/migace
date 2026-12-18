import * as fs from 'node:fs';
import * as path from 'node:path';
import { ReleaseSet } from './guard.js';
import { readReleaseFile, type ReleaseFile, type ReleasePlaces } from './release-file.js';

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
        const read = readReleaseFile(fs.readFileSync(path.join(folder, name), 'utf8'));
        problems.push(...read.problems.map(problem => ({ file: name, ...problem })));
        if (!read.file || !read.places) {
            continue;
        }
        const version = name.slice(0, -RELEASE_ENDING.length);
        if (read.file.release !== version) {
            problems.push({ file: name, ...read.places.release, message: `The file ${name} is the release ${version}, and "release" says ${read.file.release}. A release file is written by "mig release" and not renamed.` });
            continue;
        }
        files.push({ name, file: read.file, places: read.places });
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
