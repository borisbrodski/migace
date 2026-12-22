#!/usr/bin/env node
// The mig command. It checks the Node first, in a language that an old Node can read; everything else is in out/,
// which `npm run build` writes.
import { nodeProblem } from './node-version.mjs';

var problem = nodeProblem(process.versions.node);
if (problem) {
    process.stderr.write(problem + '\n');
    process.exitCode = 2;
} else {
    import('../out/start.js').then(function (loaded) {
        return loaded.start(process.argv.slice(2));
    }).then(function (code) {
        process.exitCode = code;
    });
}
