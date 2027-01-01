// The result of the workflow for the newest pushes of a branch, from what GitHub says: green, running, or red with
// the jobs, the steps and the tests that failed. The coder pushes and goes on, so this is how a failure is seen.

const BUILD = '.github/workflows/build.yml';
// A push that changes nothing outside the vault and the folder of the tester runs this one in place of the build: the tests that read them, on Linux.
const VAULT = '.github/workflows/vault.yml';
const FAILED = ['failure', 'cancelled', 'timed_out'];

// eslint-disable-next-line no-control-regex
const plain = line => line.replace(/\u001b\[[0-9;]*m/g, '').replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z /, '').replace(/\r$/, '');

/** The tests that failed, from the log of a job: those of Vitest, of Gradle and of the tests inside VS Code. */
export function failedTests(log) {
    const found = [];
    const all = log.split('\n').map(plain);
    all.forEach(line => {
        const vitest = /^\s*FAIL\s+(\S.*)$/.exec(line);
        const ourLine = /^FAILED (\S+ > .+?): /.exec(line);
        const gradle = /^(\S+ > .+) FAILED$/.exec(line);
        // The tests inside VS Code print their own lines, with two spaces and without a time.
        const inTheEditor = /^ {2}× (.+)$/.exec(line);
        if (vitest) {
            found.push(vitest[1].replace(/ \[ .* \]$/, ''));
        } else if (ourLine) {
            found.push(ourLine[1]);
        } else if (gradle) {
            found.push(gradle[1]);
        } else if (inTheEditor) {
            found.push(inTheEditor[1]);
        }
    });
    return [...new Set(found)];
}

/** The jobs of a run that failed, each with its failed steps and tests. `github.log` is asked for these jobs only. */
function failedJobs(jobs, github) {
    return jobs.filter(job => FAILED.includes(job.conclusion)).map(job => {
        // A job that no computer took, and that was cancelled while it waited, ran no step and has no log: GitHub answers "not found" for it.
        const neverStarted = job.steps.length === 0;
        return {
            name: job.name,
            conclusion: job.conclusion,
            steps: job.steps.filter(step => FAILED.includes(step.conclusion)).map(step => step.name.replace(/^Run /, '')),
            tests: neverStarted ? [] : failedTests(github.log(job.id)),
            ...(neverStarted ? { neverStarted } : {}),
        };
    });
}

/**
 * The newest runs of the build workflow of a branch, the newest first: `limit` of them, and more until one has ended. `github.api(path)` gives the answer of the
 * API of GitHub for a path, in which `{owner}/{repo}` stands for the repository; `github.log(job)` the log of a job.
 */
export function results(github, { branch, limit }) {
    const runs = github.api(`repos/{owner}/{repo}/actions/runs?branch=${branch}&per_page=30`).workflow_runs;
    const ofTheBuild = runs.filter(run => run.path === BUILD || run.path === VAULT);
    // The verdict needs a full run that has ended: the list goes on to the newest one when the runs asked for are going on, or ran without the build.
    const firstFinished = ofTheBuild.findIndex(run => run.status === 'completed' && run.path === BUILD);
    return ofTheBuild.slice(0, Math.max(limit, firstFinished + 1)).map(run => {
        const described = { id: run.id, commit: run.head_sha.slice(0, 7), title: run.display_title, ...(run.path === VAULT ? { reduced: true } : {}) };
        if (run.status === 'completed' && run.conclusion === 'success') {
            return { ...described, state: 'green', jobs: [] };
        }
        const jobs = github.api(`repos/{owner}/{repo}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`).jobs;
        return run.status === 'completed'
            ? { ...described, state: 'red', jobs: failedJobs(jobs, github) }
            : { ...described, state: 'running', finished: jobs.filter(job => job.status === 'completed').length, of: jobs.length, jobs: failedJobs(jobs, github) };
    });
}

const newestFinished = found => found.find(run => run.state !== 'running');
const newestFinishedFull = found => found.find(run => run.state !== 'running' && !run.reduced);

/**
 * Whether the newest run that has ended is red, or the newest full one. A run that is going on does not hide a red
 * one before it, and neither does a run without the build, which says nothing about the product.
 */
export function newestFinishedIsRed(found) {
    return newestFinished(found)?.state === 'red' || newestFinishedFull(found)?.state === 'red';
}

const STATES = { green: 'green  ', running: 'running', red: 'RED    ' };

/** What the command prints. */
export function lines(found, branch = 'candidate') {
    if (found.length === 0) {
        return [`No run of the build workflow was found for ${branch}.`];
    }
    const runs = found.flatMap(run => [
        `${STATES[run.state]}  ${run.commit}  ${run.title}${run.reduced ? ' (without the build)' : ''}${run.state === 'running' ? ` (${run.finished} of ${run.of} jobs finished)` : ''}`,
        ...run.jobs.flatMap(job => [`    ${job.name}: ${job.conclusion}${job.neverStarted ? ' before a step ran; it has no log. Run it again.' : job.steps.length > 0 ? ` in ${job.steps.join(', ')}` : ''}`, ...job.tests.map(test => `        ${test}`)]),
    ]);
    const REPAIR = 'Repair it before new work is pushed on top of it.';
    const last = newestFinished(found);
    const full = newestFinishedFull(found);
    const withoutTheBuild = last?.reduced ? ', a run without the build' : '';
    const verdict = last === undefined
        ? `No run of ${branch} has finished yet.`
        : last.state === 'red'
            ? `The newest finished run of ${branch} is RED: ${last.commit}${withoutTheBuild}. ${REPAIR}`
            : !last.reduced
                ? `The newest finished run of ${branch} is green: ${last.commit}.`
                : `The newest finished run of ${branch} is green: ${last.commit}${withoutTheBuild}. ${full === undefined ? 'No full run has finished yet.'
                    : full.state === 'red' ? `The newest finished full run is RED: ${full.commit}. ${REPAIR}` : `The newest finished full run is green: ${full.commit}.`}`;
    return [...runs, '', verdict];
}

/** What the tests said that they measured, from the log of a job: the lines with `MEASURED`, each once, without the time of the log. */
export function measuredLines(log) {
    return [...new Set(log.split('\n').map(plain).filter(line => line.includes('MEASURED ')).map(line => line.slice(line.indexOf('MEASURED ') + 'MEASURED '.length).trimEnd()))];
}

/** What the tests of the newest finished full run of a branch measured, job by job; nothing when no such run has finished. */
export function measured(github, { branch }) {
    const run = github.api(`repos/{owner}/{repo}/actions/runs?branch=${branch}&per_page=30`).workflow_runs.find(each => each.path === BUILD && each.status === 'completed');
    if (run === undefined) {
        return undefined;
    }
    const jobs = github.api(`repos/{owner}/{repo}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`).jobs.filter(job => job.conclusion !== 'skipped');
    return { commit: run.head_sha.slice(0, 7), jobs: jobs.map(job => ({ name: job.name, lines: measuredLines(github.log(job.id)) })).filter(job => job.lines.length > 0) };
}
