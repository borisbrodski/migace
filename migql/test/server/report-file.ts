import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Writes what a test saw into the build folder of the clone, where it stays for the person who writes a page from it.
 * When the folder cannot be made or the file not written, as for another user than the owner of the clone, the
 * error says what the test needs.
 */
export function writeReport(folder: string, file: string, text: string): void {
    try {
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(path.join(folder, file), text);
    } catch (error) {
        throw new Error(`This test writes its report to ${path.join(folder, file)}: the user who runs the tests must be able to write there. The system says: ${(error as Error).message}`, { cause: error });
    }
}
