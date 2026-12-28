import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll } from 'vitest';
import { temporaryFolder } from '../../tools/testing/temporary-folder.js';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/** The staging folder, which "npm run stage" fills. The samples take MIG-Ace from nowhere else. */
export const STAGING = path.join(ROOT, 'build', 'staging');
export const VERSION = fs.readFileSync(path.join(ROOT, 'version.txt'), 'utf8').trim();
/** The version of the Maven artifacts: between two releases a snapshot. */
export const MAVEN_VERSION = VERSION.replace(/-dev$/, '-SNAPSHOT');

const WINDOWS = process.platform === 'win32';

/** The folders of the copies that a test file made. A built sample is about 70 MB, so none stays behind. */
const copies: string[] = [];

/** Removes the copies when the tests of the file have ended and its applications are stopped. A folder that cannot be removed fails no test. */
afterAll(() => {
    for (const folder of copies.splice(0)) {
        try {
            fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
        } catch {
            // A process of the sample may still hold a file on Windows: the folder stays for the cleaning of the system.
        }
    }
});
const LEFT_OUT = new Set(['build', '.gradle', 'first-state', 'out', 'lib', 'node_modules']);

/**
 * A copy of a sample in a folder outside the repository, as a stranger has it: nothing of MIG-Ace is near it.
 * `change` gets the folder of the copy before anything is built.
 */
export function sampleCopy(name: string, change: (folder: string) => void = () => undefined): string {
    const outside = temporaryFolder('migace-sample-');
    copies.push(outside);
    const folder = path.join(outside, name);
    fs.cpSync(path.join(ROOT, 'samples', name), folder, { recursive: true, filter: source => !LEFT_OUT.has(path.basename(source)) });
    change(folder);
    return folder;
}

/** Puts the files of the first state of a sample over a copy of it, and takes the snippets away that came later. */
export function firstState(name: string): (folder: string) => void {
    return folder => {
        fs.cpSync(path.join(ROOT, 'samples', name, 'first-state', 'src'), path.join(folder, 'src'), { recursive: true });
        const migrations = path.join(folder, 'src/main/migace/migrations');
        fs.readdirSync(migrations).forEach(file => fs.rmSync(path.join(migrations, file)));
    };
}

/** Runs Gradle in a sample with its own wrapper. MIG-Ace comes from the staging folder, by coordinates and version. */
export function gradle(folder: string, ...tasks: string[]): { code: number | null, output: string } {
    const result = spawnSync(WINDOWS ? 'gradlew.bat' : './gradlew',
        ['--console=plain', `-PmigaceVersion=${MAVEN_VERSION}`, `-PmigaceStaging=${STAGING}`, ...tasks],
        { cwd: folder, encoding: 'utf8', shell: WINDOWS, maxBuffer: 64 * 1024 * 1024 });
    return { code: result.status, output: `${result.stdout}${result.stderr}` };
}

/** The names of the entries of a JAR. */
export function entriesOf(jar: string): string[] {
    const listed = spawnSync('jar', ['tf', jar], { encoding: 'utf8', shell: WINDOWS, maxBuffer: 64 * 1024 * 1024 });
    if (listed.status !== 0) {
        throw new Error(`jar tf ${jar} failed: ${listed.stderr}`);
    }
    return listed.stdout.split(/\r?\n/).filter(line => line.length > 0);
}

/** The JAR of the Spring Boot application that a build of the sample made. */
export function applicationJar(folder: string): string {
    const libs = path.join(folder, 'build', 'libs');
    const jar = fs.readdirSync(libs).find(name => /^spring-boot-bookshop-[\d.]+\.jar$/.test(name));
    if (jar === undefined) {
        throw new Error(`No application JAR in ${libs}: ${fs.readdirSync(libs).join(', ')}`);
    }
    return path.join(libs, jar);
}

/** A port that is free now. */
export function freePort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const { port } = server.address() as net.AddressInfo;
            server.close(() => resolve(port));
        });
    });
}

export interface Started {
    /** The address of the application, without a slash at its end. */
    address: string;
    /** What the application has written so far. */
    log: () => string;
    /** Stops the application with the signal TERM, and gives the code with which it ended. */
    stop: () => Promise<number | null>;
}

/** Where a database of the tests is. */
export interface DatabaseAddress { host: string, port: number, user: string, database: string }

function java(jar: string, database: DatabaseAddress, args: string[]): { child: ChildProcess, log: () => string, ended: Promise<number | null> } {
    const child = spawn('java', ['-Xmx384m', '-jar', jar, ...args], {
        env: { ...process.env, BOOKSHOP_DB_URL: `jdbc:postgresql://${database.host}:${database.port}/${database.database}`, BOOKSHOP_DB_USER: database.user },
    });
    let written = '';
    child.stdout.on('data', (data: Buffer) => { written += data.toString('utf8'); });
    child.stderr.on('data', (data: Buffer) => { written += data.toString('utf8'); });
    const ended = new Promise<number | null>(resolve => child.on('close', code => resolve(code)));
    return { child, log: () => written, ended };
}

/** Starts the application and waits until it answers. An application that ends instead is an error with its log. */
export async function startApplication(jar: string, database: DatabaseAddress, ...args: string[]): Promise<Started> {
    const port = await freePort();
    const { child, log, ended } = java(jar, database, [`--server.port=${port}`, ...args]);
    let over = false;
    void ended.then(() => { over = true; });
    const until = Date.now() + 180_000;
    while (!log().includes('Started BookshopApplication')) {
        if (over || Date.now() > until) {
            child.kill();
            throw new Error(`The application did not start:\n${log()}`);
        }
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    return {
        address: `http://127.0.0.1:${port}`,
        log,
        stop: async () => {
            // The signal TERM, with which a cluster stops a pod too.
            child.kill();
            return ended;
        },
    };
}

/** Runs the application until it ends by itself, as one that refuses to start does. Returns its exit code and its log. */
export async function runApplication(jar: string, database: DatabaseAddress, ...args: string[]): Promise<{ code: number | null, log: string }> {
    const port = await freePort();
    const { child, log, ended } = java(jar, database, [`--server.port=${port}`, ...args]);
    const timer = setTimeout(() => child.kill(), 180_000);
    const code = await ended;
    clearTimeout(timer);
    return { code, log: log() };
}
