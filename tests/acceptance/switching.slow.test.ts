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
    | { kind: 'commands', at: number, own: boolean, commands: Array<{ args: string[], printed: string[] }> };

/** The line above a block of commands that run in a project of their own, as it was before the steps of the page. */
const OWN = '<!-- in a project of its own -->\n';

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
        steps.push({ kind: 'commands', at: match.index, own: page.slice(0, match.index).endsWith(OWN), commands, index: match.index });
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
                // The command that takes the steps of the page is shown on the project as it was before them.
                const where = step.own ? makeProject('busy', path.join(temporaryFolder(), 'busy'), env) : folder;
                for (const command of step.commands) {
                    const printed = printedBy(command.args, where, env);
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
            'ha enable --name bookshop --relevant 1.2.0,1.2.1,1.3.0 --yes',
            'test',
            'release 1.1.0 --not-ha-relevant', 'release 1.1.1 --not-ha-relevant', 'release 1.2.0 --ha-relevant', 'release 1.2.1 --ha-relevant', 'release 1.3.0 --ha-relevant',
            'ha-baseline', 'ha-baseline 1.2.0',
            'test',
            'test', 'release 1.4.0 --ha-relevant', 'compile',
            'compile', 'test',
        ]);
    });

    // M7.17-AC-10
    test('has the command as its first way, and the steps by hand behind it', () => {
        const page = fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');
        const [command, byHand, off] = ['\n### With one command\n', '\n### By hand\n', '\n## Switching off\n'].map(heading => page.indexOf(heading));

        expect(command).toBeGreaterThan(page.indexOf('\n## Switching on\n'));
        expect(byHand).toBeGreaterThan(command);
        expect(off).toBeGreaterThan(byHand);
        expect(page.slice(command, byHand)).toContain('$ mig ha enable ');
        expect(page.slice(byHand, off)).toContain('$ mig ha-baseline 1.2.0');
        // Switching off stays by hand: there is no command for it.
        expect(page.slice(off)).not.toContain('$ mig ha ');
    });

    test('is in the navigation of the documentation, and the project of it is made by the script of the three projects', () => {
        expect(fs.readFileSync(path.join(ROOT, 'website/src/lib/nav.ts'), 'utf8')).toContain("{ title: 'Switching rolling upgrades on and off', href: '/docs/switching-rolling-upgrades/' }");
        expect(Object.keys(PROJECTS)).toEqual(['empty', 'busy', 'bookshop']);
    });
});

// M7.17-AC-10: the command of the manual, on each of the three projects
describe('mig ha enable on the three projects', () => {
    const settings = (folder: string) => fs.readFileSync(path.join(folder, 'migace.yaml'), 'utf8');
    const statuses = (folder: string) => Object.fromEntries(fs.readdirSync(path.join(folder, 'releases')).sort()
        .map(name => [name.replace(/\.yaml$/, ''), /^ha-relevant: (\w+)$/m.exec(fs.readFileSync(path.join(folder, 'releases', name), 'utf8'))?.[1]]));
    const made = (name: string, env: Record<string, string>) => makeProject(name, path.join(temporaryFolder(), name), env);

    test('the empty project: the switch alone, with a word about the missing baseline of the dumps, and no HA baseline while it has no release', () => {
        const env = cleanEnvironment();
        const folder = made('empty', env);

        const enabled = mig(['ha', 'enable', '--name', 'bookshop', '--yes'], folder, env);

        expect(enabled.code, enabled.stderr).toBe(0);
        expect(enabled.stdout.split('\n')[0]).toMatch(/^In the way: the project has no baseline of the dumps/);
        expect(enabled.stdout).toContain('  No release can be running, so there is no HA baseline and no walk yet.');
        expect(settings(folder)).toMatch(/name: bookshop\nha:\n {2}enabled: true\n$/);
        expect(mig(['compile'], folder, env).code).toBe(0);
    });

    test('the busy project: the status of five releases, the HA baseline at the oldest relevant one, three walks, and a project that is proven afterwards', () => {
        const env = cleanEnvironment();
        const folder = made('busy', env);

        const enabled = mig(['ha', 'enable', '--name', 'bookshop', '--relevant', '1.2.0,1.2.1,1.3.0', '--yes'], folder, env);

        expect(enabled.code, `${enabled.stderr}${enabled.stdout}`).toBe(0);
        expect(statuses(folder)).toEqual({ '1.1.0': 'false', '1.1.1': 'false', '1.2.0': 'true', '1.2.1': 'true', '1.3.0': 'true' });
        expect(settings(folder)).toMatch(/name: bookshop\nha:\n {2}enabled: true\n {2}baseline: 1\.2\.0\n$/);
        expect(enabled.stdout).toContain('  The HA baseline is 1.2.0: mig test makes a walk of a rolling upgrade from 1.2.0, 1.2.1 and 1.3.0.');
        expect(enabled.stdout).toContain('Proven with 1 baseline and 3 walks of rolling upgrades.');
        expect(enabled.stdout).not.toContain('Left behind');
        expect(mig(['test'], folder, env).code).toBe(0);
    });

    test('the bookshop as it is: an older snippet stops the walks from its first releases, so the command moves the HA baseline on and says which releases it leaves behind, and why', () => {
        const env = cleanEnvironment();
        const folder = made('bookshop', env);

        const enabled = mig(['ha', 'enable', '--relevant', '1.1.0,1.1.1,1.2.0,1.2.1', '--yes'], folder, env);

        expect(enabled.code, `${enabled.stderr}${enabled.stdout}`).toBe(0);
        expect(settings(folder)).toMatch(/ha:\n {2}enabled: true\n {2}baseline: 1\.2\.0\n$/);
        expect(enabled.stdout).toContain('  The HA baseline is 1.2.0: mig test makes a walk of a rolling upgrade from 1.2.0 and 1.2.1.');
        for (const release of ['1.1.0', '1.1.1']) {
            expect(enabled.stdout).toContain(`  Left behind: ${release}. It has ha-relevant: true and gets no walk, because the proof fails with it as the HA baseline:\n`
                + '    migrations/20260615-0900-order-total-bigint.migql.yaml:6:5: error: the views v_order_totals, v_top_customers go for a time');
        }
        expect(enabled.stdout).toContain('Proven with 1 baseline and 2 walks of rolling upgrades.');
    });
});
