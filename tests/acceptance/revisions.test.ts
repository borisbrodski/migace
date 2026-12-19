import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { gitEnvironment, runGit } from '../../tools/testing/git.js';
import { bookshopCopy, cleanEnvironment, interrupted, mig } from './support.js';

/** The bookshop as a git repository with one commit and the tag 1.3.0, with a git that knows nothing of the developer. */
function repository(): { folder: string, env: Record<string, string>, git(...args: string[]): string } {
    const folder = bookshopCopy();
    const clean = cleanEnvironment();
    const env = { ...clean, ...gitEnvironment(clean.HOME) };
    const git = (...args: string[]) => runGit(folder, env, ...args);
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
