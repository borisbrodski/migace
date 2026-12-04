import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach } from 'vitest';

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
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'migace-acceptance-'));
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
