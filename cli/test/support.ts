import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadModule } from 'libpg-query';
import { afterEach, beforeAll } from 'vitest';
import type { Environment } from '../src/environment.js';
import { type Command, main } from '../src/main.js';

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
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'migace-cli-'));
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
 * A copy of the bookshop grown to a number of tables: the shelves `shelf_001`, `shelf_002` and so on stand in its
 * schema and in its baseline, each with an index, a check and a foreign key to the shelf before it. For the tests
 * that measure what a large schema costs. The bookshop itself has eleven tables of the application and of the ledger.
 */
export function grownBookshop(tables: number): string {
    const folder = bookshopCopy();
    const [baseline] = fs.readdirSync(path.join(folder, 'baselines', '1.0.0'));
    const dump = path.join(folder, 'baselines', '1.0.0', baseline);
    const own = (fs.readFileSync(dump, 'utf8').match(/^CREATE TABLE /gm) ?? []).length;
    const shelves = Array.from({ length: Math.max(0, tables - own) }, (_, index) => String(index + 1).padStart(3, '0'));
    const shelf = (number: string, schema: string) => [
        `CREATE TABLE ${schema}shelf_${number} (id bigint NOT NULL PRIMARY KEY, title character varying(200) NOT NULL, author character varying(120), price_cents integer DEFAULT 0 NOT NULL, added_on date, `
            + `next_to bigint${number === '001' ? '' : ` REFERENCES ${schema}shelf_${String(Number(number) - 1).padStart(3, '0')}`}, CONSTRAINT ck_shelf_${number}_price CHECK (price_cents >= 0));`,
        `CREATE INDEX ix_shelf_${number}_title ON ${schema}shelf_${number} (title);`,
    ].join('\n');
    fs.appendFileSync(dump, `\n${shelves.map(number => shelf(number, 'public.')).join('\n')}\n`);
    fs.writeFileSync(path.join(folder, 'schema', '105-shelves.sql'), `${shelves.map(number => shelf(number, '')).join('\n')}\n`);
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
