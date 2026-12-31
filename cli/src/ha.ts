import * as path from 'node:path';
import type { Plan } from '@openbrod/migace-core';
import { haRange, readReleases, RELEASE_ENDING, type ReleaseFile, snippetsUpTo } from '@openbrod/migace-migql';
import { fingerprintOf, writeScript } from '@openbrod/migace-postgresql';
import { UsageError } from './errors.js';
import type { Project } from './project.js';

/** What a project with rolling upgrades says about its releases. */
export interface Ha {
    /** The HA baseline: the oldest release from which a rolling upgrade is proven. Nothing while no release is relevant. */
    baseline?: string;
    /** Every release file of the project. */
    files: ReleaseFile[];
    /** The releases of which an instance can be running when an upgrade starts, each after those it builds on. */
    range: ReleaseFile[];
}

/**
 * The releases of the rolling upgrades of a project; nothing for a project without `ha.enabled`. Nothing is assumed:
 * a release file that does not say whether the release is relevant, wherever it stands, a relevant release without
 * an HA baseline, and an HA baseline that is no relevant release each stop the command. A project at a git revision
 * is history: there nothing stops, and what is not known is left out.
 */
export function haOf(project: Project, history = false): Ha | undefined {
    if (!project.settings.get<boolean>('ha.enabled')) {
        return undefined;
    }
    const files = readReleases(project.releases).files.map(each => each.file);
    const baseline = project.settings.get<string | undefined>('ha.baseline');
    const shown = (release: string) => `${path.basename(project.releases)}/${release}${RELEASE_ENDING}`;
    const set = 'Set it with: mig ha-baseline <release>.';
    const undecided = files.filter(file => file.haRelevant === undefined).map(file => file.release);
    if (undecided.length > 0 && !history) {
        throw new UsageError(undecided.map(release => `${shown(release)} does not say whether instances of the release can be running when the next upgrade starts. `
            + `Set it with: mig release ${release} --ha-relevant, or: mig release ${release} --not-ha-relevant.`).join('\n'));
    }
    if (baseline === undefined) {
        const relevant = files.filter(file => file.haRelevant === true).map(file => file.release);
        if (relevant.length > 0 && !history) {
            throw new UsageError('ha.enabled is true, and ha.baseline is not set: the oldest release from which a rolling upgrade is proven. '
                + `${set} The releases with ha-relevant: true: ${relevant.join(', ')}.`);
        }
        return { files, range: [] };
    }
    const range = haRange(files, baseline);
    if (history) {
        return { baseline, files, range: range.releases.filter(file => file.fingerprint !== undefined) };
    }
    const named = files.find(file => file.release === baseline);
    const where = project.settings.where('ha.baseline');
    if (!named) {
        throw new UsageError(`${where}: ha.baseline names the release ${baseline}, and there is no file ${shown(baseline)}. ${set}`);
    }
    if (named.haRelevant !== true) {
        throw new UsageError(`${where}: ha.baseline names the release ${baseline}, which ${named.haRelevant === false ? 'has ha-relevant: false' : 'does not say ha-relevant'}: `
            + `no instance of it runs when an upgrade starts. ${set}`);
    }
    const without = range.releases.find(file => file.fingerprint === undefined);
    if (without) {
        throw new UsageError(`${shown(without.release)} has no fingerprint, so the script cannot name the release as one from which a rolling upgrade may start. `
            + 'Move the HA baseline behind it: mig ha-baseline <release>.');
    }
    return { baseline, files, range: range.releases };
}

/** The release behind each of these fingerprints. */
export function compatibleNamesOf(ha: Ha): Record<string, string> {
    return Object.fromEntries(ha.range.map(file => [file.fingerprint!, file.release]));
}

/** The fingerprints of the releases from which the phase `start` of the script may run: those of the range, each once. */
export function compatibleOf(ha: Ha): string[] {
    return [...new Set(ha.range.map(file => file.fingerprint!))];
}

/**
 * The plan of the working tree. A release is not compatible with itself: the release file holds the fingerprint of
 * the script that the release ships, and that script was written before the file. So where the script without the
 * fingerprint of a newest release has just that fingerprint, the working tree is at this release, and this is its script.
 */
export function atItsRelease(plan: Plan, ha: Ha): Plan {
    const built = new Set(ha.files.flatMap(file => file.basedOn));
    // Every newest release, also one that is not relevant: it is outside the range and can still be where the working tree is.
    for (const head of ha.files.filter(file => !built.has(file.release) && file.fingerprint !== undefined)) {
        const trial = { ...plan, ha: { ...plan.ha!, compatible: plan.ha!.compatible.filter(each => each !== head.fingerprint) } };
        if (fingerprintOf(writeScript(trial)) === head.fingerprint) {
            return trial;
        }
    }
    return plan;
}

/**
 * The warning for a range with more releases than `ha.max-releases`: the proof makes a walk for each of them.
 * Nothing at the limit and below it.
 */
export function rangeWarning(project: Project, ha: Ha | undefined): string | undefined {
    const limit = project.settings.get<number>('ha.max-releases');
    if (!ha || ha.range.length <= limit) {
        return undefined;
    }
    return `warning: ${ha.range.length} releases can be running when an upgrade starts, more than ha.max-releases, which is ${limit}: ${ha.range.map(file => file.release).join(', ')}. `
        + 'The proof makes a walk for each of them. Move the HA baseline: mig ha-baseline <release>.\n';
}

/** The names of the snippets, of those given, that a database at a release has not run. */
export function notIn(files: ReleaseFile[], release: string, snippets: Array<{ uid: string, name: string }>): string[] {
    const upTo = snippetsUpTo(files, release);
    return snippets.filter(snippet => !upTo.has(snippet.uid)).map(snippet => snippet.name);
}

/**
 * Stops a command that would make a baseline of the dumps with these snippets, when the HA baseline does not have
 * them all: every walk of the proof starts at the baseline of the dumps and goes to a release of the range.
 */
export function notNewerThanHaBaseline(project: Project, snippets: Array<{ uid: string, name: string }>): void {
    const baseline = project.settings.get<boolean>('ha.enabled') ? project.settings.get<string | undefined>('ha.baseline') : undefined;
    if (baseline === undefined) {
        return;
    }
    const beyond = notIn(readReleases(project.releases).files.map(each => each.file), baseline, snippets);
    if (beyond.length > 0) {
        throw new UsageError(`the baseline would be newer than the HA baseline ${baseline}: it has run ${beyond.join(', ')}, which the release ${baseline} does not have. `
            + 'The proof starts every walk at the baseline of the dumps. Move the HA baseline first: mig ha-baseline <release>.');
    }
}

/**
 * The snippets that no rolling upgrade runs: every database of a rolling upgrade is at the HA baseline or later, and
 * has run what that release has. While no release is relevant, no rolling upgrade can start from a release of today;
 * the first one starts at a release that is still to come, which has every snippet that is released now.
 */
export function ranBeforeRolling(ha: Ha): Set<string> {
    return ha.baseline === undefined
        ? new Set(ha.files.flatMap(file => [...file.snippets.keys(), ...file.changed.keys()]))
        : snippetsUpTo(ha.files, ha.baseline);
}
