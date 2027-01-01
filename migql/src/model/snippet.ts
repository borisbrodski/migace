import type { NameEntry, Part, Snippet } from '../generated/ast.js';
import { isNameEntry, isPartsEntry, isPhaseEntry } from '../generated/ast.js';

/** The entry that names the snippet: `migration:` or `repair:`. */
export function nameEntry(snippet: Snippet): NameEntry | undefined {
    return snippet.entries.find(isNameEntry);
}

/** The parts of a snippet in the order in which they run. */
export function partsOf(snippet: Snippet): Part[] {
    return snippet.entries.filter(isPartsEntry).flatMap(entry => entry.parts);
}

/** The name of a snippet without its date and time. Other snippets refer to it by this name. */
export function slugOf(snippet: Snippet): string | undefined {
    // While somebody types, the entry is there before its name: the parser mends the tree and leaves the name out.
    const name = nameEntry(snippet)?.name as string | undefined;
    return name?.replace(/^\d{8}-\d{4}-/, '');
}

const ARCHIVED = new WeakSet<Snippet>();

/**
 * Marks a snippet as archived: its file is in the archive folder, so it is no longer in the script. Every database
 * that the project supports has run it.
 */
export function markArchived(snippet: Snippet): void {
    ARCHIVED.add(snippet);
}

export function isArchived(snippet: Snippet | undefined): boolean {
    return snippet !== undefined && ARCHIVED.has(snippet);
}

/** The phase of a part: `finish` when the part says so, and `start` otherwise. */
export function phaseOf(part: Part): 'start' | 'finish' {
    return part.entries.find(isPhaseEntry)?.phase === 'finish' ? 'finish' : 'start';
}

/** What `mig compile` says about a snippet without a uid. An editor offers to write one for this finding. */
export const SNIPPET_WITHOUT_UID = 'the snippet has no uid. Every snippet needs one; the ledger knows a snippet by it.';
