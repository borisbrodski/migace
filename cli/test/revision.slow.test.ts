import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import { UsageError } from '../src/errors.js';
import { filesAt, resolveRevision, revisionOfTheWorkingTree } from '../src/revision.js';
import { TestRepository } from './git-support.js';
import { temporaryFolder } from './support.js';

function repository(): TestRepository {
    const repository = new TestRepository();
    repository.write({ 'shop/migace.yaml': 'dialects: [postgresql]\n', 'shop/migrations/a.migql.yaml': 'first\n', 'shop/schema/10.sql': 'one\n', 'other/readme.md': 'no project\n' });
    repository.commit('first', '1.0.0');
    repository.write({ 'shop/migrations/a.migql.yaml': 'second\r\n', 'shop/migrations/b.migql.yaml': 'new\n', 'shop/baselines/1.0.0/1.0.0.sql': 'a dump\n' }).remove('shop/schema/10.sql');
    repository.commit('second', 'release/1.1');
    return repository;
}

const message = (action: () => unknown): string => {
    try {
        action();
    } catch (error) {
        expect(error).toBeInstanceOf(UsageError);
        return (error as Error).message;
    }
    throw new Error('no error');
};

// M7.2-AC-01
describe('A git revision', () => {
    test('is a tag, a branch or a commit id, and is resolved to its commit', () => {
        const git = repository();
        const project = path.join(git.folder, 'shop');
        const head = git.git('rev-parse', 'HEAD').trim();
        const first = git.git('rev-parse', '1.0.0').trim();

        expect(resolveRevision(project, '1.0.0', git.env)).toEqual({ name: '1.0.0', commit: first, short: first.slice(0, 7) });
        expect(resolveRevision(project, 'main', git.env).commit).toBe(head);
        expect(resolveRevision(project, 'release/1.1', git.env).commit).toBe(head);
        expect(resolveRevision(project, first.slice(0, 10), git.env).commit).toBe(first);
        expect(resolveRevision(project, 'HEAD~1', git.env).commit).toBe(first);
    });

    test('that is a tag with a message is resolved to the commit that the tag points to', () => {
        const git = repository();
        git.git('tag', '--annotate', '--message', 'Release 1.1', 'v1.1');

        expect(resolveRevision(path.join(git.folder, 'shop'), 'v1.1', git.env).commit).toBe(git.git('rev-parse', 'HEAD').trim());
        expect(git.git('rev-parse', 'v1.1').trim()).not.toBe(git.git('rev-parse', 'HEAD').trim());
    });

    test('that does not resolve is a usage error that names it', () => {
        const git = repository();

        expect(message(() => resolveRevision(path.join(git.folder, 'shop'), '9.9.9', git.env))).toBe('git knows no revision "9.9.9". A revision is a tag, a branch or a commit id.');
    });

    test('that does not resolve in a shallow clone gets the hint that a shallow clone may lack it', () => {
        const git = repository();
        const clone = new TestRepository();
        clone.git('fetch', '--quiet', '--depth', '1', pathToFileURL(git.folder).href, 'main');
        clone.git('reset', '--quiet', '--hard', 'FETCH_HEAD');

        expect(message(() => resolveRevision(path.join(clone.folder, 'shop'), '1.0.0', clone.env)))
            .toBe('git knows no revision "1.0.0". A revision is a tag, a branch or a commit id. This repository is a shallow clone, which may lack it: fetch the history first.');
    });

    test('with a sign of an option is not given to git as one', () => {
        const git = repository();

        expect(message(() => resolveRevision(path.join(git.folder, 'shop'), '--all', git.env))).toMatch(/^git knows no revision "--all"\./);
    });

    // M7.2-AC-02
    test('needs a git repository around the project folder', () => {
        const folder = temporaryFolder();
        const { env } = new TestRepository();

        expect(message(() => resolveRevision(folder, '1.0.0', { ...env, GIT_CEILING_DIRECTORIES: path.dirname(folder) })))
            .toBe(`the project folder ${folder} is not in a git repository. A revision is read from the git history of the project.`);
    });

    // M7.2-AC-02
    test('needs git on this computer', () => {
        const git = repository();
        const empty = temporaryFolder();

        expect(message(() => resolveRevision(path.join(git.folder, 'shop'), '1.0.0', { ...git.env, PATH: empty, Path: empty })))
            .toBe('git is not found on this computer. A revision is read with git from the history of the project.');
    });
});

// M7.2-AC-03, M7.2-AC-04
describe('The files of a project at a revision', () => {
    test('are the files of the project folder as they were, byte for byte, in a folder of their own', () => {
        const git = repository();
        const project = path.join(git.folder, 'shop');
        const target = temporaryFolder();

        filesAt(project, resolveRevision(project, '1.0.0', git.env), target, git.env);

        expect(fs.readdirSync(target).sort()).toEqual(['migace.yaml', 'migrations', 'schema']);
        expect(fs.readFileSync(path.join(target, 'migrations/a.migql.yaml'), 'utf8')).toBe('first\n');
        expect(fs.readFileSync(path.join(target, 'schema/10.sql'), 'utf8')).toBe('one\n');
    });

    test('have the ends of lines that were committed, and the files that were added later', () => {
        const git = repository();
        const project = path.join(git.folder, 'shop');
        const target = temporaryFolder();

        filesAt(project, resolveRevision(project, 'release/1.1', git.env), target, git.env);

        expect(fs.readFileSync(path.join(target, 'migrations/a.migql.yaml'), 'utf8')).toBe('second\r\n');
        expect(fs.existsSync(path.join(target, 'migrations/b.migql.yaml'))).toBe(true);
        expect(fs.existsSync(path.join(target, 'schema'))).toBe(false);
    });

    // M7.2-AC-07: the baselines are those of the working tree
    test('leave out the folders that are asked to be left out', () => {
        const git = repository();
        const project = path.join(git.folder, 'shop');
        const target = temporaryFolder();

        filesAt(project, resolveRevision(project, 'main', git.env), target, git.env, ['baselines']);

        expect(fs.existsSync(path.join(target, 'baselines'))).toBe(false);
        expect(fs.existsSync(path.join(target, 'migrations/b.migql.yaml'))).toBe(true);
    });

    // M7.2-AC-03
    test('are read without a change of the working tree, of HEAD or of the index, also with changes that are not committed', () => {
        const git = repository();
        git.write({ 'shop/migrations/a.migql.yaml': 'not committed\n', 'shop/new.txt': 'not tracked\n' });
        git.git('add', 'shop/new.txt');
        const before = git.state();
        const project = path.join(git.folder, 'shop');

        filesAt(project, resolveRevision(project, '1.0.0', git.env), temporaryFolder(), git.env);

        expect(git.state()).toEqual(before);
    });

    test('work for a project that is the repository itself, and for file names with spaces and letters outside ASCII', () => {
        const git = new TestRepository();
        git.write({ 'migace.yaml': '', 'schema/10 Bücher.sql': 'create table "Bücher" (id bigint);\n' });
        git.commit('first', 'v1');
        const target = temporaryFolder();

        filesAt(git.folder, resolveRevision(git.folder, 'v1', git.env), target, git.env);

        expect(fs.readFileSync(path.join(target, 'schema/10 Bücher.sql'), 'utf8')).toBe('create table "Bücher" (id bigint);\n');
    });

    test('are binary safe and may be large', () => {
        const git = new TestRepository();
        const bytes = Buffer.alloc(3_000_000, 0);
        bytes.writeUInt8(255, 1);
        fs.writeFileSync(path.join(git.folder, 'large.bin'), bytes);
        git.write({ 'migace.yaml': '' });
        git.commit('first', 'v1');
        const target = temporaryFolder();

        filesAt(git.folder, resolveRevision(git.folder, 'v1', git.env), target, git.env);

        expect(fs.readFileSync(path.join(target, 'large.bin')).equals(bytes)).toBe(true);
    });
});

// M7.24-AC-09
describe('The revision that a script names as its source', () => {
    test('is the commit of the working tree, in seven characters, with a word when a file of the repository differs from it', () => {
        const git = repository();
        const project = path.join(git.folder, 'shop');
        const head = git.git('rev-parse', 'HEAD').trim();

        expect(revisionOfTheWorkingTree(project, git.env)).toBe(head.slice(0, 7));
        git.write({ 'shop/migrations/c.migql.yaml': 'not committed\n' });
        expect(revisionOfTheWorkingTree(project, git.env)).toBe(`${head.slice(0, 7)} with changes that are not committed`);
    });

    test('is nothing for a folder in no git repository, for a repository without a commit, and on a computer without git', () => {
        const outside = temporaryFolder();
        const empty = new TestRepository();

        expect(revisionOfTheWorkingTree(outside, empty.env)).toBeUndefined();
        expect(revisionOfTheWorkingTree(empty.folder, empty.env)).toBeUndefined();
        expect(revisionOfTheWorkingTree(repository().folder, { PATH: path.join(outside, 'no-programs-here') })).toBeUndefined();
    });
});
