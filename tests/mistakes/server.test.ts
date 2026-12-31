import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { compare, differencesText } from '@openbrod/migace-core';
import { hasJdk, programArguments, programStarted } from '../../migql/test/server/java-program.js';
import { useServer } from '../../migql/test/server/support.js';
import { missingLine, pageBlocks } from './pages.js';
import { type Base, baseProject, type Built, type Project, scenarioProject } from './project.js';
import { type Expected, type Installation, INSTALLATIONS, type Scenario } from './scenario.js';
import { scenarios } from './scenarios.js';
import { temporaryFolder as newTemporaryFolder } from '../../tools/testing/temporary-folder.js';

/**
 * M7.18: every scenario of `scenarios/`, each installation played on a real PostgreSQL. The project is made with the
 * built mig, and every script is run by the Java runner as a host calls it. What was typed and printed goes into
 * `build/mistakes-report/<scenario>.txt`.
 */

const { connect, model, server } = useServer();
const REPORT = fileURLToPath(new URL('../../build/mistakes-report', import.meta.url));
const folders: string[] = [];
let databases = 0;

afterAll(() => {
    for (const folder of folders) {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});

function temporaryFolder(): string {
    const folder = newTemporaryFolder('migace-mistakes-');
    folders.push(folder);
    return folder;
}

interface Ran {
    code: number;
    /** What the runner printed, the notices of the database first, then its own messages. */
    said: string;
}

/** What a host typed and what it printed, for the report of a scenario. */
class Transcript {
    private readonly file: string;

    constructor(scenario: Scenario) {
        fs.mkdirSync(REPORT, { recursive: true });
        this.file = path.join(REPORT, `${scenario.name}.txt`);
        fs.writeFileSync(this.file, `${scenario.name}: ${scenario.about}\n`);
    }

    installation(name: string): void {
        fs.appendFileSync(this.file, `\n\n== ${name}\n`);
    }

    /** What was typed and printed for one installation, so far. */
    of(installation: string): string {
        return fs.readFileSync(this.file, 'utf8').split(/\n\n== /).find(section => section.startsWith(`${installation}\n`)) ?? '';
    }

    typed(command: string, printed: string): void {
        fs.appendFileSync(this.file, `\n$ ${command}\n${printed.replace(/s1:([0-9a-f]{8})[0-9a-f]{56}/g, 's1:$1…').trimEnd()}\n`);
    }
}

/** Runs the Java runner on a database, with a script of the project and the options of a host. */
async function runner(transcript: Transcript, database: string, script: Built, ...options: string[]): Promise<Ran> {
    const run = await programStarted(programArguments(server().connection(database), database, [...options, script.script]));
    const ran = { code: run.code ?? 1, said: [...run.lines, run.errors.trimEnd()].filter(line => line !== '').join('\n') };
    transcript.typed(`java … org.openbrod.migace.Main --url … --user … ${options.join(' ')} migration-script-pg.sql   # the script of ${script.release}`.replace('  ', ' '), `${ran.said}\n(exit code ${ran.code})`);
    return ran;
}

async function sql(database: string, statements: string[]): Promise<void> {
    const client = await connect(database);
    try {
        for (const statement of statements) {
            await client.query(statement);
        }
    } finally {
        await client.end();
    }
}

async function answers(database: string, query: string): Promise<string[][]> {
    const client = await connect(database);
    try {
        return (await client.query({ text: query, rowMode: 'array' })).rows.map((row: unknown[]) => row.map(value => (value === null ? 'null' : String(value))));
    } finally {
        await client.end();
    }
}

/** A database as a copy of another one, which nobody is connected to. */
async function copyOf(template: string): Promise<string> {
    const name = `mistake_${++databases}`;
    await server().createDatabase(name, template);
    return name;
}

/** The base project with or without rolling upgrades, and a database at each of its two releases. Made once for all scenarios. */
const bases = new Map<boolean, Promise<{ base: Base, atO: string, atP: string }>>();

function baseOf(ha: boolean): Promise<{ base: Base, atO: string, atP: string }> {
    if (!bases.has(ha)) {
        bases.set(ha, (async () => {
            const base = await baseProject(temporaryFolder(), ha);
            const quiet = { installation: () => undefined, typed: () => undefined } as unknown as Transcript;
            const atO = await copyOf('bookshop_1_0_0');
            expect((await runner(quiet, atO, base.O)).code, 'the script of O on the baseline').toBe(0);
            const atP = await copyOf(atO);
            expect((await runner(quiet, atP, base.P)).code, 'the script of P on a database at O').toBe(0);
            return { base, atO, atP };
        })());
    }
    return bases.get(ha)!;
}

/** The project of a scenario, a database that its repair installed, and its transcript: made once for its installations. */
const made = new Map<string, Promise<{ project: Project, installed: string, transcript: Transcript, atO: string, atP: string }>>();

function madeFor(scenario: Scenario) {
    if (!made.has(scenario.name)) {
        made.set(scenario.name, (async () => {
            const { base, atO, atP } = await baseOf(scenario.ha);
            const project = await scenarioProject(scenario, base, temporaryFolder());
            const transcript = new Transcript(scenario);
            const installed = `mistake_${++databases}`;
            await server().createDatabase(installed);
            transcript.installation('a new database');
            expect((await runner(transcript, installed, project.F, '--install')).code, 'the install of the repair').toBe(0);
            return { project, installed, transcript, atO, atP };
        })());
    }
    return made.get(scenario.name)!;
}

/**
 * M7.19-AC-12: the server ends the session of a run, in the middle of a part. The part has begun and waits for the lock
 * that `holder` has; then every other session on the database is ended, as a server does that is restarted or an
 * administrator who clears sessions away.
 */
async function sessionLostAt(database: string, part: string, holder: Awaited<ReturnType<typeof connect>>): Promise<void> {
    const watcher = await connect(database);
    try {
        const began = Date.now();
        // The part has begun when a session of the database waits for a lock: only the run asks for one. What the part
        // writes into the ledger is not seen from here, because the tries of a step are one transaction.
        while ((await watcher.query("select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'")).rowCount === 0) {
            if (Date.now() - began > 60_000) {
                throw new Error(`The run did not reach the part ${part} within a minute.`);
            }
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        // Long enough for the first try to give up: the run has said that it waits, and asks again.
        await new Promise(resolve => setTimeout(resolve, 1500));
        const holderPid = (await holder.query('select pg_backend_pid() as pid')).rows[0].pid as number;
        await watcher.query('select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and pid <> $1', [holderPid]);
    } finally {
        await watcher.end();
    }
}

/**
 * Brings a database to what the installation is before the release with the repair comes. `serving` is the release
 * whose instances run on it: the one before the mistake, or the one with the mistake where its phase finish has begun.
 */
async function installationOf(kind: Installation, scenario: Scenario, project: Project, transcript: Transcript, atO: string, atP: string): Promise<{ database: string, serving: Built }> {
    const { fails } = scenario.mistake;
    if (kind === 'skips') {
        const database = await copyOf(atO);
        await sql(database, scenario.rows);
        return { database, serving: project.O };
    }
    const database = await copyOf(atP);
    if (kind === 'never-there') {
        return { database, serving: project.P };
    }
    if (kind !== 'lucky') {
        await sql(database, scenario.rows);
    }
    // The upgrade to the release with the mistake: its phases one after the other, or one full run.
    const steps = scenario.ha ? [['--phase', 'start'], ['--phase', 'finish']] : [[]];
    // Where the mistake is something that another session holds, that session is there while the release runs.
    const holder = kind !== 'lucky' && scenario.holds.length > 0 ? await connect(database) : undefined;
    await holder?.query(['begin', ...scenario.holds].join('; '));
    let failed: Ran | undefined;
    let serving = project.P;
    for (const step of steps) {
        // From the phase finish on, the instances of the release before do not start any more: those of the release with the mistake serve.
        serving = step.includes('finish') ? project.R : serving;
        const running = runner(transcript, database, project.R, ...scenario.mistake.options, ...step);
        if (scenario.mistake.losesSession && holder !== undefined) {
            await sessionLostAt(database, fails.part, holder);
        }
        const ran = await running;
        if (ran.code !== 0) {
            failed = ran;
            break;
        }
    }
    await holder?.query('rollback');
    await holder?.end();
    if (kind === 'lucky') {
        expect(failed?.said, 'the lucky installation: the release with the mistake runs').toBeUndefined();
        return { database, serving: project.R };
    }
    // The broken installation: the upgrade must fail at the part that the scenario names, with the message that it names.
    expect(failed?.said ?? 'the upgrade ran without a failure', 'the release with the mistake on the rows of the scenario').toContain(`${fails.snippet}, part ${fails.part}: `);
    expect(failed!.said).toContain(fails.message);
    if (kind === 'repaired-by-hand') {
        await sql(database, scenario.byHand);
        transcript.typed(scenario.byHand.map(each => `psql -c "${each}"`).join('\n$ '), '');
        for (const step of steps) {
            expect((await runner(transcript, database, project.R, ...step)).code, 'the script of the release with the mistake, after the repair by hand').toBe(0);
        }
        return { database, serving: project.R };
    }
    return { database, serving };
}

const all = scenarios();

describe.skipIf(!hasJdk).each(all.map(scenario => [scenario.name, scenario] as const))('The scenario %s', (_, scenario) => {
    // M7.18-AC-05, M7.18-AC-06
    test.each(INSTALLATIONS.map(kind => [kind, scenario.installations[kind]] as const))('the installation %s', async (kind, expected) => {
        if ('notPlayed' in expected) {
            expect(expected.notPlayed.length, 'the reason why the installation is not played').toBeGreaterThan(10);
            return;
        }
        const { project, installed, transcript, atO, atP } = await madeFor(scenario);
        transcript.installation(kind);
        const { database, serving } = await installationOf(kind, scenario, project, transcript, atO, atP);
        const wanted: Expected = expected;

        const printed: string[] = [];
        if (scenario.ha) {
            const start = await runner(transcript, database, project.F, '--phase', 'start');
            printed.push(start.said);
            expect(start.code === 0 ? 'runs' : 'refused', `the phase start of the repair:\n${start.said}`).toBe(wanted.start);
            if (start.code === 0) {
                const finish = await runner(transcript, database, project.F, '--phase', 'finish');
                printed.push(finish.said);
                expect(finish.code, `the phase finish of the repair:\n${finish.said}`).toBe(0);
            } else {
                // While the rolling upgrade is refused, the instances that run go on.
                const check = await runner(transcript, database, serving, '--check');
                expect(check.code, `the start check of an instance of ${serving.release}:\n${check.said}`).toBe(0);
                const whole = await runner(transcript, database, project.F);
                printed.push(whole.said);
                expect(whole.code, `the full run of the repair:\n${whole.said}`).toBe(0);
            }
        } else {
            const whole = await runner(transcript, database, project.F);
            printed.push(whole.said);
            expect(whole.code, `the full run of the repair:\n${whole.said}`).toBe(0);
        }
        for (const text of wanted.says) {
            expect(printed.join('\n'), 'what the upgrade to the repair printed').toContain(text);
        }

        // The result is the schema of a database that the repair installed, and the rows are those that the scenario names.
        expect(differencesText(compare(await model(installed), await model(database)))).toBe('');
        for (const { query, gives } of wanted.rows) {
            expect(await answers(database, query), query).toEqual(gives);
        }
        // A second run finds nothing to do.
        const again = await runner(transcript, database, project.F);
        expect(again.code, again.said).toBe(0);

        // M7.31-AC-05: a rollback of the application. The release before the mistake comes up once more and migrates at its
        // start: its script changes nothing here, and the database is still the one of the repair.
        const back = await runner(transcript, database, project.P);
        expect(back.code, `the script of ${project.P.release} on a database at the repair:\n${back.said}`).toBe(1);
        expect(back.said).toContain(`This script is release ${project.P.release} (${project.P.fingerprint}), which is older.`);
        expect(back.said).toContain('MIG-Ace has no way back to an older release. This run changed nothing.');
        expect(differencesText(compare(await model(installed), await model(database)))).toBe('');
        const stillThere = await runner(transcript, database, project.F, '--check');
        expect(stillThere.code, `the start check of the repair after the rollback:\n${stillThere.said}`).toBe(0);
    });

    // M7.18-AC-11: the commands and the messages of the pages of the guide are those of a played installation.
    test.each(pageBlocks().filter(block => block.scenario === scenario.name && (INSTALLATIONS as readonly string[]).includes(block.what)))(
        'prints what the guide shows for the installation $what', async ({ what, text, page }) => {
            const { transcript } = await madeFor(scenario);

            expect(missingLine(text, transcript.of(what)), `${page}:\n${text}\n\nThe transcript of ${what}:\n${transcript.of(what)}`).toBeUndefined();
        });
});

test('there is at least one scenario', () => {
    expect(all.length).toBeGreaterThan(0);
});
