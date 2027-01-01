import { readText } from '@openbrod/migace-core';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { LangiumDocument } from 'langium';
import { parse } from 'yaml';

const PROJECT_FILE = 'migace.yaml';

/**
 * The checks that only an editor makes: hints for an author who is typing, which no command prints. A language server
 * switches them on. The commands leave them off: what a command reports is decided by the proof, not by a rule of thumb.
 */
export class EditorChecks {
    enabled = false;

    /**
     * Whether the project of a document upgrades while older instances of the application run: `ha.enabled` of the
     * nearest project file at or above the file. A document in no project, and a project file that cannot be read, say
     * no; so does an archived snippet, which every database has run and which is no longer in the script.
     */
    rolling(document: LangiumDocument): boolean {
        if (document.uri.scheme !== 'file') {
            return false;
        }
        const file = document.uri.fsPath;
        for (let folder = path.dirname(file); ; folder = path.dirname(folder)) {
            if (fs.existsSync(path.join(folder, PROJECT_FILE))) {
                const settings = settingsOf(path.join(folder, PROJECT_FILE));
                const archive = path.join(folder, typeof settings?.archive === 'string' && settings.archive.trim() !== '' ? settings.archive : 'archive');
                const archived = !path.relative(archive, file).startsWith('..') && !path.isAbsolute(path.relative(archive, file));
                return settings?.ha?.enabled === true && !archived;
            }
            if (path.dirname(folder) === folder) {
                return false;
            }
        }
    }
}

/** The settings of a project file that the checks of an editor need. A file that cannot be read is the matter of the commands; here it gives nothing. */
function settingsOf(file: string): { ha?: { enabled?: unknown }, archive?: unknown } | undefined {
    try {
        const settings: unknown = parse(readText(file));
        return typeof settings === 'object' && settings !== null ? settings : undefined;
    } catch {
        return undefined;
    }
}
