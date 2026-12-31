import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { fingerprintOf } from '@openbrod/migace-postgresql';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';
import { scriptWith } from '../script/support.js';
import { hasJdk, programArguments } from './java-program.js';
import { useServer } from './support.js';

const { bookshop, run, rows, server } = useServer();

/*
 * M7.32-AC-24: after a failed run, the same command goes on. Three ask whether something is to do: `status`, the check
 * at the start of an application, and the first query of a runner. With phases the runner said "The database is up to
 * date" behind a run that had failed, while `status` named the part and the check told to run the script. Here each
 * state is made, the three are asked, the cause is repaired, and the command that the messages name is given in each
 * of its ways: it runs the part, and then all three agree that nothing is left.
 */

const BEFORE = { '20261101-0900-book-language': ['parts:', '  - add-language:', '      do: alter table book add column language varchar(2)'] };
/** The part that fails where a book has no stock: a division by zero. */
const FILL = 'update book set shelf = 100 / stock';
const UPGRADE = {
    ...BEFORE,
    '20261201-0900-book-shelf': ['parts:', '  - add-shelf:', '      do: alter table book add column shelf integer',
        '  - fill-shelf:', `      do: ${FILL}`,
        '  - fill-nickname:', '      when: column book.nickname exists', `      do: ${FILL}`,
        '  - fill-again:', `      do: ${FILL}`, '      phase: finish'],
};
const SNIPPET = '20261201-0900-book-shelf';

interface Project {
    database: string;
    /** The folder of a host: the script and its fingerprint file. */
    scriptFile: string;
    /** A folder of the class path with the same two files, as a JAR packs them. */
    packed: string;
    script: string;
}

/** A bookshop at the release before, in which every book has stock, and the files of the upgrade. */
async function project(ha: boolean): Promise<Project> {
    const before = await scriptWith(BEFORE, ha ? { ha: true } : {});
    const script = await scriptWith(UPGRADE, ha ? { ha: true, compatible: [fingerprintOf(before)!] } : {});
    const database = await bookshop();
    await run(database, before);
    await rows(database, 'update book set stock = 3');
    expect(Number((await rows(database, 'select count(*) as books from book'))[0].books)).toBeGreaterThan(0);
    const root = temporaryFolder('migace-failed-');
    const fingerprintFile = `${JSON.stringify({ fingerprint: fingerprintOf(script), script: 'migration-script-pg.sql', 'ledger-prefix': 'mig_',
        ...(ha ? { compatible: [{ fingerprint: fingerprintOf(before) }] } : {}), format: 3 }, undefined, 2)}\n`;
    const packed = path.join(root, 'packed');
    for (const folder of [path.join(root, 'host'), path.join(packed, 'META-INF', 'migace')]) {
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(path.join(folder, 'migration-script-pg.sql'), script);
        fs.writeFileSync(path.join(folder, 'migration-script-pg.json'), fingerprintFile);
    }
    return { database, scriptFile: path.join(root, 'host', 'migration-script-pg.sql'), packed, script };
}

const noStock = (database: string) => rows(database, 'update book set stock = 0 where id = (select min(id) from book)');
const stockAgain = (database: string) => rows(database, 'update book set stock = 3 where stock = 0');

/** The Java runner as a command of a host, in the folder of the script. */
function command(name: string, { database, scriptFile }: Project, ...options: string[]) {
    const args = programArguments(server().connection(database), database, [...options, scriptFile]);
    const main = args.indexOf('org.openbrod.migace.Main');
    const result = spawnSync('java', [...args.slice(0, main + 1), name, ...args.slice(main + 1)], { encoding: 'utf8', cwd: path.dirname(scriptFile) });
    return { code: result.status, said: `${result.stdout}${result.stderr}` };
}

type Phase = 'start' | 'finish' | undefined;
type Way = 'the command of the runner' | 'the packed script, as the library of an application sends it' | 'psql';
const WAYS: Way[] = ['the command of the runner', 'the packed script, as the library of an application sends it', 'psql'];

/** The same step once more, in one of the ways in which a host or an application gives it. */
function again(way: Way, phase: Phase, given: Project): { code: number | null, said: string } {
    if (way === 'the command of the runner') {
        return command(phase ?? 'migrate', given, '--yes');
    }
    if (way === 'psql') {
        const connection = server().connection(given.database);
        const parameters: Record<string, string> = { schema: 'public', ...(phase ? { phase } : {}) };
        const names = Object.keys(parameters);
        const result = spawnSync(path.join(server().installation.bin, process.platform === 'win32' ? 'psql.exe' : 'psql'),
            ['-X', '-q', '-o', os.devNull, '-h', connection.host, '-p', String(connection.port), '-U', connection.user, '-d', given.database, '-f', given.scriptFile],
            { encoding: 'utf8', env: { ...process.env, PGOPTIONS: [`-c migace.parameters=${names.join(',')}`, ...names.map(name => `-c migace.${name}=${parameters[name]}`)].join(' ') } });
        return { code: result.status, said: result.stderr };
    }
    const args = programArguments(server().connection(given.database), given.database, ['--packed', ...(phase ? ['--phase', phase] : [])]);
    args[1] = `${args[1]}${path.delimiter}${given.packed}`;
    const result = spawnSync('java', args, { encoding: 'utf8' });
    return { code: result.status, said: `${result.stdout}${result.stderr}` };
}

interface State {
    name: string;
    ha: boolean;
    /** The part at which the run failed, and the phase of the step that failed. */
    part: string;
    phase: Phase;
    /**
     * Set where the check lets an application start although the run failed: after a phase finish that failed, the
     * schema of the new version is whole, and its instances serve. What is left is said by `status`.
     */
    theCheckPasses?: true;
    /** Brings the database of a project into the state: the last run failed at the part. */
    make(given: Project): Promise<{ code: number | null, said: string }>;
}

const STATES: State[] = [
    {
        name: 'without phases, a run that failed', ha: false, part: 'fill-shelf', phase: undefined,
        make: async given => { await noStock(given.database); return command('migrate', given, '--yes'); },
    },
    {
        name: 'with phases, a run without a phase that failed', ha: true, part: 'fill-shelf', phase: undefined,
        make: async given => { await noStock(given.database); return command('migrate', given, '--yes'); },
    },
    {
        name: 'with phases, a phase start that failed', ha: true, part: 'fill-shelf', phase: 'start',
        make: async given => { await noStock(given.database); return command('start', given, '--yes'); },
    },
    {
        name: 'with phases, a phase finish that failed', ha: true, part: 'fill-again', phase: 'finish', theCheckPasses: true,
        make: async given => {
            expect(command('start', given, '--yes').code).toBe(0);
            await noStock(given.database);
            return command('finish', given, '--yes');
        },
    },
    {
        name: 'with phases, a database that is finished, and a part that --decide-again reached and that failed', ha: true, part: 'fill-nickname', phase: undefined,
        make: async given => {
            expect(command('migrate', given, '--yes').code).toBe(0);
            // The condition of the part that was left out becomes true, and a row is in its way.
            await rows(given.database, 'alter table book add column nickname text');
            await noStock(given.database);
            return command('migrate', given, '--yes', '--decide-again');
        },
    },
];

const lastTry = async (database: string, part: string) => (await rows(database, 'select state from mig_part_run where part = $1 order by id desc limit 1'.replace('$1', `'${part}'`)))[0]?.state;

describe.skipIf(!hasJdk).each(STATES)('After $name', state => {
    test.each(WAYS)('status says that something is to do, and the check where the application cannot start; the same step by %s does it', async way => {
        const given = await project(state.ha);
        const label = `${SNIPPET}, part ${state.part}`;

        const failed = await state.make(given);

        expect(failed.code, failed.said).not.toBe(0);
        expect(failed.said).toContain('division by zero');
        expect(await lastTry(given.database, state.part)).toBe('failed');
        // The three that ask. `status` names the part, and the check does not let an application start.
        const status = command('status', given);
        expect(status.said).toContain(label);
        expect(status.said).toMatch(/failed/);
        const check = command('check', given);
        if (state.theCheckPasses) {
            expect(check.code, check.said).toBe(0);
        } else {
            expect(check.code, check.said).not.toBe(0);
            expect(check.said).toMatch(/failed/);
        }

        // The cause is repaired, and the same step is given once more.
        await stockAgain(given.database);
        const second = again(way, state.phase, given);

        // The runner sent the script, and the part ran: a runner that says "up to date" here sends nothing.
        expect(second.code, second.said).toBe(0);
        expect(second.said).not.toContain('The database is up to date');
        expect(await lastTry(given.database, state.part)).toBe('done');
        expect(await rows(given.database, 'select count(*)::integer as empty from book where shelf is null')).toEqual([{ empty: 0 }]);
        // And now the three agree: the check passes, and no command has a part of this step left.
        const passes = command('check', given);
        expect(passes.code, passes.said).toBe(0);
        const once = again(way, state.phase, given);
        expect(once.code, once.said).toBe(0);
        expect(await rows(given.database, `select count(*)::integer as tries from mig_part_run where part = '${state.part}' and state = 'done'`)).toEqual([{ tries: 1 }]);
    }, 240_000);
});
