import * as fs from 'node:fs';
import { afterAll, describe, expect, test } from 'vitest';
import { missingLine, pageBlocks } from './pages.js';
import { type Base, baseProject, type Proofs, RELEASES, scenarioProject } from './project.js';
import type { Scenario } from './scenario.js';
import { scenarios } from './scenarios.js';
import { temporaryFolder as newTemporaryFolder } from '../../tools/testing/temporary-folder.js';

/**
 * The part of every scenario that needs no server: what `mig test` says about the project with the mistake, and about
 * the project with the repair. The installations themselves are played on a real PostgreSQL by `server.test.ts`.
 */
const folders: string[] = [];
const temporaryFolder = () => folders[folders.push(newTemporaryFolder('migace-mistake-proof-')) - 1];

afterAll(() => {
    folders.forEach(folder => fs.rmSync(folder, { recursive: true, force: true }));
});

const bases = new Map<boolean, Promise<Base>>();
const proofs = new Map<string, Promise<Proofs>>();

function proofsOf(scenario: Scenario): Promise<Proofs> {
    if (!proofs.has(scenario.name)) {
        proofs.set(scenario.name, (async () => {
            if (!bases.has(scenario.ha)) {
                bases.set(scenario.ha, baseProject(temporaryFolder(), scenario.ha));
            }
            return (await scenarioProject(scenario, await bases.get(scenario.ha)!, temporaryFolder(), true)).proofs!;
        })());
    }
    return proofs.get(scenario.name)!;
}

describe.concurrent.each(scenarios().map(scenario => [scenario.name, scenario] as const))('The scenario %s', (_, scenario) => {
    // M7.18-AC-01: the team did not see the mistake. A scenario whose mistake the proof has learned to find says with which words.
    test('is one that the proof of the release with the mistake did not show, or one that it finds today with the words that the scenario names', async () => {
        const { ofMistake } = await proofsOf(scenario);

        if (scenario.foundByTheProof === undefined) {
            expect(ofMistake.code, `${ofMistake.err}${ofMistake.out}`).toBe(0);
        } else {
            expect(ofMistake.out).toContain(scenario.foundByTheProof);
            expect(ofMistake.code).toBe(1);
        }
    });

    test('has a repair that is proven, without a warning about the snippets of the scenario', async () => {
        const { ofRepair } = await proofsOf(scenario);

        expect(ofRepair.code, `${ofRepair.err}${ofRepair.out}`).toBe(0);
        const own = [...Object.keys(scenario.mistake.write), ...Object.keys(scenario.repair.write)];
        expect(ofRepair.err.split('\n').filter(line => own.some(file => line.startsWith(`${file}:`)))).toEqual([]);
    });

    // M7.18-AC-08: the proof plays the broken installation by itself, and the author declares nothing.
    test.skipIf(scenario.repairKind === 'next-release')('has a repair whose proof upgrades a database that is broken at the part of the mistake', async () => {
        const { ofRepair } = await proofsOf(scenario);
        const { snippet, part } = scenario.mistake.fails;
        const newest = scenario.between ? RELEASES.M : RELEASES.R;

        const lines = ofRepair.out.split('\n');
        // M7.28-AC-01: a part of several steps is played broken at each of its steps, and every one of them is repaired.
        const starts = lines.flatMap((line, index) => (line.startsWith(`  broken at ${snippet}, part ${part}`) && line.endsWith(`: the release ${newest} on baseline 1.0.0`) ? [index] : []));
        expect(starts.length, ofRepair.out).toBeGreaterThan(0);
        const steps = starts.map(start => /, step (\d+) of (\d+): /.exec(lines[start])?.slice(1).join('/') ?? '1/1');
        expect(steps).toEqual(steps.map((_, index) => `${index + 1}/${steps.length}`));
        for (const start of starts) {
            expect(lines.slice(start + 1).filter(line => /^\S/.test(line)).slice(0, 4).map(line => line.replace(/ {2,}/g, '  ')), lines[start]).toEqual([
                expect.stringMatching(/^broken {2}migrated: \d+ snippets?, \d+ parts? {2}ok$/), expect.stringMatching(/^broken {2}test data: .* {2}ok$/),
                'broken  compared: A = B  ok', 'broken  run again: nothing left to do  ok',
            ]);
        }
    });

    test.runIf(scenario.repairKind === 'next-release')('has no repair, so its proof makes no upgrade of a broken database', async () => {
        const { ofRepair } = await proofsOf(scenario);

        expect(ofRepair.out).not.toMatch(/^broken /m);
    });
});

// M7.18-AC-11: the pages of the guide show what a scenario has and what its proof prints.
describe('The pages of the guide about a release with a mistake', () => {
    const named = new Map(scenarios().map(scenario => [scenario.name, scenario]));
    const blocks = pageBlocks().filter(block => named.has(block.scenario));
    const snippetOf = (files: Record<string, string>) => Object.values(files).join('\n').trimEnd();

    test.each(blocks.filter(block => block.what === 'the mistake' || block.what === 'the repair'))('show the snippet of the scenario $scenario as it is: $what', ({ scenario, what, text }) => {
        const { mistake, repair } = named.get(scenario)!;

        expect(text).toBe(snippetOf(what === 'the mistake' ? mistake.write : repair.write));
    });

    test.each(blocks.filter(block => block.what === 'the proof of the repair'))('show lines that the proof of the repair of $scenario prints', async ({ scenario, text }) => {
        const { ofRepair } = await proofsOf(named.get(scenario)!);

        expect(missingLine(text, ofRepair.out), ofRepair.out).toBeUndefined();
    });

    test.runIf(process.env.MISTAKES_ONLY === undefined && pageBlocks().length > 0)('name only scenarios that exist, and show a mistake, a repair and its proof', () => {
        expect(pageBlocks().filter(block => !named.has(block.scenario))).toEqual([]);
        expect(blocks.map(block => block.what)).toEqual(expect.arrayContaining(['the mistake', 'the repair', 'the proof of the repair']));
    });
});

test('there is at least one scenario', () => {
    expect(scenarios().length).toBeGreaterThan(0);
});
