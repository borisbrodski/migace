#!/usr/bin/env node
// Prints the test files of the package in the current folder whose imports reach the given files, one in a line,
// relative to that folder. It asks Vitest, which follows the imports without running a test.
// Usage, in the folder of a package: node ../tools/test-change/related.mjs <file> [<file> …]
import * as path from 'node:path';
import { createVitest } from 'vitest/node';

const files = process.argv.slice(2).map(file => path.resolve(file));
const vitest = await createVitest('test', { related: files, watch: false, passWithNoTests: true });
try {
    const found = await vitest.getRelevantTestSpecifications();
    console.log(found.map(test => path.relative(process.cwd(), test.moduleId).split(path.sep).join('/')).sort().join('\n'));
} finally {
    await vitest.close();
}
