import * as fs from 'node:fs';
import * as path from 'node:path';

const PROJECT_FILE = 'migace.yaml';

const isProject = (folder: string): boolean => fs.existsSync(path.join(folder, PROJECT_FILE));

/**
 * M8.7-AC-09: whether a file or a folder belongs to a project that lies inside one of the folders of a language
 * server. A project is a folder with a migace.yaml, and a file belongs to the nearest one above it. An editor starts
 * a server for each project, and the server of the outer project is told about everything in its folder: what belongs
 * to a project inside is the business of the server of that project.
 *
 * Only a folder that is a project itself is looked at. A server that was started for a folder above several projects
 * serves all of them, as before.
 */
export function ofAProjectInside(file: string, folders: readonly string[]): boolean {
    for (const folder of folders) {
        const below = path.relative(folder, file);
        if (below === '' || below.startsWith('..') || path.isAbsolute(below) || !isProject(folder)) {
            continue;
        }
        // The file itself may be the folder of the project inside: the walk starts at it.
        for (let at = file; at !== folder && path.dirname(at) !== at; at = path.dirname(at)) {
            if (isProject(at)) {
                return true;
            }
        }
    }
    return false;
}
