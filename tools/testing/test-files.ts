import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/** What a build or an install writes. */
const LEFT_OUT = new Set(['node_modules', 'out', 'dist', 'build', 'coverage']);
/**
 * The folder of the tester: scripts with which scenarios are played on real hardware. They are no tests of the
 * product, so the rules for its tests (git through the helper, temporary folders, times) do not hold for them.
 */
export const OF_THE_TESTER = 'tests/field';

/** The files under a folder of the repository that `wanted` takes, each with its path from the root, with `/` on every system. */
export function filesOfTests(folder: string, wanted: (file: string) => boolean): string[] {
    if (folder === OF_THE_TESTER) {
        return [];
    }
    return fs.readdirSync(path.join(ROOT, folder), { withFileTypes: true }).flatMap(entry => {
        const file = `${folder}/${entry.name}`;
        if (entry.isDirectory()) {
            return LEFT_OUT.has(entry.name) ? [] : filesOfTests(file, wanted);
        }
        return wanted(file) ? [file] : [];
    });
}
