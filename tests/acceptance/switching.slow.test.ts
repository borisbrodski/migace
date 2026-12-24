import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { makeProject, PROJECTS } from '../switching/make.mjs';
import { cleanEnvironment, mig, ROOT, temporaryFolder } from './support.js';

const PAGE = path.join(ROOT, 'website/src/pages/docs/switching-rolling-upgrades.md');

/** What the page tells its reader to do, in its order. */
type Step =
    | { kind: 'write', file: string, text: string }
    | { kind: 'change', file: string, from: string, to: string }
    | { kind: 'commands', at: number, commands: Array<{ args: string[], printed: string[] }> };

/** A value that differs from run to run is written on the page in one form: a fingerprint, and the time of a walk. */
const even = (line: string) => line.replace(/s1:[0-9a-f]{64}/g, 's1:…').replace(/ in \d+\.\d s/, ' in 0.8 s');

function stepsOf(page: string): Step[] {
    const steps: Array<Step & { index: number }> = [];
    for (const match of page.matchAll(/<!-- write (\S+) -->\n```\w*\n([\s\S]*?\n)```/g)) {
        steps.push({ kind: 'write', file: match[1], text: match[2], index: match.index });
    }
    for (const match of page.matchAll(/<!-- in (\S+), "(.*)" becomes -->\n```\w*\n(.*)\n```/g)) {
        steps.push({ kind: 'change', file: match[1], from: match[2], to: match[3], index: match.index });
    }
    for (const match of page.matchAll(/```text\n(\$ mig [\s\S]*?)\n```/g)) {
        const commands: Array<{ args: string[], printed: string[] }> = [];
        for (const line of match[1].split('\n')) {
            if (line.startsWith('$ mig ')) {
                commands.push({ args: line.slice('$ mig '.length).trim().split(/\s+/), printed: [] });
            } else {
                commands.at(-1)!.printed.push(line);
            }
        }
        steps.push({ kind: 'commands', at: match.index, commands, index: match.index });
    }
    return steps.sort((a, b) => a.index - b.index);
}

/** What a command prints, as the page shows it: the errors, then the report, without the lines of warnings. */
function printedBy(args: string[], folder: string, env: Record<string, string>): string[] {
    const run = mig(args, folder, env);
    return `${run.stderr}${run.stdout}`.split('\n').filter(line => !/: warning: /.test(line)).map(even).join('\n').trim().split('\n');
}

// M7.13-AC-01
describe('The three projects for switching rolling upgrades on and off', () => {
    const list = (folder: string, sub: string) => (fs.existsSync(path.join(folder, sub)) ? fs.readdirSync(path.join(folder, sub), { recursive: true }).map(String).map(name => name.split(path.sep).join('/')).sort() : []);

    test('are made by the script from the bookshop: an empty one, a busy one, and the bookshop as it is; each builds, and none has rolling upgrades on', () => {
        const env = cleanEnvironment();
        const made = Object.keys(PROJECTS).map(name => ({ name, folder: makeProject(name, path.join(temporaryFolder(), name), env) }));

        for (const { name, folder } of made) {
            expect(mig(['compile'], folder, env).code, name).toBe(0);
            expect(fs.readFileSync(path.join(folder, 'migace.yaml'), 'utf8'), name).not.toContain('ha:');
        }
        const [empty, busy, bookshop] = made.map(each => each.folder);
        expect([list(empty, 'migrations'), list(empty, 'releases'), list(empty, 'baselines')]).toEqual([[], [], []]);
        expect(list(empty, 'schema').length).toBeGreaterThan(3);
        // Busy: a moved baseline, snippets in the archive, active snippets, and four releases after the baseline.
        expect(list(busy, 'baselines')).toEqual(['1.1.0', '1.1.0/1.1.0.sql']);
        expect(list(busy, 'archive')).toEqual(['2026', '2026/20260302-0900-customer-loyalty.migql.yaml', '2026/20260309-1400-review-table.migql.yaml']);
        expect(list(busy, 'migrations')).toHaveLength(8);
        expect(list(busy, 'releases')).toEqual(['1.1.0.yaml', '1.1.1.yaml', '1.2.0.yaml', '1.2.1.yaml', '1.3.0.yaml']);
        expect(list(bookshop, 'baselines')).toEqual(['1.0.0', '1.0.0/1.0.0.sql']);
    });

    test('are each made in a folder of its own: a folder that exists is not written over', () => {
        const folder = temporaryFolder();

        expect(() => makeProject('busy', folder)).toThrow('exists already');
        expect(() => makeProject('other', path.join(folder, 'other'))).toThrow('There is no project other. The projects: empty, busy, bookshop.');
    });
});

// M7.13-AC-05: the manual cannot go stale. ACCEPTANCE_UPDATE=yes writes what the commands print into the page.
describe('The page Switching rolling upgrades on and off', () => {
    test('shows, for every command of mig, what the command prints in the busy project when its steps are followed in their order', () => {
        const page = fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');
        const steps = stepsOf(page);
        const env = cleanEnvironment();
        const folder = makeProject('busy', path.join(temporaryFolder(), 'busy'), env);
        const shown: Array<{ at: number, block: string }> = [];
        const differences: string[] = [];
        for (const step of steps) {
            if (step.kind === 'write') {
                fs.writeFileSync(path.join(folder, step.file), step.text);
            } else if (step.kind === 'change') {
                const text = fs.readFileSync(path.join(folder, step.file), 'utf8');
                expect(text, `${step.file} has no line ${step.from}`).toContain(step.from);
                fs.writeFileSync(path.join(folder, step.file), text.replace(step.from, step.to));
            } else {
                const lines: string[] = [];
                for (const command of step.commands) {
                    const printed = printedBy(command.args, folder, env);
                    lines.push(`$ mig ${command.args.join(' ')}`, ...printed);
                    if (printed.join('\n') !== command.printed.join('\n')) {
                        differences.push(`mig ${command.args.join(' ')} prints:\n${printed.join('\n')}\nand the page shows:\n${command.printed.join('\n')}`);
                    }
                }
                shown.push({ at: step.at, block: `\`\`\`text\n${lines.join('\n')}\n\`\`\`` });
            }
        }
        if (process.env.ACCEPTANCE_UPDATE === 'yes') {
            let updated = page;
            for (const { at, block } of shown.reverse()) {
                const end = updated.indexOf('\n```', at + 4) + 4;
                updated = updated.slice(0, at) + block + updated.slice(end);
            }
            fs.writeFileSync(PAGE, updated);
            return;
        }
        expect(differences).toEqual([]);
    });

    test('goes through the whole switch: on with the status of every release and the HA baseline, a release with a rename, and off', () => {
        const commands = stepsOf(fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n')).flatMap(step => (step.kind === 'commands' ? step.commands.map(command => command.args.join(' ')) : []));

        expect(commands).toEqual([
            'test',
            'release 1.1.0 --not-ha-relevant', 'release 1.1.1 --not-ha-relevant', 'release 1.2.0 --ha-relevant', 'release 1.2.1 --ha-relevant', 'release 1.3.0 --ha-relevant',
            'ha-baseline', 'ha-baseline 1.2.0',
            'test',
            'test', 'release 1.4.0 --ha-relevant', 'compile',
            'compile', 'test',
        ]);
    });

    test('is in the navigation of the documentation, and the project of it is made by the script of the three projects', () => {
        expect(fs.readFileSync(path.join(ROOT, 'website/src/lib/nav.ts'), 'utf8')).toContain("{ title: 'Switching rolling upgrades on and off', href: '/docs/switching-rolling-upgrades/' }");
        expect(Object.keys(PROJECTS)).toEqual(['empty', 'busy', 'bookshop']);
    });
});
