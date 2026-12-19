import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { callsGit, gitEnvironment, runGit, tryGit } from './git.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const HELPER = 'tools/testing/git.ts';
/** This file has calls of git as examples. */
const EXAMPLES = 'tools/testing/git-in-tests.test.ts';
const TEST_FOLDERS = ['cli/test', 'core/test', 'migql/test', 'databases/postgresql/test', 'tests', 'tools'];
const LEFT_OUT = new Set(['node_modules', 'out', 'dist', 'build', 'coverage']);

/** The files of the tests and of their helpers. A tool in `tools/` that is no test may use the git of its user. */
function testFiles(folder: string): string[] {
    return fs.readdirSync(path.join(ROOT, folder), { withFileTypes: true }).flatMap(entry => {
        const file = `${folder}/${entry.name}`;
        if (entry.isDirectory()) {
            return LEFT_OUT.has(entry.name) ? [] : testFiles(file);
        }
        const inTools = folder === 'tools' || folder.startsWith('tools/');
        return /\.(ts|mjs)$/.test(entry.name) && (!inTools || /\.test\.(ts|mjs)$/.test(entry.name)) ? [file] : [];
    });
}

// M7.5-AC-13
describe('Git in the tests', () => {
    test('is called through the shared helper only', () => {
        const calling = TEST_FOLDERS.flatMap(testFiles).filter(file => file !== EXAMPLES && callsGit(fs.readFileSync(path.join(ROOT, file), 'utf8')));

        expect(calling).toEqual([]);
        expect(callsGit(fs.readFileSync(path.join(ROOT, HELPER), 'utf8'))).toBe(true);
    });

    test.each([
        ["spawnSync('git', ['init'])", true],
        ['spawn("git", args)', true],
        ['execSync(`git commit -m x`)', true],
        ["execFileSync(\n    'git', args)", true],
        ["exec('git status')", true],
        ["spawnSync('gitk')", false],
        ["repository.git('init')", false],
        ["spawnSync(process.execPath, ['tools/git.mjs'])", false],
    ])('a call of git is found in %s: %s', (code, found) => {
        expect(callsGit(code)).toBe(found);
    });

    test('the helper runs git without the settings of the system and of the user', () => {
        const home = fs.mkdtempSync(path.join(os.tmpdir(), 'migace-git-'));
        try {
            // A setting of the user that would break every commit of a test, given in each way git reads one.
            fs.writeFileSync(path.join(home, '.gitconfig'), '[commit]\n\tgpgsign = true\n[gpg]\n\tprogram = /no/such/program\n');
            const before = { ...process.env };
            Object.assign(process.env, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'commit.gpgsign', GIT_CONFIG_VALUE_0: 'true', GIT_CONFIG_GLOBAL: path.join(home, '.gitconfig') });
            let env;
            try {
                env = gitEnvironment(home);
            } finally {
                for (const name of ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0', 'GIT_CONFIG_GLOBAL']) {
                    if (before[name] === undefined) {
                        delete process.env[name];
                    } else {
                        process.env[name] = before[name];
                    }
                }
            }
            const folder = path.join(home, 'repository');
            fs.mkdirSync(folder);
            fs.writeFileSync(path.join(folder, 'a.txt'), 'text');

            runGit(folder, env, 'init', '--quiet');
            runGit(folder, env, 'add', 'a.txt');
            runGit(folder, env, 'commit', '--quiet', '-m', 'A commit');

            expect(runGit(folder, env, 'log', '--format=%an <%ae>').trim()).toBe('A Test <test@example.org>');
            // Status 1: git knows no such setting.
            expect(tryGit(folder, env, 'config', '--get', 'commit.gpgsign')).toMatchObject({ status: 1, stdout: '' });
        } finally {
            fs.rmSync(home, { recursive: true, force: true });
        }
    });

    test('a git command that fails is an error with what git said', () => {
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'migace-git-'));
        try {
            expect(() => runGit(folder, gitEnvironment(folder), 'no-such-command')).toThrow(/^git no-such-command failed: .*no-such-command/s);
        } finally {
            fs.rmSync(folder, { recursive: true, force: true });
        }
    });
});
