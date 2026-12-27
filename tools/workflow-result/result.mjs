// The result of the workflow for the newest pushes of a branch, from what GitHub says: green, running, or red with
// the jobs, the steps and the tests that failed. The coder pushes and goes on, so this is how a failure is seen.

const BUILD = '.github/workflows/build.yml';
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
    return jobs.filter(job => FAILED.includes(job.conclusion)).map(job => ({
        name: job.name,
        conclusion: job.conclusion,
        steps: job.steps.filter(step => FAILED.includes(step.conclusion)).map(step => step.name.replace(/^Run /, '')),
        tests: failedTests(github.log(job.id)),
    }));
}

/**
 * The newest runs of the build workflow of a branch, the newest first: `limit` of them, and more until one has ended. `github.api(path)` gives the answer of the
 * API of GitHub for a path, in which `{owner}/{repo}` stands for the repository; `github.log(job)` the log of a job.
 */
export function results(github, { branch, limit }) {
    const runs = github.api(`repos/{owner}/{repo}/actions/runs?branch=${branch}&per_page=30`).workflow_runs;
    const ofTheBuild = runs.filter(run => run.path === BUILD);
    // The verdict needs a run that has ended: the list goes on to the newest one when the runs asked for are all going on.
    const firstFinished = ofTheBuild.findIndex(run => run.status === 'completed');
    return ofTheBuild.slice(0, Math.max(limit, firstFinished + 1)).map(run => {
        const described = { id: run.id, commit: run.head_sha.slice(0, 7), title: run.display_title };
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

/** Whether the newest run that has ended is red. A run that is going on does not hide a red one before it. */
export function newestFinishedIsRed(found) {
    return newestFinished(found)?.state === 'red';
}

const STATES = { green: 'green  ', running: 'running', red: 'RED    ' };

/** What the command prints. */
export function lines(found, branch = 'candidate') {
    if (found.length === 0) {
        return [`No run of the build workflow was found for ${branch}.`];
    }
    const runs = found.flatMap(run => [
        `${STATES[run.state]}  ${run.commit}  ${run.title}${run.state === 'running' ? ` (${run.finished} of ${run.of} jobs finished)` : ''}`,
        ...run.jobs.flatMap(job => [`    ${job.name}: ${job.conclusion}${job.steps.length > 0 ? ` in ${job.steps.join(', ')}` : ''}`, ...job.tests.map(test => `        ${test}`)]),
    ]);
    const last = newestFinished(found);
    const verdict = last === undefined
        ? `No run of ${branch} has finished yet.`
        : last.state === 'red'
            ? `The newest finished run of ${branch} is RED: ${last.commit}. Repair it before new work is pushed on top of it.`
            : `The newest finished run of ${branch} is green: ${last.commit}.`;
    return [...runs, '', verdict];
}
