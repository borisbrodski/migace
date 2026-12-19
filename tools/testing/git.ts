import { spawnSync } from 'node:child_process';
import * as path from 'node:path';

const KEPT = ['PATH', 'Path', 'SYSTEMROOT', 'SystemRoot', 'COMSPEC', 'PATHEXT'];

/**
 * The environment of git in a test: a user of its own and none of the settings of the system and of the developer.
 * A computer that signs its commits, or one with another default branch, gives the same result as every other.
 * `home` is a folder of the test; a command of the test gets the same environment, so that it finds git.
 */
export function gitEnvironment(home: string): Record<string, string> {
    const kept = Object.fromEntries(Object.entries(process.env).filter(([name]) => KEPT.includes(name))) as Record<string, string>;
    return {
        ...kept, HOME: home, USERPROFILE: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(home, 'no-gitconfig'),
        GIT_AUTHOR_NAME: 'A Test', GIT_AUTHOR_EMAIL: 'test@example.org', GIT_COMMITTER_NAME: 'A Test', GIT_COMMITTER_EMAIL: 'test@example.org',
        GIT_AUTHOR_DATE: '2026-03-20T12:00:00Z', GIT_COMMITTER_DATE: '2026-03-20T12:00:00Z',
    };
}

/** What a call of git gave: for a test that expects git to refuse. */
export function tryGit(folder: string, env: Record<string, string>, ...args: string[]): { status: number | null, stdout: string, stderr: string } {
    const { status, stdout, stderr } = spawnSync('git', args, { cwd: folder, env, encoding: 'utf8' });
    return { status, stdout, stderr };
}

/** Runs git in a folder and gives what it printed. A command that fails is an error. */
export function runGit(folder: string, env: Record<string, string>, ...args: string[]): string {
    const run = tryGit(folder, env, ...args);
    if (run.status !== 0) {
        throw new Error(`git ${args.join(' ')} failed: ${run.stderr}`);
    }
    return run.stdout;
}

/** Whether a source text starts git as a program. The tests do that through this file only. */
export function callsGit(source: string): boolean {
    return /\b(?:spawn|spawnSync|exec|execSync|execFile|execFileSync)\(\s*['"`]git(?:['"`\s])/.test(source);
}
