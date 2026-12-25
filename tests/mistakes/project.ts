import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Files, Scenario } from './scenario.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const MIG = path.join(ROOT, 'cli/bin/mig.mjs');
const BOOKSHOP = path.join(ROOT, 'examples/bookshop');

/** The releases of the project of a scenario. O and P come before the mistake, R ships it, M knows nothing of it, F repairs it. */
export const RELEASES = { O: '1.3.0', P: '1.4.0', R: '1.5.0', M: '1.6.0' } as const;

/** The migration script of a release as the build wrote it, with its fingerprint file next to it. */
export interface Built {
    release: string;
    script: string;
    fingerprint: string;
}

/** The project of a scenario at its end, and the script of every release on the way. */
export interface Project {
    folder: string;
    O: Built;
    P: Built;
    R: Built;
    M?: Built;
    F: Built;
}

/** What a command of mig printed, and how it ended. */
export interface Said {
    code: number;
    out: string;
    err: string;
}

export function mig(args: string[], cwd: string): Said {
    const run = spawnSync(process.execPath, [MIG, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    return { code: run.status ?? 1, out: run.stdout, err: run.stderr };
}

function must(args: string[], cwd: string): Said {
    const said = mig(args, cwd);
    if (said.code !== 0) {
        throw new Error(`mig ${args.join(' ')} failed in ${cwd} with the exit code ${said.code}:\n${said.err}${said.out}`);
    }
    return said;
}

/** The snippet of the release P: one column more, which breaks nothing. */
const HARMLESS: Files = {
    write: {
        'migrations/20261101-0900-book-language.migql.yaml': [
            'migration: 20261101-0900-book-language', 'uid: 01JM0000000000000000000001', 'doc: A book says in which language it is written.', '',
            'parts:', '  - add-language:', '      do: alter table book add column language varchar(2)', '',
            'testdata:', '  - table: book', '    fill: all', '',
        ].join('\n'),
    },
    change: [{ file: 'schema/101-generated.sql', from: '  stock       integer       not null,\n', to: '  stock       integer       not null,\n  language    varchar(2),\n' }],
};

/** Writes the files of a step and changes the lines that it names. A line that is not there stops the making: the scenario is out of step with the bookshop. */
export function apply(folder: string, files: Files): void {
    for (const [file, text] of Object.entries(files.write)) {
        fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
        fs.writeFileSync(path.join(folder, file), text);
    }
    for (const { file, from, to } of files.change) {
        const text = fs.readFileSync(path.join(folder, file), 'utf8');
        if (!text.includes(from)) {
            throw new Error(`${file} of the project has no text "${from}", which the scenario wants to change.`);
        }
        fs.writeFileSync(path.join(folder, file), text.replace(from, to));
    }
}

/** Builds the script of the project as it is and keeps it, with its fingerprint file, under the name of the release. */
function built(folder: string, release: string): Built {
    must(['compile'], folder);
    const kept = path.join(folder, '..', `script-${release}`);
    fs.mkdirSync(kept, { recursive: true });
    for (const file of ['migration-script-pg.sql', 'migration-script-pg.json']) {
        fs.copyFileSync(path.join(folder, 'build/migace', file), path.join(kept, file));
    }
    const { fingerprint } = JSON.parse(fs.readFileSync(path.join(kept, 'migration-script-pg.json'), 'utf8')) as { fingerprint: string };
    return { release, script: path.join(kept, 'migration-script-pg.sql'), fingerprint };
}

function released(folder: string, release: string, ha: boolean): Built {
    must(['release', release, ...(ha ? ['--ha-relevant'] : [])], folder);
    return built(folder, release);
}

/**
 * The project before the mistake, in `<target>/project`: the bookshop, released as O, and one harmless snippet more,
 * released as P. With `ha`, rolling upgrades are on from before O, and O is the HA baseline.
 */
export function baseProject(target: string, ha: boolean): { folder: string, O: Built, P: Built } {
    const folder = path.join(target, 'project');
    fs.cpSync(BOOKSHOP, folder, { recursive: true });
    if (ha) {
        fs.appendFileSync(path.join(folder, 'migace.yaml'), 'name: bookshop\nha:\n  enabled: true\n  triggers:\n    allowed: [trg_order_item_total]\n');
        // The releases of the bookshop are older than rolling upgrades: no instance of them runs.
        for (const file of fs.readdirSync(path.join(folder, 'releases'))) {
            must(['release', file.replace(/\.yaml$/, ''), '--not-ha-relevant'], folder);
        }
    }
    must(['release', RELEASES.O, ...(ha ? ['--ha-relevant'] : [])], folder);
    if (ha) {
        must(['ha-baseline', RELEASES.O], folder);
    }
    const O = built(folder, RELEASES.O);
    apply(folder, HARMLESS);
    return { folder, O, P: released(folder, RELEASES.P, ha) };
}

/**
 * The project of a scenario, made in `target` from a copy of the base project: the release with the mistake, a
 * release in between where the scenario has one, and the working tree with the repair. `proofOfR` is what `mig test`
 * said at the release with the mistake, which must pass: the team did not see the mistake.
 */
export function scenarioProject(scenario: Scenario, base: { folder: string, O: Built, P: Built }, target: string): Project & { proofOfR: Said } {
    const folder = path.join(target, 'project');
    fs.cpSync(path.dirname(base.folder), target, { recursive: true });
    const copyOf = (kept: Built): Built => ({ ...kept, script: path.join(target, path.relative(path.dirname(base.folder), kept.script)) });
    apply(folder, scenario.mistake);
    const proofOfR = mig(['test'], folder);
    const R = released(folder, RELEASES.R, scenario.ha);
    let M: Built | undefined;
    if (scenario.between) {
        apply(folder, scenario.between);
        M = released(folder, RELEASES.M, scenario.ha);
    }
    apply(folder, scenario.repair);
    return { folder, O: copyOf(base.O), P: copyOf(base.P), R, ...(M ? { M } : {}), F: built(folder, 'repair'), proofOfR };
}
