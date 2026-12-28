import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach } from 'vitest';
import { temporaryFolder as newTemporaryFolder } from '../../tools/testing/temporary-folder.js';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const MIG = path.join(ROOT, 'cli/bin/mig.mjs');
const BOOKSHOP = path.join(ROOT, 'examples/bookshop');

const folders: string[] = [];

afterEach(() => {
    for (const folder of folders.splice(0)) {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});

export function temporaryFolder(): string {
    const folder = newTemporaryFolder('migace-acceptance-');
    folders.push(folder);
    return folder;
}

/** A copy of the bookshop in a temporary folder. The scenarios never write into examples/. */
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
 * Whether an address that a language server wrote is the address of a file. Two programs write the same file in two
 * ways: on Windows `file:///C:/…` and `file:///c%3A/…`.
 */
export function isFile(uri: string, file: string): boolean {
    return path.relative(fileURLToPath(uri), file) === '';
}

/**
 * An environment with nothing of the computer that could change a result: no MIGACE_ variable,
 * no colours, a home folder and a folder for temporary files of its own.
 */
export function cleanEnvironment(extra: Record<string, string> = {}): Record<string, string> {
    const home = temporaryFolder();
    const temporary = temporaryFolder();
    const kept = Object.fromEntries(Object.entries(process.env).filter(([name]) => ['PATH', 'SYSTEMROOT', 'SystemRoot', 'COMSPEC', 'PATHEXT'].includes(name))) as Record<string, string>;
    return { ...kept, HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData'), XDG_CONFIG_HOME: path.join(home, '.config'), TMPDIR: temporary, TMP: temporary, TEMP: temporary, ...extra };
}

export interface Run {
    code: number | null;
    stdout: string;
    stderr: string;
}

/** Runs the built mig as a program. */
export function mig(args: string[], cwd: string, env: Record<string, string> = cleanEnvironment()): Run {
    const run = spawnSync(process.execPath, [MIG, ...args], { cwd, env, encoding: 'utf8' });
    return { code: run.status, stdout: run.stdout, stderr: run.stderr };
}

/** Starts the built mig and stops it with Ctrl+C once it has started to work. */
export function interrupted(args: string[], cwd: string, env: Record<string, string>, after: number): Promise<number | null> {
    return new Promise(resolve => {
        const child = spawn(process.execPath, [MIG, ...args], { cwd, env, stdio: 'ignore' });
        setTimeout(() => child.kill('SIGINT'), after);
        child.on('exit', code => resolve(code));
    });
}
