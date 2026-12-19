import type { Database } from '@migace/core';
import { type Ledger, loadProject, readReleases, signText, type UnsettledSign, unsettledSigns } from '@migace/migql';
import type { Project } from './project.js';

/** The option that confirms a baseline that is not at a settled state. Its name is provisional. */
export const ACCEPT_UNSETTLED = {
    name: 'accept-unsettled',
    description: 'Goes on although the baseline is not at a settled state: a repair or a change of what it has run is still to come.',
};

/** What the ledger in a database records: its snippets, and for every part the last record. */
export async function ledgerOf(database: Database, schema: string, prefix: string): Promise<Ledger> {
    const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;
    const table = (name: string) => `${quoted(schema)}.${quoted(`${prefix}${name}`)}`;
    const snippets = await database.query(`select uid, name, state from ${table('snippet')} order by name`);
    const parts = await database.query(`select distinct on (snippet_uid, part) snippet_uid, snippet_name, part, state, step, steps from ${table('part_run')} `
        + 'order by snippet_uid, part, id desc');
    return {
        snippets: snippets.map(row => ({ uid: String(row.uid), name: String(row.name), state: String(row.state) })),
        parts: parts.map(row => ({ uid: String(row.snippet_uid), snippet: String(row.snippet_name), part: String(row.part), state: String(row.state), step: Number(row.step), steps: Number(row.steps) }))
            .sort((a, b) => (a.snippet < b.snippet ? -1 : a.snippet > b.snippet ? 1 : a.part < b.part ? -1 : a.part > b.part ? 1 : 0)),
    };
}

/**
 * The signs that a baseline with the ledger of this database is not at a settled state, seen from the working tree:
 * its snippets, with those that came after the baseline, and its release files.
 */
export async function signsOf(project: Project, database: Database): Promise<UnsettledSign[]> {
    const loaded = await loadProject(project.folder('migrations'), { releases: project.releases, archive: project.archive });
    const ledger = await ledgerOf(database, project.settings.get('postgresql.schema'), project.settings.get('ledger.prefix'));
    return unsettledSigns(loaded.snippets, readReleases(project.releases).files.map(each => each.file), ledger);
}

/** The signs as a note, for a command that goes on. */
export function unsettledNote(baseline: string, signs: UnsettledSign[]): string[] {
    return signs.length === 0 ? [] : [`note: the baseline ${baseline} is not at a settled state:`, ...signs.map(sign => `  ${signText(sign)}`), ''];
}

/** The signs as the message of a command that stops. */
export function unsettledStop(baseline: string, signs: UnsettledSign[]): string {
    return [
        `The baseline ${baseline} is not at a settled state:`,
        ...signs.map(sign => `  ${signText(sign)}`),
        `A baseline should be a settled state, with its corrections behind it. Choose an older or a later revision for it, or confirm with --${ACCEPT_UNSETTLED.name}.`,
        '',
    ].join('\n');
}
