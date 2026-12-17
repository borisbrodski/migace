import { ADMINISTRATOR_TEXTS } from '@migace/migql';
import { type GeneratedSnippet, ordered } from './order.js';
import type { GeneratedPart } from './parts.js';

/** M6.2: an LLM groups the parts into snippets, names them, and describes them for administrators. It never sees a value. */

export const NAMING_SYSTEM = 'You name and describe the parts of a database migration. The descriptions are read by administrators who run the migration script on a production database. ' +
    'They did not write the change. From the description alone they must judge what the part changes, which lock it takes and for how long, whether data is at risk, ' +
    'and what to look at when it fails. Plain sentences, no marketing, nothing that the facts do not say, at most three sentences for a part. ' +
    'Name the tables, columns and constraints in every description. Parts that belong to one change of the application go into one snippet; ' +
    'split only changes that are independent of each other. ' +
    'You answer with one JSON object and nothing else.';

export interface NamingOptions {
    /** The names of the snippets that exist, without date and time. */
    taken: string[];
    single?: boolean;
    name?: string;
    /** The context of the schema, before the parts. */
    context?: string;
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_DOC = 600;

/** The parts in the order in which they run, each with its id: p1, p2, … */
function withIds(parts: GeneratedPart[]): Array<{ id: string, part: GeneratedPart }> {
    return ordered(parts).map((part, index) => ({ id: `p${index + 1}`, part }));
}

/** The ids of the parts that provide what a part needs. */
function after(part: GeneratedPart, all: Array<{ id: string, part: GeneratedPart }>): string[] {
    return all.filter(other => other.part !== part && other.part.provides.some(each => part.requires.includes(each))).map(other => other.id);
}

/**
 * The question: for every part its kind, table, objects, the parts it comes after, and the text for administrators of its
 * construct. Never a statement, a value or a doc of MIG-Ace, which may hold one.
 */
export function namingQuestion(parts: GeneratedPart[], options: NamingOptions): string {
    const all = withIds(parts);
    return [
        ...(options.context ? [options.context, ''] : []),
        'The parts of a migration, in the order in which they run. Group them into snippets, name the snippets and the parts, and describe them.',
        '',
        ...all.flatMap(({ id, part }) => [
            `${id}: ${part.kind}`,
            `  table: ${part.owner}`,
            `  objects: ${part.objects.join(', ')}`,
            `  comes after: ${after(part, all).join(', ') || 'none'}`,
            ...(part.construct ? [`  what PostgreSQL does: ${ADMINISTRATOR_TEXTS[part.construct]}`] : []),
        ]),
        '',
        ...(options.taken.length > 0 ? [`Names that snippets have already: ${options.taken.join(', ')}.`, ''] : []),
        ...(options.single || options.name !== undefined ? [`Put all parts into one snippet.${options.name !== undefined ? ` Its name is ${options.name}.` : ''}`, ''] : []),
        'Answer with one JSON object and nothing else:',
        '{"snippets": [{"name": "<snippet name>", "doc": "<one line on what the snippet changes>", "parts": [{"id": "p1", "name": "<part name>", "doc": "<the description of the part>"}]}]}',
        'Every part id appears exactly once. A name is a slug: lower-case letters and digits, words separated by single dashes. ' +
            'Two snippets, or two parts of one snippet, never have the same name.',
    ].join('\n');
}

interface AnswerSnippet { name: string, doc: string, parts: Array<{ id: string, name: string, doc: string }> }

/** The first text from a `{` to its `}` that is a JSON object, whatever stands around it. */
function firstObject(text: string): Record<string, unknown> | undefined {
    for (let start = text.indexOf('{'); start >= 0; start = text.indexOf('{', start + 1)) {
        for (let end = text.indexOf('}', start); end >= 0; end = text.indexOf('}', end + 1)) {
            try {
                const value = JSON.parse(text.slice(start, end + 1)) as unknown;
                if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
                    return value as Record<string, unknown>;
                }
            } catch {
                // Not yet the end of the object.
            }
        }
    }
    return undefined;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** The snippets of the answer as plain values; nothing when it has no list of snippets. */
function snippetsOfAnswer(object: Record<string, unknown>): AnswerSnippet[] | undefined {
    if (!Array.isArray(object.snippets)) {
        return undefined;
    }
    return object.snippets.map((each: unknown) => {
        const snippet = (typeof each === 'object' && each !== null ? each : {}) as Record<string, unknown>;
        const parts = Array.isArray(snippet.parts) ? snippet.parts as unknown[] : [];
        return {
            name: text(snippet.name),
            doc: text(snippet.doc).trim(),
            parts: parts.map(part => {
                const entry = (typeof part === 'object' && part !== null ? part : {}) as Record<string, unknown>;
                return { id: text(entry.id), name: text(entry.name), doc: text(entry.doc).trim() };
            }),
        };
    });
}

/** Why the answer cannot be used, or nothing. */
function wrongness(snippets: AnswerSnippet[], ids: Set<string>, options: NamingOptions): string | undefined {
    const one = options.single || options.name !== undefined;
    if (one && snippets.length !== 1) {
        return `the answer has ${snippets.length} snippets; one was asked for`;
    }
    const seen = new Set<string>();
    for (const part of snippets.flatMap(snippet => snippet.parts)) {
        if (!ids.has(part.id)) {
            return `there is no part ${part.id}`;
        }
        if (seen.has(part.id)) {
            return `the part ${part.id} is in more than one place`;
        }
        seen.add(part.id);
    }
    const missing = [...ids].find(id => !seen.has(id));
    if (missing) {
        return `the part ${missing} is in no snippet`;
    }
    const names = new Set<string>();
    for (const snippet of snippets) {
        if (!one && !SLUG.test(snippet.name)) {
            return `the snippet name "${snippet.name}" is not a slug`;
        }
        if (names.has(snippet.name)) {
            return `two snippets are named ${snippet.name}`;
        }
        names.add(snippet.name);
        if (!one && options.taken.includes(snippet.name)) {
            return `a snippet is named ${snippet.name} already`;
        }
        if (snippet.doc === '') {
            return `the snippet ${snippet.name} has no doc`;
        }
        const partNames = new Set<string>();
        for (const part of snippet.parts) {
            if (!SLUG.test(part.name)) {
                return `the part name "${part.name}" is not a slug`;
            }
            if (partNames.has(part.name)) {
                return `two parts of the snippet ${snippet.name} are named ${part.name}`;
            }
            partNames.add(part.name);
        }
    }
    return undefined;
}

/**
 * The snippets of an answer: the parts with the names and docs of the LLM, in the order of M6.1 inside a snippet, the
 * snippets ordered by what their parts need. A doc that is empty or too long is replaced by the doc of MIG-Ace, with a
 * warning. Anything else that is wrong makes the whole answer wrong.
 */
export function namedSnippets(answer: string, parts: GeneratedPart[], options: NamingOptions): { snippets: GeneratedSnippet[], warnings: string[] } | { wrong: string } {
    const object = firstObject(answer);
    if (!object) {
        return { wrong: 'the answer has no JSON object' };
    }
    const given = snippetsOfAnswer(object);
    if (!given) {
        return { wrong: 'the answer has no list of snippets' };
    }
    const all = withIds(parts);
    const wrong = wrongness(given, new Set(all.map(each => each.id)), options);
    if (wrong) {
        return { wrong };
    }
    const warnings: string[] = [];
    const position = new Map(all.map(({ id }, index) => [id, index]));
    const snippets = given.map(snippet => ({
        name: options.name ?? snippet.name,
        doc: snippet.doc,
        parts: [...snippet.parts].sort((a, b) => position.get(a.id)! - position.get(b.id)!).map(entry => {
            const part = all[position.get(entry.id)!].part;
            if (entry.doc === '' || entry.doc.length > MAX_DOC) {
                warnings.push(entry.doc === '' ? `the LLM gave part ${entry.name} an empty description; the one of MIG-Ace is used`
                    : `the LLM gave part ${entry.name} a description of ${entry.doc.length} characters, more than ${MAX_DOC}; the one of MIG-Ace is used`);
                return { ...part, name: entry.name };
            }
            return { ...part, name: entry.name, doc: entry.doc };
        }),
    }));
    const sorted = bySnippetNeeds(snippets);
    return 'wrong' in sorted ? sorted : { snippets: sorted.snippets, warnings };
}

/** The snippets in an order where each comes after the snippets whose parts provide what its parts need. */
function bySnippetNeeds(snippets: GeneratedSnippet[]): { snippets: GeneratedSnippet[] } | { wrong: string } {
    const needs = (a: GeneratedSnippet, b: GeneratedSnippet) => a !== b && a.parts.some(part => part.requires.some(need => b.parts.some(other => other.provides.includes(need))));
    for (const a of snippets) {
        const b = snippets.find(other => needs(a, other) && needs(other, a));
        if (b) {
            const [first, second] = [a.name, b.name].sort();
            return { wrong: `the snippets ${first} and ${second} need each other` };
        }
    }
    // Snippets that need nothing of each other keep the order of the answer.
    const waiting = [...snippets];
    const result: GeneratedSnippet[] = [];
    while (waiting.length > 0) {
        const ready = waiting.findIndex(snippet => waiting.every(other => !needs(snippet, other)));
        if (ready === -1) {
            return { wrong: `the snippets ${waiting.map(snippet => snippet.name).join(', ')} need each other` };
        }
        result.push(...waiting.splice(ready, 1));
    }
    return { snippets: result };
}
