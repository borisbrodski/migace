import type { GeneratedPart } from './parts.js';
import { slug } from './sql.js';

/** A snippet that `mig make` writes: its name without the time stamp, and its parts in their order. */
export interface GeneratedSnippet {
    name: string;
    /** The doc line of the snippet; without it, the summaries of its parts. */
    doc?: string;
    parts: GeneratedPart[];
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

/**
 * The snippets of the parts. With a name or `single`, one snippet, named by the author or after the first table.
 * Otherwise one snippet per table, in the order of what they need. A part joins the latest snippet of its table when
 * that snippet, or one before it, provides all it needs; otherwise it starts a new snippet of its table, `orders-2`.
 */
export function snippetsOf(parts: GeneratedPart[], options: { single?: boolean, name?: string }): GeneratedSnippet[] {
    const sorted = ordered(parts);
    if (options.name !== undefined || options.single) {
        return sorted.length === 0 ? [] : [{ name: options.name ?? slug(sorted[0].owner), parts: sorted }];
    }
    const provided = new Set(parts.flatMap(part => part.provides));
    const snippets: Array<GeneratedSnippet & { owner: string }> = [];
    const providedBy = new Map<string, number>();
    const latestOf = new Map<string, number>();
    for (const part of sorted) {
        const latest = latestOf.get(part.owner);
        const fits = latest !== undefined && part.requires.every(need => !provided.has(need) || (providedBy.get(need) ?? Infinity) <= latest);
        const index = fits ? latest : snippets.push({ owner: part.owner, name: '', parts: [] }) - 1;
        latestOf.set(part.owner, index);
        snippets[index].parts.push(part);
        part.provides.forEach(each => providedBy.set(each, index));
    }
    const used = new Map<string, number>();
    return snippets.map(snippet => {
        const count = (used.get(snippet.owner) ?? 0) + 1;
        used.set(snippet.owner, count);
        return { name: count === 1 ? slug(snippet.owner) : `${slug(snippet.owner)}-${count}`, parts: snippet.parts };
    });
}
