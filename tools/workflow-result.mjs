#!/usr/bin/env node
// Prints the result of the workflow for the newest pushes of a branch: green, running, or red with the jobs, the
// steps and the tests that failed. Run it before every push and at the end of every milestone.
// It ends with the code 1 when the newest finished run is red: a red run is repaired before new work goes on top.
// With --measured it prints what the tests of the newest finished full run measured, job by job, and nothing else.
// Usage: node tools/workflow-result.mjs [--branch <name>] [--limit <number of runs>] [--measured]     needs the command gh
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lines, measured, newestFinishedIsRed, results } from './workflow-result/result.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const given = process.argv.slice(2);
const option = (name, otherwise) => given.includes(name) ? given[given.indexOf(name) + 1] : otherwise;
const branch = option('--branch', 'candidate');

function gh(...args) {
    const result = spawnSync('gh', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    if (result.error || result.status !== 0) {
        throw new Error(`gh ${args.join(' ')} failed: ${(result.error?.message ?? result.stderr).trim()}`);
    }
    return result.stdout;
}

try {
    const github = { api: path => JSON.parse(gh('api', path)), log: job => gh('api', `repos/{owner}/{repo}/actions/jobs/${job}/logs`) };
    if (given.includes('--measured')) {
        const found = measured(github, { branch });
        console.log(found === undefined ? `No full run of ${branch} has finished yet.`
            : [`What the tests of ${found.commit} measured:`, ...found.jobs.flatMap(job => [`  ${job.name}`, ...job.lines.map(line => `    ${line}`)])].join('\n'));
        process.exit(0);
    }
    const found = results(github, { branch, limit: Number(option('--limit', '5')) });
    console.log(lines(found, branch).join('\n'));
    process.exit(newestFinishedIsRed(found) ? 1 : 0);
} catch (error) {
    console.error(error.message);
    process.exit(2);
}
