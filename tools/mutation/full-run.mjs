#!/usr/bin/env node
// A full mutation run of every package and of the Java runner, for a release. It runs in chunks of a few files, with one
// test process and the lowest priority, in a worktree of the commit that was checked out at the start, so that work goes
// on in the repository meanwhile. A stopped run, by Ctrl-C or a restart of the computer, goes on when it is started again:
// every finished chunk is kept, and at most the chunk that was running is repeated.
//
// Usage: npm run test:mutation:full            start, or go on with the run that was started before
//        npm run test:mutation:full -- --restart   throw away the earlier run and start with the commit checked out now
// Settings, as environment variables:
//   MIGACE_MUTATION_WORK         the folder of the run; default ~/.cache/migace/mutation-full
//   MIGACE_MUTATION_CHUNK_LINES  the lines of source code per chunk; default 700
import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chunksOf, filesOf, javaScoreOf, mergeReports, nextStep, planOf, scoreOf, survivorsOf } from './full-run-plan.mjs';

const windows = process.platform === 'win32';
const repository = fileURLToPath(new URL('../..', import.meta.url));
const work = process.env.MIGACE_MUTATION_WORK || path.join(os.homedir(), '.cache', 'migace', 'mutation-full');
const checkout = path.join(work, 'repository');
const planFile = path.join(work, 'plan.json');
const lockFile = path.join(work, 'lock');
const chunkLines = Number(process.env.MIGACE_MUTATION_CHUNK_LINES || 700);

function say(text) {
    const now = new Date();
    const line = `${new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' ')}  ${text}`;
    console.log(line);
    fs.appendFileSync(path.join(work, 'run.log'), `${line}\n`);
}

function git(args, cwd = repository) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    if (result.status !== 0) {
        throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
    }
    return result.stdout.trim();
}

let running;

/** Runs a command, its output into a log file. It inherits the lowest priority. Resolves with the exit code. */
function run(command, args, { cwd, env, log }) {
    return new Promise(resolve => {
        const out = fs.openSync(log, 'a');
        running = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', out, out], shell: windows, detached: !windows });
        running.on('exit', code => {
            running = undefined;
            fs.closeSync(out);
            resolve(code ?? 1);
        });
    });
}

/** Stops the running command with every process that it started. */
function stopRunning() {
    if (running?.pid) {
        try {
            if (windows) {
                spawnSync('taskkill', ['/pid', String(running.pid), '/t', '/f']);
            } else {
                process.kill(-running.pid, 'SIGTERM');
            }
        } catch {
            // It has ended already.
        }
    }
}

function lowestPriority() {
    os.setPriority(os.constants.priority.PRIORITY_LOW);
    if (process.platform === 'linux') {
        // Disk access only when nobody else needs the disk.
        spawnSync('ionice', ['-c', '3', '-p', String(process.pid)]);
    }
}

/** Only one run at a time. A lock of a process that no longer runs, after a restart of the computer, is taken over. */
function lock() {
    if (fs.existsSync(lockFile)) {
        const pid = Number(fs.readFileSync(lockFile, 'utf8'));
        const alive = (() => {
            try {
                process.kill(pid, 0);
                return process.platform !== 'linux' || fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('full-run.mjs');
            } catch {
                return false;
            }
        })();
        if (alive) {
            console.error(`A full mutation run is already running, as process ${pid}. Its log: ${path.join(work, 'run.log')}`);
            process.exit(1);
        }
    }
    fs.writeFileSync(lockFile, String(process.pid));
    process.on('exit', () => fs.rmSync(lockFile, { force: true }));
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
        process.on(signal, () => {
            stopRunning();
            process.exit(130);
        });
    }
}

function removeCheckout() {
    if (fs.existsSync(checkout)) {
        spawnSync('git', ['worktree', 'remove', '--force', checkout], { cwd: repository });
        fs.rmSync(checkout, { recursive: true, force: true });
    }
    spawnSync('git', ['worktree', 'prune'], { cwd: repository });
}

async function prepare() {
    removeCheckout();
    if (git(['status', '--porcelain']) !== '') {
        say('The working copy has changes that are not committed. They are no part of the run.');
    }
    const commit = git(['rev-parse', '--short', 'HEAD']);
    say(`Preparing a worktree of ${commit} in ${checkout}`);
    git(['worktree', 'add', '--detach', checkout, commit]);
    const log = path.join(work, 'prepare.log');
    for (const args of [['ci'], ['run', 'build']]) {
        if (await run('npm', args, { cwd: checkout, log }) !== 0) {
            throw new Error(`npm ${args.join(' ')} failed in the worktree; see ${log}`);
        }
    }
    const config = await import(pathToFileURL(path.join(checkout, 'stryker.config.mjs')).href);
    // Every package of the configuration, in its order.
    const packages = Object.keys(config.PACKAGES).map(name => ({
        package: name,
        chunks: chunksOf(filesOf(config.PACKAGES[name], checkout)
            .map(file => ({ path: file, lines: fs.readFileSync(path.join(checkout, file), 'utf8').split('\n').length })), chunkLines),
    }));
    const hasJdk = spawnSync('java', ['-version'], { shell: windows }).status === 0;
    const plan = planOf(commit, packages, hasJdk);
    save(plan);
    say(`Planned ${plan.steps.length} steps: ${packages.map(each => `${each.package} in ${each.chunks.length}`).join(', ')}${hasJdk ? ', the Java runner' : ', no Java runner: no JDK'}`);
    return plan;
}

function save(plan) {
    fs.writeFileSync(`${planFile}.new`, JSON.stringify(plan, null, 2));
    fs.renameSync(`${planFile}.new`, planFile);
}

async function runStep(step) {
    const folder = path.join(work, 'chunks', step.id);
    fs.rmSync(folder, { recursive: true, force: true });
    fs.mkdirSync(folder, { recursive: true });
    if (step.kind === 'java') {
        const code = await run('node', ['tools/java.mjs', 'pitest'], { cwd: checkout, log: path.join(folder, 'pitest.log') });
        const xml = path.join(checkout, 'clients/java/build/reports/pitest/mutations.xml');
        if (code === 0 && fs.existsSync(xml)) {
            fs.copyFileSync(xml, path.join(folder, 'mutations.xml'));
            return true;
        }
        return false;
    }
    fs.rmSync(path.join(checkout, '.stryker-tmp'), { recursive: true, force: true });
    const code = await run('npx', ['stryker', 'run', '--force'], {
        cwd: checkout,
        log: path.join(folder, 'stryker.log'),
        env: { MIGACE_MUTATION_PACKAGE: step.package, MIGACE_MUTATION_FILES: step.files.join('\n'), MIGACE_MUTATION_REPORTS: folder, MIGACE_MUTATION_PROCESSES: '1' },
    });
    return code === 0 && fs.existsSync(path.join(folder, 'mutation.json'));
}

function report(plan) {
    const results = path.join(work, 'results');
    fs.mkdirSync(results, { recursive: true });
    const percent = ({ detected, total }) => (total === 0 ? 'no mutants' : `${detected} of ${total}, ${(Math.round(1000 * detected / total) / 10).toFixed(1)} %`);
    const lines = [`# Full mutation run of ${plan.commit}`, ''];
    const survivors = [];
    for (const name of [...new Set(plan.steps.filter(step => step.package).map(step => step.package))]) {
        const chunks = plan.steps.filter(step => step.package === name)
            .map(step => JSON.parse(fs.readFileSync(path.join(work, 'chunks', step.id, 'mutation.json'), 'utf8')));
        const merged = mergeReports(chunks);
        fs.writeFileSync(path.join(results, `${name}.json`), JSON.stringify(merged));
        lines.push(`- ${name}: ${percent(scoreOf(merged))}`);
        survivors.push('', `## ${name}`, '', ...survivorsOf(merged).map(line => `- ${line}`));
    }
    if (plan.steps.some(step => step.kind === 'java')) {
        lines.push(`- Java runner: ${percent(javaScoreOf(fs.readFileSync(path.join(work, 'chunks', 'java', 'mutations.xml'), 'utf8')))}`);
    }
    const summary = [...lines, '', 'Mutants that survived or that no test reaches:', ...survivors, ''].join('\n');
    fs.writeFileSync(path.join(results, 'summary.md'), summary);
    const copy = path.join(repository, 'reports', 'mutation', 'full');
    fs.mkdirSync(copy, { recursive: true });
    fs.cpSync(results, copy, { recursive: true });
    say(`Done.\n${lines.slice(2).join('\n')}\nThe summary with every survivor: ${path.join(copy, 'summary.md')}`);
}

fs.mkdirSync(work, { recursive: true });
lowestPriority();
lock();
if (process.argv.includes('--restart')) {
    removeCheckout();
    for (const name of ['plan.json', 'chunks', 'results', 'run.log', 'prepare.log']) {
        fs.rmSync(path.join(work, name), { recursive: true, force: true });
    }
}
let plan = fs.existsSync(planFile) ? JSON.parse(fs.readFileSync(planFile, 'utf8')) : await prepare();
if (!nextStep(plan)) {
    if (!fs.existsSync(path.join(work, 'results', 'summary.md'))) {
        report(plan);
        removeCheckout();
    }
    say(`The run of ${plan.commit} is done; its summary: ${path.join(work, 'results', 'summary.md')}. Start a new one with --restart.`);
    process.exit(0);
}
if (!fs.existsSync(checkout)) {
    say(`The worktree is gone; preparing it again for ${plan.commit}`);
    removeCheckout();
    git(['worktree', 'add', '--detach', checkout, plan.commit]);
    for (const args of [['ci'], ['run', 'build']]) {
        await run('npm', args, { cwd: checkout, log: path.join(work, 'prepare.log') });
    }
}
const doneBefore = plan.steps.filter(step => step.done).length;
if (doneBefore > 0) {
    say(`Going on with the run of ${plan.commit}: ${doneBefore} of ${plan.steps.length} steps are done`);
}
for (let step = nextStep(plan); step; step = nextStep(plan)) {
    const number = plan.steps.indexOf(step) + 1;
    const started = Date.now();
    say(`[${number}/${plan.steps.length}] ${step.id}${step.files ? `: ${step.files.length} files` : ''}`);
    if (!await runStep(step)) {
        say(`[${number}/${plan.steps.length}] ${step.id} failed; see ${path.join(work, 'chunks', step.id)}. Start the run again to repeat it.`);
        process.exit(1);
    }
    step.done = true;
    save(plan);
    say(`[${number}/${plan.steps.length}] ${step.id} done in ${Math.round((Date.now() - started) / 60000)} min`);
}
report(plan);
removeCheckout();
