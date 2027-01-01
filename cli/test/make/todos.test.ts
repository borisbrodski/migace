import { describe, expect, test } from 'vitest';
import { TODO } from '../../src/make/todos.js';

// M7.25-AC-06
describe('The texts of the todos that mig make writes', () => {
    test('every todo that mig make writes starts with the words of its kind, and of no kind with longer words', () => {
        const written: Record<keyof typeof TODO, string> = {
            tableRename: TODO.tableRename.text('orders', 'purchase'),
            sequenceRename: TODO.sequenceRename.text('customer_seq', 'client_seq'),
            sequenceStart: TODO.sequenceStart.text('numbers'),
            columnRename: TODO.columnRename.text('orders', 'note', 'remark'),
            removal: TODO.removal.text('column orders.note'),
            value: TODO.value.text('customer.loyalty_level'),
            type: TODO.type.text('orders', 'total_cents', 'integer', 'bigint'),
            timeZone: TODO.timeZone.text('orders', 'created_at', 'timestamp without time zone', 'timestamp with time zone'),
            computed: TODO.computed.text('book', 'price', 'price_cents / 100'),
            domain: TODO.domain.text('money', 'integer', 'bigint'),
            labels: TODO.labels.text('order_state', ['open', 'paid'], ['open', 'shipped']),
            copyFirst: TODO.copyFirst.text('customer', false, ['street', 'city'], ['address'], ['insert into address (street, city) select street, city from customer']),
            noParts: TODO.noParts.text(),
        };
        const kindOf = (text: string) => (Object.keys(TODO) as Array<keyof typeof TODO>).filter(kind => text.startsWith(TODO[kind].starts))
            .sort((one, other) => TODO[other].starts.length - TODO[one].starts.length)[0];

        for (const kind of Object.keys(written) as Array<keyof typeof TODO>) {
            expect(kindOf(written[kind]), written[kind]).toBe(kind);
        }
    });
});
