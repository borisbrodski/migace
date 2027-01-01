import * as fs from 'node:fs';
import * as path from 'node:path';
import type { DatabaseProvider } from '@openbrod/migace-core';
import { UsageError } from './errors.js';
import type { Invocation, Option } from './command.js';
import { schemasWarning } from './schemas.js';
import { NATIVE_STRINGS, readSettings, type Settings, TIME_ZONE } from './settings.js';
import { version } from './version.js';

/** The options of every command that works on a project. */
export const PROJECT_OPTIONS: Option[] = [
    { name: 'project', value: 'folder', description: 'The project folder, with migace.yaml. Default: this folder or the nearest one above it.' },
    { name: 'color', value: 'when', description: 'Colours in the output: auto, always or never. Default: auto, colours on a terminal without NO_COLOR.' },
];

/** The project of a command: its settings, and the PostgreSQL in which the tool proves it. */
export interface Project {
    settings: Settings;
    engine: { text: string, majorVersion: number };
    /** The lowest major version of PostgreSQL in production: the setting, or the version of the engine. */
    version: number;
    /** Whether output may have colours. */
    color: boolean;
    /** The folder of the release files, as an absolute path. A project without a release has none. */
    releases: string;
    /** The folder of the archived snippets, as an absolute path. A project that never archived has none. */
    archive: string;
    /** A folder of a setting, as an absolute path. A command that needs it fails when it does not exist. */
    folder(name: 'schema' | 'migrations' | 'baselines'): string;
}

/**
 * What the settings of a project say to everything that compiles its snippets: a command that builds the script, the
 * plan of a release for the proof, and the parts of a snippet for an editor. One place, so that none of them misses a setting.
 */
export function compileOptionsOf(project: Project): { ledgerPrefix: string, postgresqlVersion: number, ha: boolean, nativeStrings: 'on' | 'off', timeZone: string } {
    return {
        ledgerPrefix: project.settings.get('ledger.prefix'), postgresqlVersion: project.version, ha: project.settings.get<boolean>('ha.enabled'),
        nativeStrings: project.settings.get(NATIVE_STRINGS),
        timeZone: project.settings.get<string>(TIME_ZONE),
    };
}

/**
 * `more` names the options of the command that give a machine setting: the option, and the setting it gives. Every
 * command warns about schemas of another version of MIG-Ace; the command that writes them leaves that out with `schemas`.
 */
export async function projectOf(invocation: Invocation, databases: DatabaseProvider, more: Record<string, string> = {}, schemas: 'warn' | 'quiet' = 'warn'): Promise<Project> {
    const { environment, options } = invocation;
    const given = new Map<string, string>();
    for (const [option, setting] of Object.entries({ color: 'color', ...more })) {
        if (typeof options.get(option) === 'string') {
            given.set(setting, options.get(option) as string);
        }
    }
    const engine = await databases.describe();
    const settings = readSettings(environment, options.get('project') as string | undefined, given, { 'postgresql.version': engine.majorVersion });
    const production = settings.get<number>('postgresql.version');
    if (production !== engine.majorVersion) {
        environment.stderr.write(`warning: production runs PostgreSQL ${production}; MIG-Ace proves on ${engine.text}\n`);
    }
    const stale = schemas === 'warn' ? schemasWarning(settings.folder, version()) : undefined;
    if (stale !== undefined) {
        environment.stderr.write(`warning: ${stale}\n`);
    }
    const color = settings.get<string>('color');
    return {
        settings,
        engine,
        version: production,
        releases: path.join(settings.folder, settings.get<string>('releases')),
        archive: path.join(settings.folder, settings.get<string>('archive')),
        color: color === 'always' || (color === 'auto' && environment.stdout.isTTY && environment.env.NO_COLOR === undefined),
        folder(name) {
            const folder = path.join(settings.folder, settings.get<string>(name));
            if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) {
                const where = settings.where(name);
                // A project can start with its schema alone: then the folder of the snippets is there and empty.
                const advice = name === 'migrations' ? ' Create it: a project without a snippet has an empty folder.' : '';
                throw new UsageError(`${where === 'default' ? '' : `${where}: `}the folder ${settings.get<string>(name)}/ of the setting ${name} does not exist.${advice}`);
            }
            return folder;
        },
    };
}
