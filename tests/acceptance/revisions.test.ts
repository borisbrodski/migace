import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { bookshopCopy, cleanEnvironment, interrupted, mig } from './support.js';

/** The bookshop as a git repository with one commit and the tag 1.3.0, with a git that knows nothing of the developer. */
function repository(): { folder: string, env: Record<string, string>, git(...args: string[]): string } {
    const folder = bookshopCopy();
    const env = {
        ...cleanEnvironment(), GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'A Test', GIT_AUTHOR_EMAIL: 'test@example.org', GIT_COMMITTER_NAME: 'A Test', GIT_COMMITTER_EMAIL: 'test@example.org',
    };
    const git = (...args: string[]) => {
        const run = spawnSync('git', args, { cwd: folder, env, encoding: 'utf8' });
        if (run.status !== 0) {
            throw new Error(`git ${args.join(' ')} failed: ${run.stderr}`);
        }
        return run.stdout;
    };
    fs.writeFileSync(path.join(folder, '.gitignore'), 'build/\n');
    git('init', '--quiet');
    git('config', 'core.autocrlf', 'false');
    git('add', '--all');
    git('commit', '--quiet', '-m', 'The bookshop');
    git('tag', '1.3.0');
    return { folder, env, git };
}

const files = (folder: string) => fs.readdirSync(folder, { recursive: true }).map(String).filter(file => !/^(\.git|build)([\\/]|$)/.test(file)).sort();

// M7.2-AC-03, M7.2-AC-25
describe('A command that reads a git revision, run as a program', () => {
    test('mig test --path proves the bookshop on a path, and leaves the repository as it was', () => {
        const { folder, env, git } = repository();
        const before = { status: git('status', '--porcelain'), head: git('rev-parse', 'HEAD'), files: files(folder) };

        const run = mig(['test', '--path', '1.3.0'], folder, env);

        expect(run.stderr).not.toContain(': error: ');
        expect(run.code).toBe(0);
        expect(run.stdout).toMatch(/^Proven on the path 1\.0\.0, 1\.3\.0, working tree\.$/m);
        expect({ status: git('status', '--porcelain'), head: git('rev-parse', 'HEAD'), files: files(folder) }).toEqual(before);
        expect(fs.readdirSync(env.TMPDIR)).toEqual([]);
    });

    test('leaves the repository as it was when it is interrupted, at whatever moment', async () => {
        const { folder, env, git } = repository();
        const before = { status: git('status', '--porcelain'), head: git('rev-parse', 'HEAD'), files: files(folder) };

        for (const after of [150, 600, 1500]) {
            await interrupted(['test', '--path', '1.3.0,1.3.0'], folder, env, after);

            expect({ status: git('status', '--porcelain'), head: git('rev-parse', 'HEAD'), files: files(folder) }).toEqual(before);
        }
    });
});
