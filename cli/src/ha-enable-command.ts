import * as fs from 'node:fs';
import * as path from 'node:path';
import { type DatabaseProvider, readText } from '@openbrod/migace-core';
import { haRange, readSchemaFolder, RELEASE_ENDING, type ReleaseFile, TRIGGERS_PAGE } from '@openbrod/migace-migql';
import { type Command, EXIT, type Invocation } from './command.js';
import { compileCommand } from './compile-command.js';
import type { Environment } from './environment.js';
import { UsageError } from './errors.js';
import { type Project, PROJECT_OPTIONS, projectOf } from './project.js';
import { changeRelevance } from './release-command.js';
import { releasesOf } from './released.js';
import { PROJECT_FILE, writeProjectSetting } from './settings.js';
import { findBaselines, testCommand } from './test-command.js';

/** Where the manual for switching rolling upgrades on and off is. The command does its steps and ends with those that no command can take. */
export const SWITCHING_MANUAL = 'https://migace.openbrod.org/docs/switching-rolling-upgrades/';

/** What the command leaves out of the copy in which it tries its changes, by its path in the project: nothing of it is read by a build or a proof. */
const NOT_COPIED = new Set(['.git', 'node_modules', 'build', '.migace/state']);

/**
 * `mig ha enable`: switches rolling upgrades on in a project that exists. It takes the steps of the manual: the
 * settings, the status of every release, the HA baseline, and the proof. Every change is tried in a copy of the
 * project first, so nothing is written before the plan is shown and agreed to, and then every file is written or none.
 *
 * There is no `mig ha disable`: switching off is a few steps by hand, and the script itself stops on a database that
 * a rolling upgrade has started and not finished.
 */
export function haCommand(databases: DatabaseProvider): Command {
    return {
        name: 'ha',
        summary: 'Switches rolling upgrades on in a project: mig ha enable.',
        usage: 'mig ha enable',
        options: [
            ...PROJECT_OPTIONS,
            { name: 'name', value: 'name', description: 'The name of the setup, which a cluster needs. Without it, a terminal asks; without a terminal the project has none.' },
            { name: 'relevant', value: 'releases', description: 'The releases of which instances can still be running, with commas between them, or none. Every other release without a status gets ha-relevant: false.' },
            { name: 'yes', description: 'Writes the plan without asking. Without a terminal nothing is written without it.' },
            { name: 'dry-run', description: 'Shows the plan and writes nothing.' },
        ],
        async run(invocation: Invocation) {
            const [what, ...more] = invocation.args;
            if (what === 'disable') {
                throw new UsageError(`there is no mig ha disable: switching rolling upgrades off is a few steps by hand, and the manual has them. See ${SWITCHING_MANUAL}#switching-off`);
            }
            if (what !== 'enable' || more.length > 0) {
                throw new UsageError('give what to do: mig ha enable.');
            }
            try {
                return await enable(invocation, databases);
            } catch (error) {
                if (!(error instanceof UsageError)) {
                    throw error;
                }
                // The error of the one thing that this command does is named with it.
                invocation.environment.stderr.write(`mig ha enable: ${error.message}\n`);
                return EXIT.usage;
            }
        },
    };
}

/** What the command is about to write, found by trying it in a copy of the project. */
interface Plan {
    /** The settings for the project file, in the order in which they are shown. */
    settings: Array<[name: string, value: string | boolean]>;
    /** The releases that get a status, with it. */
    statuses: Array<{ release: string, relevant: boolean }>;
    /** The HA baseline, where a release is relevant. */
    baseline?: string;
    /** The releases with a walk. */
    walks: string[];
    /** The relevant releases with which the proof failed as the HA baseline, each with what the proof said. */
    left: Array<{ release: string, reason: string[] }>;
    /** What the last line of the proof in the copy said. */
    proven: string;
    /** The files that change, relative to the project folder, with their new text. */
    files: Array<{ file: string, text: string }>;
}

async function enable(invocation: Invocation, databases: DatabaseProvider): Promise<number> {
    const { environment, options } = invocation;
    const { stdout } = environment;
    const project = await projectOf(invocation, databases);
    if (project.settings.get<boolean>('ha.enabled')) {
        stdout.write([
            `Rolling upgrades are on already: ha.enabled is true in ${PROJECT_FILE}. Nothing was changed.`,
            '  The status of a release: mig release <version> --ha-relevant, or: mig release <version> --not-ha-relevant',
            '  The HA baseline: mig ha-baseline <release>; without a release it shows the HA baseline and the releases with a walk',
            '',
        ].join('\n'));
        return EXIT.done;
    }
    insideTheProject(project);
    const files = inOrder(releasesOf(project).files);
    const shown = (release: string) => `${path.basename(project.releases)}/${release}${RELEASE_ENDING}`;
    const baselines = findBaselines(project);
    // What stands in the way of a proof is said before anything is asked.
    if (baselines.length === 0) {
        stdout.write('In the way: the project has no baseline of the dumps, and every walk of a rolling upgrade starts at one. Nothing will be proven until it has one: mig baseline <name>.\n');
    }
    for (const file of files.filter(each => each.texts === undefined || each.objects === undefined)) {
        stdout.write(`In the way: ${shown(file.release)} is of the form before, which does not keep the snippets and objects of the release, so no walk can start at it. `
            + `Add them from the revision of the release: mig release ${file.release} --at <revision>\n`);
    }
    const asks = environment.stdin?.isTTY === true && stdout.isTTY;
    const name = await nameOf(project, invocation, asks);
    const statuses = await statusesOf(files, invocation, asks, shown);
    const relevant = files.filter(file => statuses.find(each => each.release === file.release)?.relevant ?? file.haRelevant === true).map(file => file.release);

    const plan = await tried(project, invocation, databases, { name, statuses, relevant, proves: baselines.length > 0 });
    if (plan === undefined) {
        environment.stderr.write('mig ha enable: nothing was written. Correct what the proof shows, or name other releases with --relevant.\n');
        return EXIT.problem;
    }
    stdout.write(`${planText(plan, project, shown).join('\n')}\n`);
    if (options.has('dry-run')) {
        stdout.write('Nothing was written.\n');
        return EXIT.done;
    }
    if (!options.has('yes')) {
        if (!asks) {
            throw new UsageError('nothing was written. Without a terminal, --yes writes the plan, and --dry-run only shows it.');
        }
        if (!await yes(environment, 'Write this? (yes/no) ')) {
            stdout.write('Nothing was written.\n');
            return EXIT.done;
        }
    }
    writeAll(project.settings.folder, plan.files);
    stdout.write(`${plan.files.map(each => `wrote ${each.file}`).join('\n')}\n\nmig test\n`);
    const proven = await testCommand(databases).run({ environment, options: new Map([['project', project.settings.folder]]), args: [] });
    stdout.write([
        '',
        'What no command can do for you:',
        plan.walks.length > 0
            ? `  Check that every database holds the fingerprint of a release with a walk: ${plan.walks.join(', ')}. mig has no connection to your databases.`
            : '  Check, once a release is relevant, that every database holds the fingerprint of a release with a walk. mig has no connection to your databases.',
        '  The phase start of an upgrade says so when a database holds another fingerprint, and names the way out: one upgrade with the application stopped.',
        `  The manual: ${SWITCHING_MANUAL}`,
        '',
    ].join('\n'));
    return proven;
}

/** The command works in a copy of the project folder, so every folder that a build reads has to be in it. */
function insideTheProject(project: Project): void {
    for (const setting of ['schema', 'migrations', 'baselines', 'releases', 'archive']) {
        const folder = project.settings.get<string>(setting);
        const relative = path.relative(project.settings.folder, path.resolve(project.settings.folder, folder));
        if (relative.startsWith('..') || path.isAbsolute(relative)) {
            throw new UsageError(`the setting ${setting} names a folder outside the project folder, ${folder}. `
                + `The command tries its changes in a copy of the project folder first, and that folder is not in it. Follow the manual by hand: ${SWITCHING_MANUAL}`);
        }
    }
}

/** The releases with every release behind those that it is built on, and by their names among equals: the oldest first. */
function inOrder(files: ReleaseFile[]): ReleaseFile[] {
    const byName = new Map(files.map(file => [file.release, file]));
    const depth = new Map<string, number>();
    const depthOf = (release: string): number => {
        if (!depth.has(release)) {
            depth.set(release, 0);
            depth.set(release, 1 + Math.max(0, ...(byName.get(release)?.basedOn ?? []).filter(each => byName.has(each)).map(depthOf)));
        }
        return depth.get(release)!;
    };
    return [...files].sort((one, other) => depthOf(one.release) - depthOf(other.release) || (one.release < other.release ? -1 : 1));
}

/** The name of the setup: the one of the project, the one of the option, or what the terminal answers. A project outside a cluster needs none. */
async function nameOf(project: Project, invocation: Invocation, asks: boolean): Promise<string | undefined> {
    const given = invocation.options.get('name') as string | undefined;
    if (given !== undefined || project.settings.get<string | undefined>('name') !== undefined || !asks) {
        return given;
    }
    const answer = (await invocation.environment.stdin!.ask('The name of the setup, which a cluster needs to tell the pods of this schema from others (enter for none): ')).trim();
    return answer === '' ? undefined : answer;
}

/** The status for every release file that has none: from `--relevant`, or from the terminal. */
async function statusesOf(files: ReleaseFile[], invocation: Invocation, asks: boolean, shown: (release: string) => string): Promise<Plan['statuses']> {
    const { environment, options } = invocation;
    const undecided = files.filter(file => file.haRelevant === undefined).map(file => file.release);
    const given = options.get('relevant') as string | undefined;
    if (given !== undefined) {
        const named = given === 'none' ? [] : given.split(',').map(each => each.trim()).filter(each => each !== '');
        const unknown = named.find(each => !files.some(file => file.release === each));
        if (unknown !== undefined) {
            throw new UsageError(`--relevant names the release ${unknown}, and there is no file ${shown(unknown)}. The releases: ${files.map(file => file.release).join(', ') || 'none'}.`);
        }
        // A release that is named is relevant, also where its file said otherwise; every other one without a status is not.
        return files.filter(file => named.includes(file.release) ? file.haRelevant !== true : file.haRelevant === undefined)
            .map(file => ({ release: file.release, relevant: named.includes(file.release) }));
    }
    if (undecided.length === 0) {
        return [];
    }
    if (!asks) {
        const one = undecided.length === 1;
        throw new UsageError(`the release file${one ? '' : 's'} of ${list(undecided)} do${one ? 'es' : ''} not say whether instances of the release can still be running. `
            + 'Name those that can: --relevant <release>,<release>; every other release gets ha-relevant: false. With --relevant none, none can.');
    }
    const statuses: Plan['statuses'] = [];
    for (const release of undecided) {
        statuses.push({ release, relevant: await yes(environment, `Can instances of the release ${release} still be running? (yes/no) `) });
    }
    return statuses;
}

async function yes(environment: Environment, question: string): Promise<boolean> {
    let answer = (await environment.stdin!.ask(question)).trim().toLowerCase();
    while (!['yes', 'y', 'no', 'n'].includes(answer)) {
        answer = (await environment.stdin!.ask('Answer yes or no. ')).trim().toLowerCase();
    }
    return answer.startsWith('y');
}

function list(names: string[]): string {
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

interface Wanted {
    name?: string;
    statuses: Plan['statuses'];
    /** The releases that can be running, the oldest first. */
    relevant: string[];
    /** Whether the project has a baseline of the dumps, without which no upgrade is proven. */
    proves: boolean;
}

/**
 * Tries the switch in a copy of the project: the settings and the statuses, then each relevant release as the HA
 * baseline, the oldest first, until the proof passes. Nothing when it passes with none; the reasons are printed then.
 */
async function tried(project: Project, invocation: Invocation, databases: DatabaseProvider, wanted: Wanted): Promise<Plan | undefined> {
    const { environment } = invocation;
    const real = project.settings.folder;
    const copy = fs.mkdtempSync(path.join(environment.temporary, 'migace-ha-enable-'));
    try {
        fs.cpSync(real, copy, { recursive: true, filter: source => !NOT_COPIED.has(path.relative(real, source).split(path.sep).join('/')) });
        writable(copy);
        const releases = path.join(copy, path.relative(real, project.releases));
        const settings: Plan['settings'] = [...(wanted.name === undefined ? [] : [['name', wanted.name] as [string, string]]), ['ha.enabled', true]];
        for (const [name, value] of settings) {
            writeProjectSetting(copy, name, value);
        }
        for (const { release, relevant } of wanted.statuses) {
            changeRelevance(path.join(releases, release + RELEASE_ENDING), release, relevant);
        }
        const left: Plan['left'] = [];
        // Without a relevant release there is no HA baseline, and the proof is the one without a walk.
        for (const baseline of wanted.relevant.length > 0 ? wanted.relevant : [undefined]) {
            if (baseline !== undefined) {
                writeProjectSetting(copy, 'ha.baseline', baseline);
            }
            const proof = await proofIn(copy, environment, databases, wanted.proves);
            if (proof.code !== EXIT.done) {
                left.push({ release: baseline ?? 'no HA baseline', reason: reasonOf(proof) });
                continue;
            }
            const files = [PROJECT_FILE, ...wanted.statuses.map(each => path.join(path.relative(real, project.releases), each.release + RELEASE_ENDING))];
            return {
                settings: [...settings, ...(baseline === undefined ? [] : [['ha.baseline', baseline] as [string, string]])],
                statuses: wanted.statuses,
                ...(baseline === undefined ? {} : { baseline }),
                walks: baseline === undefined ? [] : haRange(releasesOfCopy(project, copy), baseline).releases.map(file => file.release),
                left,
                proven: wanted.proves ? proof.stdout.trimEnd().split('\n').at(-1)! : '',
                files: files.map(file => ({ file: file.split(path.sep).join('/'), text: readText(path.join(copy, file), file.split(path.sep).join('/')) })),
            };
        }
        environment.stdout.write(['With no relevant release as the HA baseline the proof passes:', ...left.flatMap(each => [`  ${each.release}:`, ...each.reason.map(line => `    ${line}`)]), ''].join('\n'));
        return undefined;
    } finally {
        fs.rmSync(copy, { recursive: true, force: true });
    }
}

/** The release files of the copy, with the statuses that it has by now. */
function releasesOfCopy(project: Project, copy: string): ReleaseFile[] {
    return releasesOf({ ...project, releases: path.join(copy, path.relative(project.settings.folder, project.releases)) }).files;
}

/** The copy is the command's own: a file or folder that the project protects against writing is not protected there. */
function writable(folder: string): void {
    fs.chmodSync(folder, fs.statSync(folder).mode | 0o700);
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const each = path.join(folder, entry.name);
        if (entry.isDirectory()) {
            writable(each);
        } else if (entry.isFile()) {
            fs.chmodSync(each, fs.statSync(each).mode | 0o600);
        }
    }
}

/**
 * The proof of the project in a folder, with what it prints kept for the caller. A project without a baseline of the
 * dumps has nothing to prove an upgrade on: there the build alone is tried.
 */
async function proofIn(folder: string, environment: Environment, databases: DatabaseProvider, proves: boolean): Promise<{ code: number, stdout: string, stderr: string }> {
    let [stdout, stderr] = ['', ''];
    const quiet: Environment = {
        ...environment, cwd: folder, stdin: undefined,
        stdout: { write: text => { stdout += text; }, isTTY: false },
        stderr: { write: text => { stderr += text; }, isTTY: false },
    };
    try {
        const command = proves ? testCommand(databases) : compileCommand(databases);
        const code = await command.run({ environment: quiet, options: new Map<string, string | true>([['project', folder], ['color', 'never']]), args: [] });
        return { code, stdout, stderr };
    } catch (error) {
        if (!(error instanceof UsageError)) {
            throw error;
        }
        return { code: EXIT.usage, stdout, stderr: `${stderr}${error.message}\n` };
    }
}

/** Why a proof failed, in the words of the proof: the errors of the build, or the first step that failed with what stands below it. */
function reasonOf(proof: { stdout: string, stderr: string }): string[] {
    const errors = proof.stderr.split('\n').filter(line => / error: /.test(line) || (line !== '' && !/warning: /.test(line)));
    if (errors.length > 0) {
        return errors.slice(0, 3);
    }
    const report = proof.stdout.split('\n');
    const first = report.findIndex(line => /\bFAILED$/.test(line));
    if (first < 0) {
        return report.filter(line => line !== '').slice(-2);
    }
    const below = report.slice(first + 1).findIndex(line => !line.startsWith('  '));
    return report.slice(first, first + 1 + Math.min(below < 0 ? report.length : below, 4));
}

/** The plan as the command shows it before it writes: the lines of the project file, the statuses, the HA baseline, what is left behind, and the triggers. */
function planText(plan: Plan, project: Project, shown: (release: string) => string): string[] {
    const triggers = readSchemaFolder(project.folder('schema')).objects
        .filter(object => object.kind === 'trigger' && !project.settings.get<string[]>('ha.triggers.allowed').includes(object.name))
        .map(object => `${object.name} on ${object.table!} (${path.basename(project.folder('schema'))}/${object.file}:${object.line})`);
    const walks = plan.walks.length;
    return [
        'The plan:',
        `  ${PROJECT_FILE}`,
        ...plan.settings.map(([name, value]) => `    ${name}: ${String(value)}`),
        ...plan.statuses.flatMap(each => [`  ${shown(each.release)}`, `    ha-relevant: ${each.relevant}`]),
        plan.baseline === undefined
            ? '  No release can be running, so there is no HA baseline and no walk yet. The first release with --ha-relevant becomes the HA baseline: mig ha-baseline <release>.'
            : `  The HA baseline is ${plan.baseline}: mig test makes a walk of a rolling upgrade from ${list(plan.walks)}.`,
        ...plan.left.flatMap(each => [
            `  Left behind: ${each.release}. It has ha-relevant: true and gets no walk, because the proof fails with it as the HA baseline:`,
            ...each.reason.map(line => `    ${line}`),
            `    A database at ${each.release} is upgraded with the application stopped. If no instance of it runs any more: mig release ${each.release} --not-ha-relevant`,
        ]),
        ...(triggers.length === 0 ? [] : [`  Triggers of schema/ that a person has to read, because a trigger fires for the old and the new version alike: ${triggers.join(', ')}. `
            + `When it is right for both, list it: ha.triggers.allowed. See ${TRIGGERS_PAGE}`]),
        plan.proven === ''
            ? '  Tried in a copy of the project: the build passes. No rolling upgrade is proven: there is no baseline of the dumps.'
            : `  Tried in a copy of the project: the proof passes, with ${walks === 0 ? 'no walk' : walks === 1 ? '1 walk' : `${walks} walks`} of a rolling upgrade.`,
    ];
}

/**
 * Writes every file or none: each new text goes next to its file first, and only when all of them are there do they
 * take the places of the files. A file that cannot be written leaves the project as it was.
 */
function writeAll(folder: string, files: Plan['files']): void {
    const next = (file: string) => `${path.join(folder, file)}.new`;
    const before = files.map(each => ({ ...each, was: fs.readFileSync(path.join(folder, each.file)) }));
    const replaced: typeof before = [];
    try {
        for (const each of files) {
            fs.writeFileSync(next(each.file), each.text);
        }
        for (const each of before) {
            fs.renameSync(next(each.file), path.join(folder, each.file));
            replaced.push(each);
        }
    } catch (error) {
        for (const each of replaced) {
            fs.writeFileSync(path.join(folder, each.file), each.was);
        }
        for (const each of files) {
            fs.rmSync(next(each.file), { force: true });
        }
        throw new UsageError(`nothing was written: ${(error as Error).message}`, { cause: error });
    }
}
