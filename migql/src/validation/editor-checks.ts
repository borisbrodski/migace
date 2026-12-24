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
     * nearest project file at or above the file. A document in no project, and a project file that cannot be read, say no.
     */
    rolling(document: LangiumDocument): boolean {
        if (document.uri.scheme !== 'file') {
            return false;
        }
        for (let folder = path.dirname(document.uri.fsPath); ; folder = path.dirname(folder)) {
            const file = path.join(folder, PROJECT_FILE);
            if (fs.existsSync(file)) {
                return enabledIn(file);
            }
            if (path.dirname(folder) === folder) {
                return false;
            }
        }
    }
}

function enabledIn(file: string): boolean {
    try {
        const settings = parse(fs.readFileSync(file, 'utf8')) as { ha?: { enabled?: unknown } } | null;
        return settings?.ha?.enabled === true;
    } catch {
        return false;
    }
}
