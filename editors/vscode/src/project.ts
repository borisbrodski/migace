import * as fs from 'node:fs';
import * as path from 'node:path';

/** The file that makes a folder a project of MIG-Ace. */
export const PROJECT_FILE = 'migace.yaml';
const LOCAL_FILE = 'migace.local.yaml';
const SNIPPET_ENDING = '.migql.yaml';

/** The project of a file: the nearest folder at or above it that has a project file. A file in no project has none. */
export function projectOf(file: string): string | undefined {
    let folder = path.dirname(file);
    for (;;) {
        if (fs.existsSync(path.join(folder, PROJECT_FILE))) {
            return folder;
        }
        const above = path.dirname(folder);
        if (above === folder) {
            return undefined;
        }
        folder = above;
    }
}

/** The folders of a project that decide what a file is, relative to the project folder. */
export interface Folders {
    migrations: string;
    releases: string;
    archive: string;
}

/**
 * The folders as the text of a project file names them, or their defaults. The three settings stand at the start of a
 * line with a plain value, so the file is not parsed: the extension needs no YAML reader for this.
 */
export function foldersOf(projectFile: string): Folders {
    const named = (setting: keyof Folders) => {
        const value = new RegExp(`^${setting}:[ \\t]*(.*?)[ \\t]*$`, 'm').exec(projectFile)?.[1].replace(/^(["'])(.*)\1$/, '$2').replace(/[\\/]+$/, '');
        return value === undefined || value === '' ? setting : value;
    };
    return { migrations: named('migrations'), releases: named('releases'), archive: named('archive') };
}

/** What a file is for MIG-Ace. An archived snippet and a snippet inside a release folder are read, and are no active snippets. */
export type Kind = 'snippet' | 'archived' | 'release' | 'project' | 'local';

export function kindOf(file: string, project: string | undefined, folders: Folders): Kind | undefined {
    if (project === undefined) {
        return file.endsWith(SNIPPET_ENDING) ? 'snippet' : undefined;
    }
    const inside = (folder: string) => {
        const way = path.relative(path.join(project, folder), file);
        return !way.startsWith('..') && !path.isAbsolute(way);
    };
    if (file.endsWith(SNIPPET_ENDING)) {
        return inside(folders.archive) || inside(folders.releases) ? 'archived' : 'snippet';
    }
    if (path.dirname(file) === project) {
        return path.basename(file) === PROJECT_FILE ? 'project' : path.basename(file) === LOCAL_FILE ? 'local' : undefined;
    }
    return inside(folders.releases) && file.endsWith('.yaml') ? 'release' : undefined;
}

/** The snippet files below a folder of a project, in the order of their paths. */
function snippetsIn(folder: string): string[] {
    return fs.existsSync(folder)
        ? fs.readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith(SNIPPET_ENDING)).sort().map(file => path.join(folder, file))
        : [];
}

/**
 * The snippet behind a word of a release file: a uid, or the name of a snippet. The result is the file of the snippet
 * and the line of the uid or of the name, counted from 0. A release file names its snippets by both, so an author who
 * reads one can go to the snippet.
 */
export function snippetBehind(word: string, project: string, folders: Folders): { file: string, line: number } | undefined {
    const files = [...snippetsIn(path.join(project, folders.migrations)), ...snippetsIn(path.join(project, folders.archive))];
    if (/^\d{8}-\d{4}-[a-z0-9-]+$/.test(word)) {
        const file = files.find(each => path.basename(each) === `${word}${SNIPPET_ENDING}`);
        return file === undefined ? undefined : { file, line: Math.max(0, fs.readFileSync(file, 'utf8').split('\n').findIndex(line => /^(migration|repair):/.test(line))) };
    }
    if (!/^[0-9A-Z]{10,}$/.test(word)) {
        return undefined;
    }
    for (const file of files) {
        const line = fs.readFileSync(file, 'utf8').split('\n').findIndex(each => each.replace(/\r$/, '') === `uid: ${word}`);
        if (line >= 0) {
            return { file, line };
        }
    }
    return undefined;
}

/** A language server that can be started: its start file, its version, and whether the project or the extension brings it. */
export interface Server {
    source: 'project' | 'bundled';
    version: string;
    module: string;
}

/** The package `migace` that is installed in a folder, when there is one that says so itself. */
function installedIn(folder: string): { version: string, module: string } | undefined {
    const home = path.join(folder, 'node_modules', 'migace');
    try {
        const manifest = JSON.parse(fs.readFileSync(path.join(home, 'package.json'), 'utf8')) as { name?: string, version?: string };
        return manifest.name === 'migace' && typeof manifest.version === 'string' ? { version: manifest.version, module: path.join(home, 'bin', 'mig.mjs') } : undefined;
    } catch {
        return undefined;
    }
}

/**
 * The language server for a project: the one of the package that the project has installed, in its folder or above it,
 * as Node would find it; otherwise the one in the folder `bundled`, which the extension brings.
 */
export function serverOf(project: string | undefined, bundled: string): Server {
    for (let folder = project; folder !== undefined; folder = path.dirname(folder) === folder ? undefined : path.dirname(folder)) {
        const installed = installedIn(folder);
        if (installed) {
            return { source: 'project', ...installed };
        }
    }
    return { source: 'bundled', ...installedIn(bundled)! };
}

/** How far the names of tables and columns of a file are, as its language server says with the notification `migace/names`. */
export interface Names {
    state: 'waiting' | 'building' | 'checked' | 'unchecked' | 'off';
    reason?: string;
}

/**
 * What the status bar shows of the language server that runs, and of the names of the file that is shown, where
 * the language server has said how far they are.
 */
export function statusOf(server: Server, names?: Names): { text: string, tooltip: string } {
    const { text, tooltip } = server.source === 'project'
        ? { text: `MIG-Ace ${server.version}`, tooltip: `The language server of MIG-Ace ${server.version}, which this project has installed.` }
        : {
            text: `MIG-Ace ${server.version} (bundled)`,
            tooltip: `The language server of MIG-Ace ${server.version}, which the extension brings. A project that installs the npm package migace gets the server of its own version.`,
        };
    if (names === undefined) {
        return { text, tooltip };
    }
    const why = names.reason === undefined ? '' : `: ${/[.!?]$/.test(names.reason) ? names.reason : `${names.reason}.`}`;
    switch (names.state) {
        case 'waiting':
            return {
                text: `${text}: basic support`,
                tooltip: `${tooltip}\nBasic support: the names of tables and columns are checked with your first edit, or when you have looked at this snippet for five seconds.`,
            };
        case 'building':
            return { text: `${text}: names are not checked yet`, tooltip: `${tooltip}\nThe names of tables and columns are not checked yet: the schema before this snippet is being built.` };
        case 'checked':
            return { text, tooltip: `${tooltip}\nFull support: the names of tables and columns are checked.` };
        default:
            return { text: `${text}: names are ${names.state === 'off' ? 'off' : 'not checked'}`, tooltip: `${tooltip}\nThe names of tables and columns are not checked${why}` };
    }
}
