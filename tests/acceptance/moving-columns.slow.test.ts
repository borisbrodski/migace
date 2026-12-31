import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { bookshopCopy, cleanEnvironment, mig, ROOT } from './support.js';

const PAGE = path.join(ROOT, 'website/src/pages/docs/moving-columns.md');

/** What the page tells its reader to do or shows them, in its order. */
type Step = { at: number } & (
    | { kind: 'line goes', file: string, line: string }
    | { kind: 'lines go', file: string, from: string, to: string }
    | { kind: 'appended', file: string, text: string }
    | { kind: 'becomes', file: string, from: string, text: string }
    | { kind: 'part becomes', file: string, part: string, text: string }
    | { kind: 'part shown', file: string, part: string, text: string }
    | { kind: 'commands', commands: Array<{ args: string[], printed: string[] }> });

const BLOCK = '\\n```\\w*\\n([\\s\\S]*?\\n)```';

function stepsOf(page: string): Step[] {
    const steps: Step[] = [];
    const found = (pattern: string, step: (match: RegExpMatchArray) => Omit<Step, 'at'>) => {
        for (const match of page.matchAll(new RegExp(pattern, 'g'))) {
            steps.push({ ...step(match), at: match.index } as Step);
        }
    };
    found('<!-- in (\\S+), the line "(.*)" goes -->', match => ({ kind: 'line goes', file: match[1], line: match[2] }));
    found('<!-- in (\\S+), the lines from "(.*)" to "(.*)" go -->', match => ({ kind: 'lines go', file: match[1], from: match[2], to: match[3] }));
    found(`<!-- at the end of (\\S+) -->${BLOCK}`, match => ({ kind: 'appended', file: match[1], text: match[2] }));
    found(`<!-- in (\\S+), "(.*)" becomes -->${BLOCK}`, match => ({ kind: 'becomes', file: match[1], from: match[2], text: match[3] }));
    found(`<!-- in (\\S+), the part (\\S+) becomes -->${BLOCK}`, match => ({ kind: 'part becomes', file: match[1], part: match[2], text: match[3] }));
    found(`<!-- the part (\\S+) of (\\S+) -->${BLOCK}`, match => ({ kind: 'part shown', file: match[2], part: match[1], text: match[3] }));
    for (const match of page.matchAll(/```text\n(\$ mig [\s\S]*?)\n```/g)) {
        const commands: Array<{ args: string[], printed: string[] }> = [];
        for (const line of match[1].split('\n')) {
            if (line.startsWith('$ mig ')) {
                commands.push({ args: line.slice('$ mig '.length).trim().split(/\s+/), printed: [] });
            } else {
                commands.at(-1)!.printed.push(line);
            }
        }
        steps.push({ kind: 'commands', commands, at: match.index });
    }
    return steps.sort((a, b) => a.at - b.at);
}

const SNIPPET = /^(\d{8}-\d{4})-(.+)\.migql\.yaml$/;

/**
 * The snippets that mig make wrote have the time of the run in their names, and the page shows them with a time of
 * its own. A new snippet is the one of the page with the same name behind the time.
 */
class Names {
    private readonly known: Set<string>;

    constructor(private readonly folder: string, private readonly page: string) {
        this.known = new Set(fs.readdirSync(path.join(folder, 'migrations')));
    }

    private pairs(): Array<{ real: string, shown: string }> {
        return fs.readdirSync(path.join(this.folder, 'migrations')).filter(name => !this.known.has(name) && SNIPPET.test(name)).flatMap(name => {
            const [, stamp, slug] = SNIPPET.exec(name)!;
            const shown = new RegExp(`(\\d{8}-\\d{4})-${slug}\\.migql\\.yaml`).exec(this.page)?.[1];
            return shown ? [{ real: `${stamp}-${slug}`, shown: `${shown}-${slug}` }] : [];
        });
    }

    /** A text of the run as the page shows it. */
    asShown(text: string): string {
        return this.pairs().reduce((result, { real, shown }) => result.split(real).join(shown), text);
    }

    /** A file or a text of the page as the run has it. */
    asReal(text: string): string {
        return this.pairs().reduce((result, { real, shown }) => result.split(shown).join(real), text);
    }
}

/** The lines of a part in the text of a snippet: from its name to the line before the next part or the test data. */
function partIn(text: string, part: string): { start: number, end: number } {
    const start = text.indexOf(`  - ${part}:\n`);
    expect(start, `the snippet has no part ${part}:\n${text}`).toBeGreaterThanOrEqual(0);
    const rest = /\n(?= {2}- [\w-]+:\n|testdata)/.exec(text.slice(start + 1));
    return { start, end: rest ? start + 1 + rest.index + 1 : text.length };
}

/** A value that differs from run to run is written on the page in one form. */
const even = (line: string) => line.replace(/s1:[0-9a-f]{64}/g, 's1:…');

interface Followed {
    folder: string;
    env: Record<string, string>;
    /** What the page shows and the run did not give. */
    differences: string[];
    /** The page with what the run gave, for ACCEPTANCE_UPDATE. */
    updated: string;
}

/** Follows the page on a copy of the bookshop, step by step. */
function followed(): Followed {
    const page = fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');
    const env = cleanEnvironment({ NO_COLOR: '1' });
    const folder = bookshopCopy();
    const names = new Names(folder, page);
    const differences: string[] = [];
    const blocks: Array<{ at: number, text: string }> = [];
    const read = (file: string) => fs.readFileSync(path.join(folder, names.asReal(file)), 'utf8').replace(/\r\n/g, '\n');
    const write = (file: string, text: string) => fs.writeFileSync(path.join(folder, names.asReal(file)), text);
    const replaced = (file: string, from: string, to: string) => {
        const text = read(file);
        expect(text.split(from).length - 1, `${file} has "${from}" once`).toBe(1);
        write(file, text.replace(from, to));
    };
    for (const step of stepsOf(page)) {
        if (step.kind === 'line goes') {
            replaced(step.file, `${step.line}\n`, '');
        } else if (step.kind === 'lines go') {
            const text = read(step.file);
            const start = text.indexOf(`${step.from}\n`);
            const end = text.indexOf(`\n${step.to}\n`, start);
            expect([start >= 0, end >= 0], `${step.file} has the lines from "${step.from}" to "${step.to}"`).toEqual([true, true]);
            write(step.file, text.slice(0, start) + text.slice(end + step.to.length + 2));
        } else if (step.kind === 'appended') {
            write(step.file, `${read(step.file)}\n${step.text}`);
        } else if (step.kind === 'becomes') {
            replaced(step.file, `${step.from}\n`, step.text);
        } else if (step.kind === 'part becomes') {
            const text = read(step.file);
            const { start, end } = partIn(text, step.part);
            write(step.file, `${text.slice(0, start)}${step.text}\n${text.slice(end)}`);
        } else if (step.kind === 'part shown') {
            const text = read(step.file);
            const { start, end } = partIn(text, step.part);
            const part = `${text.slice(start, end).trimEnd()}\n`;
            blocks.push({ at: step.at, text: part });
            if (part !== step.text) {
                differences.push(`the part ${step.part} of ${step.file} is:\n${part}\nand the page shows:\n${step.text}`);
            }
        } else {
            const lines: string[] = [];
            for (const command of step.commands) {
                const run = mig(command.args, folder, env);
                // The errors, then the report, without the lines of warnings, as the page shows a command.
                const printed = names.asShown(`${run.stderr}${run.stdout}`).split('\n').filter(line => !/: warning: /.test(line)).map(even).join('\n').trim().split('\n');
                lines.push(`$ mig ${command.args.join(' ')}`, ...printed);
                if (printed.join('\n') !== command.printed.join('\n')) {
                    differences.push(`mig ${command.args.join(' ')} prints:\n${printed.join('\n')}\nand the page shows:\n${command.printed.join('\n')}`);
                }
            }
            blocks.push({ at: step.at, text: `${lines.join('\n')}\n` });
        }
    }
    let updated = page;
    for (const { at, text } of blocks.reverse()) {
        const start = updated.indexOf('\n', updated.indexOf('```', at)) + 1;
        updated = updated.slice(0, start) + text + updated.slice(updated.indexOf('```', start));
    }
    return { folder, env, differences, updated };
}

// M7.28-AC-06: the manual cannot go stale. ACCEPTANCE_UPDATE=yes writes what the commands print, and the parts that mig make writes, into the page.
describe('The page Moving columns to another table', () => {
    test('shows a split and a join of the bookshop as they run: what mig make writes and prints, the copy that the author writes, the proof, and the release', () => {
        const { folder, env, differences, updated } = followed();
        if (process.env.ACCEPTANCE_UPDATE === 'yes') {
            fs.writeFileSync(PAGE, updated);
            return;
        }

        expect(differences).toEqual([]);
        // Both moves are released, and the project is proven as it stands at the end of the page.
        expect(fs.readdirSync(path.join(folder, 'releases')).sort().slice(-2)).toEqual(['1.3.0.yaml', '1.4.0.yaml']);
        expect(mig(['test'], folder, env).code).toBe(0);
        const snippets = fs.readdirSync(path.join(folder, 'migrations')).filter(name => /-(shipment|orders)\.migql\.yaml$/.test(name));
        expect(snippets).toHaveLength(2);
        for (const snippet of snippets) {
            expect(fs.readFileSync(path.join(folder, 'migrations', snippet), 'utf8')).not.toContain('todo:');
        }
    }, 900_000);

    // M7.35-AC-03: the page said "take it in two releases", and two releases lose the same rows.
    test('shows for a project with rolling upgrades the parts with which no day is lost between the phases: the proof writes days as the older version does and finds them all; without the second copy it fails as the page shows', () => {
        const page = fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');
        const env = cleanEnvironment({ NO_COLOR: '1' });
        const parts = new RegExp(`<!-- with rolling upgrades, the parts that copy and drop -->${BLOCK}`).exec(page)![1];
        const shown = /```text\n(ha 1\.2\.1 +finish: [\s\S]*?)\n```/.exec(page)![1].split('\n');
        const table = stepsOf(page).find(step => step.kind === 'appended')! as Step & { kind: 'appended' };
        const rolling = (copyAndDrop: string) => {
            const folder = bookshopCopy();
            fs.appendFileSync(path.join(folder, 'migace.yaml'), 'ha:\n  enabled: true\n  baseline: 1.2.1\n');
            for (const release of ['1.1.0', '1.1.1', '1.2.0', '1.2.1']) {
                const file = path.join(folder, 'releases', `${release}.yaml`);
                fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^based-on:/m, 'ha-relevant: true\nbased-on:'));
            }
            const schema = path.join(folder, table.file);
            const before = fs.readFileSync(schema, 'utf8').replace(/\r\n/g, '\n');
            expect(before).toContain('  ship_by     date,\n');
            fs.writeFileSync(schema, `${before.replace('  ship_by     date,\n', '')}\n${table.text}`);
            fs.writeFileSync(path.join(folder, 'migrations/20270111-0900-shipment.migql.yaml'), ['migration: 20270111-0900-shipment', 'uid: 01MOVEWHILEITRUNS000000001', 'parts:',
                '  - shipment-create:',
                '      do: create table shipment (order_id bigint not null, ship_by date, carrier varchar(50), primary key (order_id), constraint fk_shipment_order foreign key (order_id) references orders)',
                '', copyAndDrop.trimEnd(), '',
                'testdata:', '  - table: orders', '    as: order_1', '    fill: all', '  - table: shipment', '    fill: all', '    row: { order_id: order_1.id }',
                '  - table: orders', '    as: order_2', '    fill: required', '  - table: shipment', '    fill: required', '    row: { order_id: order_2.id }', ''].join('\n'));
            return mig(['test'], folder, env);
        };

        const proven = rolling(parts);
        expect(proven.stdout + proven.stderr).toMatch(/^ha 1\.2\.1 +proven from 1\.2\.1 in \S+ s +ok$/m);
        expect(proven.code).toBe(0);

        const { start, end } = partIn(parts, 'shipment-copy-what-came-later');
        const lossy = rolling(parts.slice(0, start) + parts.slice(end));
        expect(lossy.code).toBe(1);
        const said = lossy.stdout.split('\n').map(even);
        expect(said.slice(said.findIndex(line => line.startsWith('ha 1.2.1') && line.includes('finish: 1.2.1 loses'))).slice(0, shown.length)).toEqual(shown.map(even));
    }, 600_000);

    test('goes from mig make to a release twice, and every command of it is one of the page', () => {
        const commands = stepsOf(fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n')).flatMap(step => (step.kind === 'commands' ? step.commands.map(command => command.args.join(' ')) : []));

        expect(commands).toEqual(['make', 'test', 'release 1.3.0', 'make', 'test', 'release 1.4.0']);
    });

    test('is in the navigation of the documentation, and the page of the generated snippets leads to it from the kind of todo', () => {
        expect(fs.readFileSync(path.join(ROOT, 'website/src/lib/nav.ts'), 'utf8')).toContain("{ title: 'Moving columns to another table', href: '/docs/moving-columns/' }");
        expect(fs.readFileSync(path.join(ROOT, 'website/src/pages/docs/generated-snippets.md'), 'utf8')).toContain('[Moving columns to another table](/docs/moving-columns/)');
    });
});
