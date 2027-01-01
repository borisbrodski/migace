import { describe, expect, test } from 'vitest';
import { TODO } from '../../src/make/todos.js';

// M7.40-AC-06
describe('The todo of a copy for a table that loses columns to several tables', () => {
    const text = (among: string[] | undefined, alsoLost: string[] | undefined) =>
        TODO.copyFirst.text('payment', false, ['digits'], ['card'], ['insert into card (id, digits) select id, digits from payment'], false, { among, alsoLost });

    test('says that a copy of every row into each is hardly meant, and names the columns that may tell the rows apart', () => {
        expect(text(['card', 'cash'], ['dtype'])).toBe('Copy the rows first if their values move. payment loses digits, and card gets a column of the same name and type. '
            + 'A part before this one can copy them, such as "insert into card (id, digits) select id, digits from payment". '
            + 'payment loses columns to card and cash, and a copy of every row into each of them is hardly meant. '
            + 'payment also loses dtype, in a part behind the copies, which may tell which rows belong where, such as with a where behind the statement. '
            + 'Then take this todo away; take it away too if nothing is to copy');
    });

    test('names the other columns that go for one table too, and says nothing more without them', () => {
        expect(text(undefined, ['dtype', 'kind'])).toContain('such as "insert into card (id, digits) select id, digits from payment". '
            + 'payment also loses dtype and kind, in a part behind the copies, which may tell which rows belong where, such as with a where behind the statement. Then take');
        expect(text(['card', 'cash'], undefined)).toContain('is hardly meant. Then take this todo away');
        expect(text(undefined, undefined)).toBe(TODO.copyFirst.text('payment', false, ['digits'], ['card'], ['insert into card (id, digits) select id, digits from payment']));
    });
});

// M7.40-AC-08
describe('The todo of a copy that holds the rows it reads', () => {
    test('says why, and that the part is a native one, because MigQL has no such clause', () => {
        const held = 'A part before this one can copy them, such as "insert into card (id, digits) select id, digits from payment for key share". '
            + 'The statement holds the rows that it reads, so that a row which the application deletes meanwhile does not stop the copy; MigQL has no such clause, so write it as a native part. ';

        expect(TODO.copyFirst.text('payment', false, ['digits'], ['card'], ['insert into card (id, digits) select id, digits from payment for key share'], false, { held: true })).toContain(`${held}Then take this todo away`);
        expect(TODO.copyLinks.text('book', 'author_id', 'book_author', 'insert into book_author … for key share')).toContain('such as "insert into book_author … for key share". '
            + 'The statement holds the rows that it reads, so that a row which the application deletes meanwhile does not stop the copy; MigQL has no such clause, so write it as a native part. Then take');
    });
});

// M7.40-AC-05
describe('The todos of a link that moves', () => {
    test('say what goes and what comes, propose the statement, and say that many links cannot all become one', () => {
        expect(TODO.copyLinks.text('book', 'author_id', 'book_author', 'insert into book_author …')).toBe('Copy the links first if they stay. book loses author_id, a reference, and the new table book_author refers to both tables. '
            + 'A part before this one can copy them, such as "insert into book_author …". The statement holds the rows that it reads, so that a row which the application deletes meanwhile does not stop the copy; '
            + 'MigQL has no such clause, so write it as a native part. Then take this todo away; take it away too if nothing is to copy');
        expect(TODO.chooseLink.text('book_author', 'book', 'author_id', 'update book …')).toBe('Choose which link stays if the links move. book_author goes, and book gets the reference author_id. '
            + 'A row of book can have several links there and keeps one, so a copy has to choose, such as "update book …", which takes the smallest. Then take this todo away; take it away too if nothing is to copy');
    });
});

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
            partition: TODO.partition.text('sale_2027', 'comes'),
            largeObject: TODO.largeObject.text('customer', 'notes', 'oid', 'text'),
            copyLinks: TODO.copyLinks.text('book', 'author_id', 'book_author', 'insert into book_author (book_id, authors_id) select id, author_id from book where author_id is not null'),
            chooseLink: TODO.chooseLink.text('book_author', 'book', 'author_id', 'update book set author_id = (select min(o.authors_id) from book_author o where o.book_id = book.id)'),
            noParts: TODO.noParts.text(),
        };
        const kindOf = (text: string) => (Object.keys(TODO) as Array<keyof typeof TODO>).filter(kind => text.startsWith(TODO[kind].starts))
            .sort((one, other) => TODO[other].starts.length - TODO[one].starts.length)[0];

        for (const kind of Object.keys(written) as Array<keyof typeof TODO>) {
            expect(kindOf(written[kind]), written[kind]).toBe(kind);
        }
    });
});
