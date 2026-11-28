import { type AstNodeDescription, DefaultScopeComputation, type LangiumDocument } from 'langium';
import type { Part, Snippet } from '../generated/ast.js';
import { isFormerNamesEntry, isUidEntry } from '../generated/ast.js';
import { nameEntry, partsOf, slugOf } from '../model/snippet.js';

/**
 * Makes a snippet known to the other snippets of a project:
 *
 * - its parts as `<slug>.<part>`, for `ran`. The slug is the name without date and time,
 *   so a reference survives a move of the snippet.
 * - its slug and its uid, so that a second snippet with the same one is found.
 * - its former slugs, and the former names of its parts: `ran` finds a part by every combination.
 */
export class MigqlScopeComputation extends DefaultScopeComputation {

    override async collectExportedSymbols(document: LangiumDocument): Promise<AstNodeDescription[]> {
        const snippet = document.parseResult.value as Snippet;
        const name = nameEntry(snippet);
        const slug = slugOf(snippet);
        const uids = snippet.entries.filter(isUidEntry);
        const formerSlugs = snippet.entries.filter(isFormerNamesEntry);
        // In a file that parses only in part, a name can be missing.
        const present = (names: Array<string | undefined>) => names.filter((name): name is string => typeof name === 'string' && name.length > 0);
        const slugs = slug ? [slug, ...present(formerSlugs.flatMap(entry => entry.names))] : [];
        const namesOf = (part: Part) => [part.name, ...present(part.entries.filter(isFormerNamesEntry).flatMap(entry => entry.names))];
        return [
            ...(name && slug ? [this.descriptions.createDescription(name, slug, document)] : []),
            ...uids.filter(uid => present([uid.value]).length > 0).map(uid => this.descriptions.createDescription(uid, uid.value, document)),
            ...formerSlugs.flatMap(entry => present(entry.names).map(former => this.descriptions.createDescription(entry, former, document))),
            ...slugs.flatMap(each => partsOf(snippet).flatMap(part => namesOf(part).map(partName => this.descriptions.createDescription(part, `${each}.${partName}`, document)))),
        ];
    }
}
