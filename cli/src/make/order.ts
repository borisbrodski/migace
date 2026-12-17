import type { TestEntry } from './files.js';
import type { GeneratedPart } from './parts.js';
import { slug } from './sql.js';

/** A snippet that `mig make` writes: its name without the time stamp, and its parts in their order. */
export interface GeneratedSnippet {
    name: string;
    /** The doc line of the snippet; without it, the summaries of its parts. */
    doc?: string;
    parts: GeneratedPart[];
    /** The test data entries, where they are not the ones that follow from the parts: with values of an LLM. */
    entries?: TestEntry[];
}

/**
 * The parts in an order where every part comes after the parts that provide what it needs. What no part provides
 * exists already; what several parts provide, such as the removal of the foreign keys to a table, needs all of them.
 * Otherwise the order of the changes stays.
 */
export function ordered(parts: GeneratedPart[]): GeneratedPart[] {
    const missing = new Map<string, number>();
    parts.flatMap(part => part.provides).forEach(each => missing.set(each, (missing.get(each) ?? 0) + 1));
    const waiting = [...parts];
    const result: GeneratedPart[] = [];
    while (waiting.length > 0) {
        const ready = waiting.findIndex(part => part.requires.every(need => !missing.get(need)));
        // A cycle that no part breaks: the rest stays in the order of the changes.
        const [next] = waiting.splice(ready === -1 ? 0 : ready, 1);
        next.provides.forEach(each => missing.set(each, missing.get(each)! - 1));
        result.push(next);
    }
    return result;
}

/** For each group of parts, the other groups that give what its parts need. */
function needsOf(groups: GeneratedPart[][]): Array<Set<number>> {
    const givers = new Map<string, Set<number>>();
    groups.forEach((parts, index) => parts.flatMap(part => part.provides).forEach(key => givers.set(key, (givers.get(key) ?? new Set()).add(index))));
    return groups.map((parts, index) => new Set(parts.flatMap(part => part.requires).flatMap(need => [...givers.get(need) ?? []]).filter(giver => giver !== index)));
}

/**
 * Snippets in an order where each comes after the snippets that give what its parts need; snippets that need nothing
 * of each other keep their order. Snippets that need each other have no such order: they are returned as a cycle,
 * with every snippet that waits for them.
 */
export function inOrderOfNeeds<T extends { parts: GeneratedPart[] }>(snippets: T[]): { ordered: T[] } | { cycle: T[] } {
    const needs = needsOf(snippets.map(snippet => snippet.parts));
    const waiting = snippets.map((_, index) => index);
    const result: number[] = [];
    while (waiting.length > 0) {
        const ready = waiting.findIndex(index => waiting.every(other => !needs[index].has(other)));
        if (ready === -1) {
            return { cycle: waiting.map(index => snippets[index]) };
        }
        result.push(...waiting.splice(ready, 1));
    }
    return { ordered: result.map(index => snippets[index]) };
}

/**
 * The groups with every ring of groups that need each other joined into one, at the place of its first group. The
 * parts of a joined group stand in the order of `position`.
 */
function withoutRings(groups: Array<{ owner: string, parts: GeneratedPart[] }>, position: Map<GeneratedPart, number>): Array<{ owner: string, parts: GeneratedPart[] }> {
    const needs = needsOf(groups.map(group => group.parts));
    // reaches[i] has every group that group i needs, directly or through others.
    const reaches = needs.map(direct => new Set(direct));
    for (let changed = true; changed;) {
        changed = false;
        for (const reached of reaches) {
            for (const through of [...reached]) {
                for (const further of reaches[through]) {
                    changed = !reached.has(further) || changed;
                    reached.add(further);
                }
            }
        }
    }
    const joined: Array<{ owner: string, parts: GeneratedPart[] }> = [];
    const placeOf = new Map<number, number>();
    groups.forEach((group, index) => {
        const first = groups.findIndex((_, other) => other === index || (reaches[index].has(other) && reaches[other].has(index)));
        if (first === index) {
            placeOf.set(index, joined.push({ owner: group.owner, parts: [...group.parts] }) - 1);
        } else {
            joined[placeOf.get(first)!].parts.push(...group.parts);
        }
    });
    joined.forEach(group => group.parts.sort((a, b) => position.get(a)! - position.get(b)!));
    return joined;
}

/**
 * The snippets of the parts. With a name or `single`, one snippet, named by the author or after the first table.
 * Otherwise one snippet per table, each after the snippets that give what its parts need. Tables that need each
 * other, as with foreign keys in a ring, are one snippet, named after the first of them: the test rows of a table are
 * inserted after its snippet, and only then can a row of each table point to a row of the other.
 *
 * A name that a snippet has already, in `taken` or among the new ones, gets a number: `orders-2`.
 */
export function snippetsOf(parts: GeneratedPart[], options: { single?: boolean, name?: string, taken?: string[] }): GeneratedSnippet[] {
    const sorted = ordered(parts);
    if (sorted.length === 0) {
        return [];
    }
    if (options.name !== undefined) {
        return [{ name: options.name, parts: sorted }];
    }
    const used = new Set(options.taken ?? []);
    const free = (wanted: string) => {
        let name = wanted;
        for (let count = 2; used.has(name); count++) {
            name = `${wanted}-${count}`;
        }
        used.add(name);
        return name;
    };
    if (options.single) {
        return [{ name: free(slug(sorted[0].owner)), parts: sorted }];
    }
    const groups: Array<{ owner: string, parts: GeneratedPart[] }> = [];
    for (const part of sorted) {
        const group = groups.find(each => each.owner === part.owner) ?? groups[groups.push({ owner: part.owner, parts: [] }) - 1];
        group.parts.push(part);
    }
    const inOrder = inOrderOfNeeds(withoutRings(groups, new Map(sorted.map((part, index) => [part, index])))) as { ordered: typeof groups };
    return inOrder.ordered.map(group => ({ name: free(slug(group.owner)), parts: group.parts }));
}
