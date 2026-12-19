import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { loadProject } from '../../src/project.js';
import { readReleaseFile } from '../../src/releases/release-file.js';
import { type Ledger, signText, unsettledSigns } from '../../src/settled.js';
import { folderWith } from '../plan/project-folder.js';
import { lines } from '../support.js';

const STATUS = '20260518-1000-order-status';
const REPAIR = '20260622-0900-repair-order-status';
const snippet = (name: string, uid: string, ...rest: string[]) => lines(`migration: ${name}`, `uid: ${uid}`, ...rest);
const PARTS = ['parts:', '  - add-column:', '      do: alter table orders add column status_id bigint', '  - link-status:', '      do: update orders set status_id = 1'];
const REPAIR_PARTS = ['parts:', '  - relink:', '      when: ran order-status.link-status', '      do: update orders set status_id = 2'];
const release = (text: string[]) => readReleaseFile(lines(...text)).file!;

const done = (uid: string, name: string, part: string) => ({ uid, snippet: name, part, state: 'done', step: 1, steps: 1 });

/** A ledger that has run order-status and nothing else. */
const RAN_STATUS: Ledger = { snippets: [{ uid: 'S', name: STATUS, state: 'done' }], parts: [done('S', STATUS, 'add-column'), done('S', STATUS, 'link-status')] };

async function signs(files: Record<string, string>, ledger: Ledger, releases: string[][] = [], reached?: string[]) {
    const folder = folderWith(Object.fromEntries(Object.entries(files).map(([name, text]) => [`migrations/${name}.migql.yaml`, text])));
    const project = await loadProject(path.join(folder, 'migrations'));
    expect(project.problems.filter(each => each.severity === 'error')).toEqual([]);
    return unsettledSigns(project.snippets, releases.map(release), ledger, reached);
}

// M7.5-AC-03
describe('The signs that a baseline is not a settled state', () => {
    test('are none for a ledger that has run its snippets, with nothing that comes after', async () => {
        expect(await signs({ [STATUS]: snippet(STATUS, 'S', ...PARTS) }, RAN_STATUS)).toEqual([]);
    });

    test('1: a part that was skipped because its "when" was false', async () => {
        const files = { [STATUS]: snippet(STATUS, 'S', 'parts:', '  - add-column:', '      when: table orders has rows', '      do: alter table orders add column status_id bigint') };
        const ledger: Ledger = { snippets: [{ uid: 'S', name: STATUS, state: 'skipped' }], parts: [{ uid: 'S', snippet: STATUS, part: 'add-column', state: 'skipped', step: 1, steps: 1 }] };

        expect(await signs(files, ledger)).toEqual([{ kind: 'skipped', snippet: STATUS, part: 'add-column' }]);
    });

    test('1: not a part whose condition asks whether another part ran, directly or by a name of "let"', async () => {
        const skipped = (part: string) => ({ uid: 'R', snippet: REPAIR, part, state: 'skipped', step: 1, steps: 1 });
        const files = {
            [STATUS]: snippet(STATUS, 'S', ...PARTS),
            [REPAIR]: snippet(REPAIR, 'R', 'let:', '  linked: ran order-status.link-status', ...REPAIR_PARTS.slice(0, 2), '      when: not ran order-status.add-column', REPAIR_PARTS[3],
                '  - by-name:', '      when: linked and table orders has rows', '      do: delete from orders'),
        };
        const ledger: Ledger = { snippets: [...RAN_STATUS.snippets, { uid: 'R', name: REPAIR, state: 'skipped' }], parts: [...RAN_STATUS.parts, skipped('relink'), skipped('by-name')] };

        expect(await signs(files, ledger)).toEqual([]);
    });

    test('1: a part that ran after it was skipped is no sign: the last record counts', async () => {
        const files = { [STATUS]: snippet(STATUS, 'S', 'parts:', '  - add-column:', '      when: table orders has rows', '      do: alter table orders add column status_id bigint') };
        const ledger: Ledger = { snippets: [{ uid: 'S', name: STATUS, state: 'done' }], parts: [done('S', STATUS, 'add-column')] };

        expect(await signs(files, ledger)).toEqual([]);
    });

    test('2: a snippet that the baseline has not run and that asks whether a part ran that the baseline has run: a repair that comes after', async () => {
        const files = { [STATUS]: snippet(STATUS, 'S', ...PARTS), [REPAIR]: snippet(REPAIR, 'R', ...REPAIR_PARTS) };

        expect(await signs(files, RAN_STATUS)).toEqual([{ kind: 'repair-after', snippet: REPAIR, repairs: `${STATUS}, part link-status` }]);
    });

    test('2: not a repair that the baseline has run too, and not one of a part that the baseline has not run', async () => {
        const files = { [STATUS]: snippet(STATUS, 'S', ...PARTS), [REPAIR]: snippet(REPAIR, 'R', ...REPAIR_PARTS) };
        const both: Ledger = { snippets: [...RAN_STATUS.snippets, { uid: 'R', name: REPAIR, state: 'done' }], parts: [...RAN_STATUS.parts, done('R', REPAIR, 'relink')] };
        const none: Ledger = { snippets: [], parts: [] };

        expect(await signs(files, both)).toEqual([]);
        expect(await signs(files, none)).toEqual([]);
    });

    test('2: not a repair of a part of several steps that stopped before its last step: it has not run yet', async () => {
        const files = { [STATUS]: snippet(STATUS, 'S', ...PARTS), [REPAIR]: snippet(REPAIR, 'R', ...REPAIR_PARTS) };
        const stopped: Ledger = { snippets: RAN_STATUS.snippets, parts: [done('S', STATUS, 'add-column'), { ...done('S', STATUS, 'link-status'), steps: 3 }] };

        expect((await signs(files, stopped)).map(each => each.kind)).toEqual(['unfinished']);
    });

    test('1 and 2: a part that got another name is found by the name that the ledger has', async () => {
        const renamed = ['parts:', '  - add-column:', '      do: alter table orders add column status_id bigint', '  - link:', '      former-names: [link-status]', '      when: table orders has rows',
            '      do: update orders set status_id = 1'];
        const repair = snippet(REPAIR, 'R', 'parts:', '  - relink:', '      when: ran order-status.link', '      do: update orders set status_id = 2');
        const skipped: Ledger = { snippets: [{ uid: 'S', name: STATUS, state: 'skipped' }], parts: [done('S', STATUS, 'add-column'), { ...done('S', STATUS, 'link-status'), state: 'skipped' }] };

        expect(await signs({ [STATUS]: snippet(STATUS, 'S', ...renamed) }, skipped)).toEqual([{ kind: 'skipped', snippet: STATUS, part: 'link' }]);
        expect(await signs({ [STATUS]: snippet(STATUS, 'S', ...renamed), [REPAIR]: repair }, RAN_STATUS)).toEqual([{ kind: 'repair-after', snippet: REPAIR, repairs: `${STATUS}, part link` }]);
    });

    test('2: names a repaired part once, however often the repair asks for it', async () => {
        const files = { [STATUS]: snippet(STATUS, 'S', ...PARTS), [REPAIR]: snippet(REPAIR, 'R', ...REPAIR_PARTS, '  - again:', '      when: ran order-status.link-status', '      do: delete from orders') };

        expect(await signs(files, RAN_STATUS)).toHaveLength(1);
    });

    const FIRST = ['release: 1.2.0', 'date: 2026-06-17', 'based-on: []', 'snippets:', `  S: { name: ${STATUS}, parts: { add-column: v1:111111111111, link-status: v1:222222222222 } }`];
    const CHANGING = ['release: 1.2.1', 'date: 2026-06-25', 'based-on: [ 1.2.0 ]', 'snippets:', `  R: { name: ${REPAIR}, parts: { relink: v1:333333333333 } }`, 'changed:', '  S:',
        `    name: ${STATUS}`, '    parts: { add-column: v1:111111111111, link-status: v1:444444444444 }', '    reason: The status was matched exactly'];

    test('3: a snippet that the baseline has run and that a release changes which the baseline has not reached', async () => {
        const files = { [STATUS]: snippet(STATUS, 'S', ...PARTS) };

        expect(await signs(files, RAN_STATUS, [FIRST, CHANGING])).toEqual([{ kind: 'changed-later', snippet: STATUS, release: '1.2.1' }]);
    });

    test('3: not when the baseline has reached the release: it has run every snippet that is new in it', async () => {
        const files = { [STATUS]: snippet(STATUS, 'S', ...PARTS), [REPAIR]: snippet(REPAIR, 'R', ...REPAIR_PARTS) };
        const both: Ledger = { snippets: [...RAN_STATUS.snippets, { uid: 'R', name: REPAIR, state: 'done' }], parts: [...RAN_STATUS.parts, done('R', REPAIR, 'relink')] };

        expect(await signs(files, both, [FIRST, CHANGING])).toEqual([]);
    });

    test('3: a release is not reached by a baseline that has run only some of its new snippets', async () => {
        const two = [...CHANGING.slice(0, 5), '  N: { name: 20260623-0900-new, parts: { p: v1:555555555555 } }', ...CHANGING.slice(5)];
        const files = { [STATUS]: snippet(STATUS, 'S', ...PARTS), [REPAIR]: snippet(REPAIR, 'R', ...REPAIR_PARTS) };
        const both: Ledger = { snippets: [...RAN_STATUS.snippets, { uid: 'R', name: REPAIR, state: 'done' }], parts: [...RAN_STATUS.parts, done('R', REPAIR, 'relink')] };

        expect(await signs(files, both, [FIRST, two])).toEqual([{ kind: 'changed-later', snippet: STATUS, release: '1.2.1' }]);
    });

    test('3: a release without a new snippet is reached when a release that builds on it is reached', async () => {
        const onlyChanged = [...CHANGING.slice(0, 3), 'snippets: {}', ...CHANGING.slice(5)];
        const later = ['release: 1.3.0', 'date: 2026-09-01', 'based-on: [ 1.2.1 ]', 'snippets:', `  R: { name: ${REPAIR}, parts: { relink: v1:333333333333 } }`];
        const files = { [STATUS]: snippet(STATUS, 'S', ...PARTS), [REPAIR]: snippet(REPAIR, 'R', ...REPAIR_PARTS) };
        const both: Ledger = { snippets: [...RAN_STATUS.snippets, { uid: 'R', name: REPAIR, state: 'done' }], parts: [...RAN_STATUS.parts, done('R', REPAIR, 'relink')] };

        expect(await signs(files, both, [FIRST, onlyChanged, later])).toEqual([]);
        expect((await signs(files, RAN_STATUS, [FIRST, onlyChanged, later])).filter(each => each.kind === 'changed-later')).toEqual([{ kind: 'changed-later', snippet: STATUS, release: '1.2.1' }]);
        expect(await signs({ [STATUS]: snippet(STATUS, 'S', ...PARTS) }, RAN_STATUS, [FIRST, onlyChanged])).toEqual([{ kind: 'changed-later', snippet: STATUS, release: '1.2.1' }]);
    });

    // M7.7-AC-16
    test('3: for a baseline that is known to stand at a release, the releases it has reached are given, and the rule of the snippets is not asked', async () => {
        const files = { [STATUS]: snippet(STATUS, 'S', ...PARTS), [REPAIR]: snippet(REPAIR, 'R', ...REPAIR_PARTS) };
        const both: Ledger = { snippets: [...RAN_STATUS.snippets, { uid: 'R', name: REPAIR, state: 'done' }], parts: [...RAN_STATUS.parts, done('R', REPAIR, 'relink')] };

        // By the rule of the snippets 1.2.1 is reached; the baseline stands at 1.2.0, so it is not.
        expect(await signs(files, both, [FIRST, CHANGING], ['1.2.0'])).toEqual([{ kind: 'changed-later', snippet: STATUS, release: '1.2.1' }]);
        // By the rule of the snippets 1.2.1 is not reached; the baseline stands at 1.2.1, so it is.
        expect((await signs(files, RAN_STATUS, [FIRST, CHANGING], ['1.2.0', '1.2.1'])).filter(each => each.kind === 'changed-later')).toEqual([]);
    });

    test('3: not a changed snippet that the baseline has not run', async () => {
        expect(await signs({ [STATUS]: snippet(STATUS, 'S', ...PARTS) }, { snippets: [], parts: [] }, [FIRST, CHANGING])).toEqual([]);
    });

    test('4: a part that failed, and one of several steps that stopped before its last step', async () => {
        const files = { [STATUS]: snippet(STATUS, 'S', ...PARTS) };
        const ledger: Ledger = { snippets: [{ uid: 'S', name: STATUS, state: 'failed' }], parts: [
            { uid: 'S', snippet: STATUS, part: 'add-column', state: 'done', step: 1, steps: 3 }, { uid: 'S', snippet: STATUS, part: 'link-status', state: 'failed', step: 1, steps: 1 }] };

        expect(await signs(files, ledger)).toEqual([{ kind: 'unfinished', snippet: STATUS, part: 'add-column', state: 'stopped at step 1 of 3' }, { kind: 'unfinished', snippet: STATUS, part: 'link-status', state: 'failed' }]);
    });

    test('4: a part of a snippet that is no longer in the project is named by the name that the ledger has', async () => {
        const ledger: Ledger = { snippets: [{ uid: 'X', name: '20250101-0900-old', state: 'failed' }], parts: [{ uid: 'X', snippet: '20250101-0900-old', part: 'p', state: 'failed', step: 1, steps: 1 }] };

        expect(await signs({ [STATUS]: snippet(STATUS, 'S', ...PARTS) }, ledger)).toEqual([{ kind: 'unfinished', snippet: '20250101-0900-old', part: 'p', state: 'failed' }]);
    });
});

// M7.5-AC-04
describe('The text of a sign', () => {
    test.each([
        [{ kind: 'skipped', snippet: STATUS, part: 'add-column' } as const, `${STATUS}, part add-column: the baseline skipped it, because its "when" was false. It runs on a database where the condition becomes true.`],
        [{ kind: 'repair-after', snippet: REPAIR, repairs: `${STATUS}, part link-status` } as const, `${REPAIR}: it comes after the baseline and asks whether ${STATUS}, part link-status ran, which the baseline has run. A repair is still to come.`],
        [{ kind: 'changed-later', snippet: STATUS, release: '1.2.1' } as const, `${STATUS}: the baseline has run it, and release 1.2.1, which the baseline has not reached, changes it.`],
        [{ kind: 'unfinished', snippet: STATUS, part: 'link-status', state: 'failed' } as const, `${STATUS}, part link-status: failed in the ledger of the baseline.`],
    ])('%j', (sign, text) => {
        expect(signText(sign)).toBe(text);
    });
});
