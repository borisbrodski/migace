// Makes the three projects on which switching rolling upgrades on and off is tried (M7.13), from the bookshop:
//
//   node tests/switching/make.mjs <folder>
//
// writes <folder>/empty, <folder>/busy and <folder>/bookshop. Every project is made with the commands of the built
// mig, so it is what a team would have. None has rolling upgrades switched on: that is what is tried.
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const MIG = path.join(ROOT, 'cli/bin/mig.mjs');
const BOOKSHOP = path.join(ROOT, 'examples/bookshop');

/** The projects, each with what it is and with the commands of mig that make it from its files. */
export const PROJECTS = {
    empty: {
        about: 'The schema of the bookshop, an empty folder of snippets, no baseline and no release.',
        files: folder => {
            fs.cpSync(path.join(BOOKSHOP, 'schema'), path.join(folder, 'schema'), { recursive: true });
            fs.writeFileSync(path.join(folder, 'migace.yaml'), 'dialects: [postgresql]\n');
            fs.mkdirSync(path.join(folder, 'migrations'));
        },
        commands: [],
    },
    busy: {
        about: 'The bookshop with its baseline moved to 1.1.0, the snippets of that baseline in archive/, eight active snippets, '
            + 'and the releases 1.1.1, 1.2.0, 1.2.1 and 1.3.0 after the baseline. 1.3.0 is made here: a database of a team holds the fingerprint that its file records.',
        files: folder => fs.cpSync(BOOKSHOP, folder, { recursive: true }),
        commands: [['baseline', '1.1.0', '--release', '1.1.0'], ['archive'], ['release', '1.3.0']],
    },
    bookshop: {
        about: 'The bookshop as it is: its baseline at 1.0.0, and an older snippet that takes two views away for a time.',
        files: folder => fs.cpSync(BOOKSHOP, folder, { recursive: true }),
        commands: [],
    },
};

/** Runs the built mig in a folder. A command that fails stops the making, with what it wrote. */
function mig(args, cwd, env) {
    const run = spawnSync(process.execPath, [MIG, ...args], { cwd, env, encoding: 'utf8' });
    if (run.status !== 0) {
        throw new Error(`mig ${args.join(' ')} failed in ${cwd} with the exit code ${run.status}:\n${run.stderr}${run.stdout}`);
    }
}

/** Makes one project in a folder that does not exist yet, and gives the folder. */
export function makeProject(name, folder, env = process.env) {
    const project = PROJECTS[name];
    if (!project) {
        throw new Error(`There is no project ${name}. The projects: ${Object.keys(PROJECTS).join(', ')}.`);
    }
    if (fs.existsSync(folder)) {
        throw new Error(`${folder} exists already. A project is made in a folder of its own.`);
    }
    fs.mkdirSync(path.dirname(folder), { recursive: true });
    if (name === 'empty') {
        fs.mkdirSync(folder);
    }
    project.files(folder);
    project.commands.forEach(command => mig(command, folder, env));
    return folder;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [target] = process.argv.slice(2);
    if (!target) {
        process.stderr.write('Usage: node tests/switching/make.mjs <folder>\n');
        process.exit(2);
    }
    for (const [name, project] of Object.entries(PROJECTS)) {
        const folder = makeProject(name, path.join(path.resolve(target), name));
        process.stdout.write(`${folder}\n  ${project.about}\n`);
    }
}
