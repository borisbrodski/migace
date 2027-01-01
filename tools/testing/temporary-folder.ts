import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll } from 'vitest';

// The one way in which a test makes a temporary folder. Twenty days of runs had left 2,400 folders behind (question 155).

const made: string[] = [];

/** A folder that a test made read-only cannot be emptied until it can be written again. */
function makeWritable(folder: string): void {
    fs.chmodSync(folder, 0o700);
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            makeWritable(path.join(folder, entry.name));
        }
    }
}

/** How a folder is removed: what a test replaces to see a removal that fails. */
export interface Removal {
    remove?: (folder: string, options: fs.RmOptions) => void;
    say?: (text: string) => void;
    platform?: NodeJS.Platform;
}

/**
 * Removes a folder with everything in it. A folder that is gone fails nothing. Neither does one that cannot be
 * removed, which is named with the reason. On Windows the folder of a program stays in use for a moment after the
 * program has ended: the removal is tried again for five seconds there, and for half a second elsewhere.
 */
export function removeFolder(folder: string, { remove = fs.rmSync, say = text => process.stderr.write(text), platform = process.platform }: Removal = {}): void {
    const removeIt = () => remove(folder, { recursive: true, force: true, maxRetries: platform === 'win32' ? 50 : 5, retryDelay: 100 });
    try {
        removeIt();
    } catch {
        try {
            makeWritable(folder);
            removeIt();
        } catch (error) {
            // A program that still holds a file of the folder: the folder stays, and the test has said what it had to say.
            say(`The temporary folder ${folder} could not be removed: ${(error as Error).message}\n`);
        }
    }
}

// Hooks run in the opposite order of their registration, and this file is read before the test file that imports it
// goes on: the folders go after every hook of the test file, when its servers and programs are stopped.
afterAll(() => {
    for (const folder of made.splice(0)) {
        removeFolder(folder);
    }
});

/**
 * A new, empty folder in the temporary folder of the computer, with its real path: on macOS the temporary folder is a
 * link. `name` is the start of its name, such as `migace-cli-`. The folder is removed when the tests of the file that
 * asked for it have ended.
 */
export function temporaryFolder(name: string): string {
    const folder = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), name));
    made.push(folder);
    return folder;
}

/** Whether the code of a test makes a temporary folder or file without this helper, in TypeScript, Java or Kotlin. */
export function makesATemporaryFolder(code: string): boolean {
    return /mkdtemp|createTemp(Directory|File)|mkdir\w*\([^;\n]*tmpdir\(\)/.test(code);
}
