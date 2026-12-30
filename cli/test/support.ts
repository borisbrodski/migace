import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadModule } from 'libpg-query';
import { afterEach, beforeAll } from 'vitest';
import type { Environment } from '../src/environment.js';
import { type Command, main } from '../src/main.js';
import { temporaryFolder as newTemporaryFolder } from '../../tools/testing/temporary-folder.js';

export const BOOKSHOP = fileURLToPath(new URL('../../examples/bookshop', import.meta.url));

export interface Result {
    code: number;
    stdout: string;
    stderr: string;
}

const folders: string[] = [];

// Some tests split a dump with PostgreSQL's parser themselves, before any command of the test file has loaded it.
beforeAll(() => loadModule());

afterEach(() => {
    for (const folder of folders.splice(0)) {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});

/** A new empty folder that is removed after the test. */
export function temporaryFolder(): string {
    const folder = newTemporaryFolder('migace-cli-');
    folders.push(folder);
    return folder;
}

/** A folder with the given files, by their path relative to it. */
export function folderWith(files: Record<string, string>): string {
    const folder = temporaryFolder();
    for (const [file, content] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
        fs.writeFileSync(path.join(folder, file), content);
    }
    return folder;
}

/** A copy of the bookshop in a folder of its own. */
export function bookshopCopy(): string {
    const folder = path.join(temporaryFolder(), 'bookshop');
    fs.cpSync(BOOKSHOP, folder, { recursive: true });
    return folder;
}

/**
 * A copy of the bookshop without its release files: the bookshop before anything was released. A test that removes
 * or rewrites a snippet works there, as an author does before the release; with the release files the guard of
 * released snippets would stop the proof.
 */
export function unreleasedBookshop(): string {
    const folder = bookshopCopy();
    fs.rmSync(path.join(folder, 'releases'), { recursive: true });
    return folder;
}

/** The time at which every command of a test runs. */
export const NOW = new Date('2026-12-06T09:00:00Z');

/** A script without the lines in which it says what it is: its release, the revision and the time of its build. The fingerprint leaves them out too. */
export const withoutItsDescription = (script: string) => script.split('\n').filter(line => !/^-- @migace (release|revision|built|migace|releases) /.test(line)).join('\n');

export interface RunOptions {
    cwd?: string;
    env?: Record<string, string>;
    /** The home folder of the user; by default an empty folder, never the real one. */
    home?: string;
    platform?: NodeJS.Platform;
    /** The folder for the temporary files of the command; by default an empty folder of the test. */
    temporary?: string;
    terminal?: boolean;
    /** Answers typed in a terminal: standard input is then a terminal too. */
    answers?: string[];
    commands?: Command[];
}

/** Runs mig in this process, with an environment that the test gives. */
export async function mig(args: string[], options: RunOptions = {}): Promise<Result> {
    let stdout = '';
    let stderr = '';
    const environment: Environment = {
        cwd: options.cwd ?? temporaryFolder(),
        env: options.env ?? {},
        home: options.home ?? temporaryFolder(),
        platform: options.platform ?? 'linux',
        temporary: options.temporary ?? temporaryFolder(),
        // The time of a test stands still: a script names the time of its build.
        now: () => NOW,
        stdout: { write: text => { stdout += text; }, isTTY: options.terminal ?? options.answers !== undefined },
        stderr: { write: text => { stderr += text; }, isTTY: options.terminal ?? false },
        stdin: {
            isTTY: options.answers !== undefined,
            ask: async question => {
                stdout += question;
                const answer = options.answers?.shift() ?? '';
                stdout += `${answer}\n`;
                return answer;
            },
        },
    };
    const code = await main(args, environment, options.commands);
    return { code, stdout, stderr };
}

/** The text of a snippet without its doc entries and its line for editors, which other tests compare, and without its uid. */
export function withoutDocs(text: string): string {
    const lines = text.split('\n');
    const kept: string[] = [];
    for (let index = 0; index < lines.length; index++) {
        const doc = /^(\s*)doc: (\|?)/.exec(lines[index]);
        if (!doc) {
            kept.push(lines[index]);
            continue;
        }
        while (doc[2] === '|' && index + 1 < lines.length && lines[index + 1].startsWith(`${doc[1]}  `)) {
            index++;
        }
    }
    return kept.filter(line => !line.startsWith('uid: ') && !line.startsWith('# yaml-language-server: ')).join('\n');
}
