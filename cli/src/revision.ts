import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { UsageError } from './errors.js';

/**
 * The project as it was at a git revision. Its files are read out of the history into a folder of their own:
 * no checkout, no stash, no change of HEAD, of the index or of the working tree.
 */

/** A revision that git resolved to a commit. */
export interface Revision {
    /** As the user wrote it: a tag, a branch or a commit id. */
    name: string;
    commit: string;
    /** The first seven characters of the commit id, for a report. */
    short: string;
}

type Env = Readonly<Record<string, string | undefined>>;

/** Runs git in a folder. Nothing is returned when git ends with an error. */
function git(folder: string, env: Env, args: string[], input?: Buffer): Buffer | undefined {
    const run = spawnSync('git', args, { cwd: folder, env: env as NodeJS.ProcessEnv, input, maxBuffer: 1024 * 1024 * 1024, windowsHide: true });
    if (run.error) {
        if ((run.error as NodeJS.ErrnoException).code === 'ENOENT') {
            throw new UsageError('git is not found on this computer. A revision is read with git from the history of the project.');
        }
        throw run.error;
    }
    return run.status === 0 ? run.stdout : undefined;
}

/**
 * The revision that the working tree of the project is at, for a script that says what it was built from: the first
 * seven characters of the commit, and a word when a file of the repository differs from it. Nothing where the folder
 * is in no git repository, where the repository has no commit yet, and where this computer has no git.
 */
export function revisionOfTheWorkingTree(projectFolder: string, env: Env): string | undefined {
    try {
        const commit = git(projectFolder, env, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'])?.toString('utf8').trim();
        if (!commit) {
            return undefined;
        }
        const changed = (git(projectFolder, env, ['status', '--porcelain'])?.toString('utf8').trim() ?? '') !== '';
        return `${commit.slice(0, 7)}${changed ? ' with changes that are not committed' : ''}`;
    } catch {
        return undefined;
    }
}

/**
 * Whether git has the project folder as it is: the folder is in a repository with a commit, and git reports neither a
 * changed file nor a new one below it. False where this computer has no git.
 */
export function nothingUncommitted(projectFolder: string, env: Env): boolean {
    try {
        const committed = git(projectFolder, env, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']) !== undefined;
        return committed && git(projectFolder, env, ['status', '--porcelain', '--', '.'])?.toString('utf8').trim() === '';
    } catch {
        return false;
    }
}

/** Resolves what the user wrote to a commit of the repository around the project folder. */
export function resolveRevision(projectFolder: string, name: string, env: Env): Revision {
    if (git(projectFolder, env, ['rev-parse', '--git-dir']) === undefined) {
        throw new UsageError(`the project folder ${projectFolder} is not in a git repository. A revision is read from the git history of the project.`);
    }
    // "--end-of-options" keeps a name that starts with a dash from being read as an option.
    const commit = git(projectFolder, env, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${name}^{commit}`])?.toString('utf8').trim();
    if (!commit) {
        const shallow = git(projectFolder, env, ['rev-parse', '--is-shallow-repository'])?.toString('utf8').trim() === 'true';
        throw new UsageError(`git knows no revision "${name}". A revision is a tag, a branch or a commit id.`
            + (shallow ? ' This repository is a shallow clone, which may lack it: fetch the history first.' : ''));
    }
    return { name, commit, short: commit.slice(0, 7) };
}

/**
 * Writes the files that the project folder had at the revision into the target folder. `without` names folders of
 * the project that are left out.
 */
export function filesAt(projectFolder: string, revision: Revision, target: string, env: Env, without: string[] = []): void {
    // In a folder below the root of the repository, ls-tree lists that folder with paths relative to it.
    const listed = git(projectFolder, env, ['ls-tree', '-r', '-z', revision.commit]) ?? Buffer.alloc(0);
    const files = listed.toString('utf8').split('\0').filter(entry => entry.length > 0).map(entry => {
        const [facts, file] = [entry.slice(0, entry.indexOf('\t')), entry.slice(entry.indexOf('\t') + 1)];
        const [mode, type, id] = facts.split(' ');
        return { mode, type, id, file };
    }).filter(each => each.type === 'blob' && each.mode !== '120000' && !without.some(folder => each.file === folder || each.file.startsWith(`${folder}/`)));
    // One process gives the content of every file: "<id> blob <size>\n<bytes>\n" for each id that it is asked for.
    const contents = git(projectFolder, env, ['cat-file', '--batch'], Buffer.from(files.map(each => `${each.id}\n`).join(''))) ?? Buffer.alloc(0);
    let offset = 0;
    for (const each of files) {
        const end = contents.indexOf(0x0a, offset);
        const size = Number(contents.toString('utf8', offset, end).split(' ')[2]);
        const file = path.join(target, each.file);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, contents.subarray(end + 1, end + 1 + size));
        offset = end + 1 + size + 1;
    }
}
