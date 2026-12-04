import { describe, expect, test } from 'vitest';
import { isRanCondition, isWhenEntry, type Snippet } from '../../src/generated/ast.js';
import { partsOf } from '../../src/model/snippet.js';
import { createMigql, error, lines, partWhen } from '../support.js';

const ORDER_STATUS = lines(
    'migration: 20260518-1000-order-status',
    'parts:',
    '  - add-status-id:',
    '      do: alter table orders add column status_id bigint',
    '  - link-status:',
    '      do: update orders set status_id = 1 where status_id is null',
);

// M1-AC-19
describe('Linking: ran <snippet>.<part>', () => {
    test('the reference names the snippet without date and time, and is linked to the part', async () => {
        const { parse } = createMigql();
        const orderStatus = await parse(ORDER_STATUS);

        const repair = await parse(lines('repair: 20260622-0900-repair-order-status', ...partWhen('ran order-status.link-status from 1.2.0')));

        const condition = partsOf(repair.parseResult.value)[0].entries.filter(isWhenEntry)[0].condition;
        expect(isRanCondition(condition) && condition.part.ref).toBe(partsOf(orderStatus.parseResult.value)[1]);
    });

    test('the reference still works after the snippet was moved to another date', async () => {
        const { parse, parseMarked } = createMigql();
        await parse(ORDER_STATUS.replace('20260518-1000', '20260510-0800'));

        const parsed = await parseMarked(lines('repair: 20260622-0900-repair-order-status', ...partWhen('ran order-status.link-status')));

        expect(parsed).toHaveNoIssues();
    });

    test('a part of the same snippet can be named', async () => {
        const { parseMarked } = createMigql();

        const parsed = await parseMarked(lines(
            'migration: 20260518-1000-order-status', 'parts:', '  - first:', '      do: delete from t', '  - second:',
            '      when: ran order-status.first', '      do: delete from u',
        ));

        expect(parsed).toHaveNoIssues();
    });

    test('a snippet that does not exist is an error', async () => {
        const { parse, parseMarked } = createMigql();
        await parse(ORDER_STATUS);

        const parsed = await parseMarked(lines('repair: 20260622-0900-repair-order-status', ...partWhen('ran <<{|orders-status.link-status|}>>')));

        expect(parsed).toHaveDocumentIssues([
            error('No snippet is named "orders-status". Name the snippet without its date and time, then the part: <snippet>.<part>.', 0),
        ]);
    });

    test('a part that does not exist is an error that lists the parts of the snippet', async () => {
        const { parse, parseMarked } = createMigql();
        await parse(ORDER_STATUS);

        const parsed = await parseMarked(lines('repair: 20260622-0900-repair-order-status', ...partWhen('ran <<{|order-status.backfill|}>>')));

        expect(parsed).toHaveDocumentIssues([
            error('The snippet "order-status" has no part "backfill". Its parts: add-status-id, link-status.', 0),
        ]);
    });
});

describe('Linking: ran with former names', () => {
    const RENAMED = lines(
        'migration: 20260518-1000-order-status',
        'former-names: order-state',
        'parts:',
        '  - link-status:',
        '      former-names: [link-staus]',
        '      do: update orders set status_id = 1 where status_id is null',
    );

    // M4.5-AC-05, M4.5-AC-06
    test.each(['order-status.link-status', 'order-state.link-status', 'order-status.link-staus', 'order-state.link-staus'])(
        'ran %s finds the part, with no error and no warning', async reference => {
            const { parse, parseMarked } = createMigql();
            const orderStatus = await parse(RENAMED);

            const repair = await parseMarked(lines('repair: 20260622-0900-repair-order-status', ...partWhen(`ran ${reference}`)));

            expect(repair).toHaveNoIssues();
            const condition = partsOf(repair.document.parseResult.value as Snippet)[0].entries.filter(isWhenEntry)[0].condition;
            expect(isRanCondition(condition) && condition.part.ref).toBe(partsOf(orderStatus.parseResult.value as Snippet)[0]);
        });

    // M4.5-AC-07
    test('a part found by a former name that runs later is an error as well', async () => {
        const { parse, parseMarked } = createMigql();
        await parse(RENAMED);

        const parsed = await parseMarked(lines('migration: 20260401-0830-orders-index', ...partWhen('ran <<{|order-state.link-staus|}>>')));

        expect(parsed).toHaveDocumentIssues([
            error('"ran order-state.link-staus" names a part that runs later: the part "link-status" of 20260518-1000-order-status runs after ' +
                'the part "p" of 20260401-0830-orders-index. A part can only wait for a part that runs before it.', 0),
        ]);
    });
});
