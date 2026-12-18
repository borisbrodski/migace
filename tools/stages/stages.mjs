// The stages of the tests. "npm test" is the fast stage, "npm run test:slow" the slow one; a file is slow by its
// name, *.slow.test.ts. The tests on a real server and on a real language model have their own commands.
import * as fs from 'node:fs';
import * as path from 'node:path';

/** The stage of a test file, from its path inside its package. */
export function stageOf(file) {
    if (file.includes('test/server/')) {
        return 'server';
    }
    if (file.includes('test/llm-real/')) {
        return 'llm';
    }
    return file.endsWith('.slow.test.ts') ? 'slow' : 'fast';
}

/** Whether a configuration of the test runner runs the file: one of its patterns includes it and none excludes it. */
export function matches(file, include, exclude) {
    return include.some(pattern => path.posix.matchesGlob(file, pattern)) && !exclude.some(pattern => path.posix.matchesGlob(file, pattern));
}

/** The test files of a package, relative to it, with forward slashes. */
export function testFiles(folder, inside = 'test') {
    return fs.readdirSync(path.join(folder, inside), { withFileTypes: true }).flatMap(entry => {
        const file = `${inside}/${entry.name}`;
        return entry.isDirectory() ? testFiles(folder, file) : entry.name.endsWith('.test.ts') ? [file] : [];
    }).sort();
}
