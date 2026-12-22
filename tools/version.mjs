#!/usr/bin/env node
// Sets the version of MIG-Ace everywhere: version.txt, the packages of the workspace and the lock of the dependencies.
// The Java build reads version.txt. Usage: node tools/version.mjs <version>, for example 0.1.0, or 0.2.0-dev.
import { fileURLToPath } from 'node:url';
import { readVersion, writeVersion } from './version/version.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const [version] = process.argv.slice(2);
if (version === undefined) {
    console.log(readVersion(root));
} else {
    try {
        writeVersion(root, version);
        console.log(`The version is ${version}.`);
    } catch (error) {
        console.error(error.message);
        process.exit(2);
    }
}
