import { randomBytes } from 'node:crypto';
import type { GeneratedSnippet } from './order.js';
import type { GeneratedPart, PartBody } from './parts.js';

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

/** A time stamp of a snippet, `YYYYMMDD-HHMM`, in local time. */
function stampOf(time: Date): string {
    return `${time.getFullYear()}${pad(time.getMonth() + 1)}${pad(time.getDate())}-${pad(time.getHours())}${pad(time.getMinutes())}`;
}

function timeOf(stamp: string): Date {
    const [, year, month, day, hour, minute] = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)$/.exec(stamp)!.map(Number);
    return new Date(year, month - 1, day, hour, minute);
}

/**
 * The time stamps of `count` new snippets: now, or one minute after the latest snippet that exists when now is not later,
 * and one minute apart.
 */
export function stampsFor(now: Date, existing: string[], count: number): string[] {
    const latest = [...existing].sort().at(-1);
    const minute = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes());
    const first = latest !== undefined && stampOf(minute) <= latest ? new Date(timeOf(latest).getTime() + 60_000) : minute;
    return Array.from({ length: count }, (_, index) => stampOf(new Date(first.getTime() + index * 60_000)));
}

export const fileName = (stamp: string, name: string) => `${stamp}-${name}.migql.yaml`;

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A ULID: 48 bits of the time in milliseconds, then 80 random bits, in Crockford's base 32. */
export function newUid(now = Date.now(), random: (size: number) => Uint8Array = randomBytes): string {
    let time = '';
    for (let rest = now, index = 0; index < 10; index++, rest = Math.floor(rest / 32)) {
        time = CROCKFORD[rest % 32] + time;
    }
    const bits = [...random(10)].map(byte => byte.toString(2).padStart(8, '0')).join('');
    return time + Array.from({ length: 16 }, (_, index) => CROCKFORD[parseInt(bits.slice(index * 5, index * 5 + 5), 2)]).join('');
}

/** A value stays on the line of its key when YAML and MigQL read it the same there. */
function fitsOnLine(value: string): boolean {
    return !value.includes('\n') && !/:(\s|$)|\s#/.test(value) && !/^[\s'"@`%[\]{},&*!>|?#-]/.test(value) && value.trim() === value && value !== '';
}

/** `key: value`, or the value as a literal block under the key. */
function entry(indent: string, key: string, value: string): string[] {
    return fitsOnLine(value) ? [`${indent}${key}: ${value}`] : [`${indent}${key}: |`, ...value.split('\n').map(line => `${indent}  ${line}`)];
}

/** The longest line of an action in flow form; the bookshop's snippets have lines of 121 characters. */
const MAX_LINE = 140;

function bodyLines(body: PartBody): string[] {
    if ('do' in body) {
        return entry('      ', 'do', body.do);
    }
    if ('native' in body) {
        return ['      native:', ...entry('        ', 'postgresql', body.native)];
    }
    const flow = `      ${body.action}: { ${body.parameters.map(([key, value]) => `${key}: ${value}`).join(', ')} }`;
    // A flow map takes a name, a list of names or a literal; an expression needs the block form.
    const inFlow = body.parameters.every(([, value]) => /^(\[[\w ,]*\]|[\w.-]+|'(?:[^']|'')*')$/.test(value));
    return inFlow && flow.length <= MAX_LINE ? [flow] : [`      ${body.action}:`, ...body.parameters.flatMap(([key, value]) => entry('        ', key, value))];
}

function partLines(part: GeneratedPart): string[] {
    return [
        `  - ${part.name}:`,
        ...entry('      ', 'doc', part.doc),
        ...(part.todo ? entry('      ', 'todo', part.todo) : []),
        ...bodyLines(part.body),
        '',
    ];
}

/** What a snippet changes, from the summaries of its parts: `Adds the column customer.loyalty_level; makes …`. */
function snippetDoc(parts: GeneratedPart[]): string {
    const text = parts.map(part => part.summary.replace(/\.$/, '')).map((sentence, index) => (index === 0 ? sentence : sentence.charAt(0).toLowerCase() + sentence.slice(1))).join('; ');
    return text === '' ? 'Still to write' : text;
}

/** The text of a snippet file in the profile of the bookshop's snippets. A snippet without parts reminds the author with a `todo`. */
export function snippetText(snippet: GeneratedSnippet, migration: string, uid: string): string {
    const tables = [...new Set(snippet.parts.flatMap(part => (part.testTable ? [part.testTable] : [])))];
    return [
        `migration: ${migration}`,
        `uid: ${uid}`,
        ...entry('', 'doc', snippet.doc ?? snippetDoc(snippet.parts)),
        '',
        'parts:',
        ...(snippet.parts.length === 0 ? ['  - write-the-parts:', '      todo: write the parts', ''] : snippet.parts.flatMap(partLines)),
        ...(tables.length === 0 ? [] : ['testdata:', ...tables.flatMap(table => [`  - table: ${table}`, '    fill: all', `  - table: ${table}`, '    fill: required']), '']),
    ].join('\n');
}
