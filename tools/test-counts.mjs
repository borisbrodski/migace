#!/usr/bin/env node
// The numbers of tests of the workflow and the committed file tools/test-counts/counts.json.
// Usage:
//   node tools/test-counts.mjs check <job>
//       The last step of a job of the workflow: prints the numbers that its steps counted, and fails when a part ran
//       fewer tests than the committed file has for this system, or was not counted.
//   node tools/test-counts.mjs take [--run <id>] [--why "<reason>"]
//       Writes the numbers of a run of the workflow into the committed file: the newest green run of candidate, or
//       the run that is named. A number that drops needs a reason. Needs the command gh.
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checked, countsInLog, FILE, MARK, PARTS, taken } from './test-counts/counts.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const [command, ...given] = process.argv.slice(2);
const option = name => given.includes(name) ? given[given.indexOf(name) + 1] : undefined;
const committed = () => JSON.parse(fs.readFileSync(path.join(root, FILE), 'utf8'));

function gh(...args) {
    const result = spawnSync('gh', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    if (result.error || result.status !== 0) {
        throw new Error(`gh ${args.join(' ')} failed: ${(result.error?.message ?? result.stderr).trim()}`);
    }
    return result.stdout;
}

function check(job) {
    const parts = PARTS.filter(part => part.job === job).map(part => part.name);
    if (parts.length === 0) {
        throw new Error(`No part of the tests is counted in a job named ${job}.`);
    }
    const found = Object.fromEntries(parts.map(part => path.join(root, `build/test-counts/${part}.json`)).filter(file => fs.existsSync(file))
        .map(file => JSON.parse(fs.readFileSync(file, 'utf8'))).map(count => [count.part, count]));
    const counts = Object.fromEntries(Object.values(found).filter(count => !count.failed).map(count => [count.part, count.tests]));
    console.log(`${MARK}${JSON.stringify({ system: process.platform, job, counts })}`);
    const { problems, notes } = checked(found, committed(), process.platform, parts);
    notes.forEach(note => console.log(note));
    problems.forEach(problem => console.error(problem));
    return problems.length === 0 ? 0 : 1;
}

function take() {
    const run = option('--run') ?? JSON.parse(gh('api', 'repos/{owner}/{repo}/actions/runs?branch=candidate&status=success&per_page=30'))
        .workflow_runs.find(candidate => candidate.path === '.github/workflows/build.yml')?.id;
    if (run === undefined) {
        throw new Error('No green run of the build workflow was found for candidate. Name one with --run <id>.');
    }
    const jobs = JSON.parse(gh('api', `repos/{owner}/{repo}/actions/runs/${run}/jobs?filter=latest&per_page=100`)).jobs
        .filter(job => PARTS.some(part => job.name.startsWith(`${part.job} (`)) && job.conclusion !== 'skipped');
    let file = committed();
    for (const job of jobs) {
        const found = countsInLog(gh('api', `repos/{owner}/{repo}/actions/jobs/${job.id}/logs`));
        if (found === undefined) {
            console.log(`${job.name}: its log has no line with the numbers.`);
            continue;
        }
        file = taken(file, found.system, found.counts, option('--why'), new Date().toISOString().slice(0, 10));
        console.log(`${job.name}: ${Object.entries(found.counts).map(([part, tests]) => `${part} ${tests}`).join(', ')}`);
    }
    fs.writeFileSync(path.join(root, FILE), `${JSON.stringify(file, null, 2)}\n`);
    console.log(`Written into ${FILE}, from the run ${run}.`);
    return 0;
}

try {
    if (command === 'check' && given[0] !== undefined) {
        process.exit(check(given[0]));
    }
    if (command === 'take') {
        process.exit(take());
    }
    console.error('Usage: node tools/test-counts.mjs check <job> | take [--run <id>] [--why "<reason>"]');
    process.exit(2);
} catch (error) {
    console.error(error.message);
    process.exit(2);
}
