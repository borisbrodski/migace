import { describe, expect, test } from 'vitest';
import { useServer } from './support.js';

const { bookshop, connect } = useServer();

interface Effect {
    /** The strongest lock that the statement holds on each table until its transaction ends. */
    locks: Record<string, string>;
    /** The tables that the statement rewrote: they have a new file. */
    rewritten: string[];
}

const TABLES = ['customer', 'book', 'orders', 'order_item'];

/**
 * What the statements do to the tables of the bookshop, seen from inside their transaction, which is then rolled back.
 * The statements before `---` prepare and are not looked at.
 */
async function effectOf(database: string, ...statements: string[]): Promise<Effect> {
    const client = await connect(database);
    const marker = statements.indexOf('---');
    const prepare = marker < 0 ? [] : statements.slice(0, marker);
    const measured = marker < 0 ? statements : statements.slice(marker + 1);
    const files = async () => Object.fromEntries((await client.query<{ name: string, file: string }>(
        `select relname as name, relfilenode::text as file from pg_class where relname = any($1) and relnamespace = 'public'::regnamespace`, [TABLES])).rows
        .map(row => [row.name, row.file]));
    try {
        await client.query('begin');
        for (const sql of prepare) {
            await client.query(sql);
        }
        await client.query('commit');
        const before = await files();
        await client.query('begin');
        for (const sql of measured) {
            await client.query(sql);
        }
        const locks = (await client.query<{ name: string, mode: string }>(`
            select c.relname as name, l.mode from pg_locks l join pg_class c on c.oid = l.relation
            where l.pid = pg_backend_pid() and l.granted and c.relname = any($1)`, [TABLES])).rows;
        const after = await files();
        await client.query('rollback');
        const strongest = (modes: string[]) => STRENGTH.filter(mode => modes.includes(mode)).at(-1)!;
        return {
            locks: Object.fromEntries(TABLES.filter(table => locks.some(lock => lock.name === table))
                .map(table => [table, strongest(locks.filter(lock => lock.name === table).map(lock => lock.mode))])),
            rewritten: TABLES.filter(table => after[table] !== before[table]),
        };
    } finally {
        await client.end();
    }
}

const STRENGTH = ['AccessShareLock', 'RowShareLock', 'RowExclusiveLock', 'ShareUpdateExclusiveLock', 'ShareLock', 'ShareRowExclusiveLock', 'ExclusiveLock', 'AccessExclusiveLock'];

/** Reads and writes go on, only other changes of the schema wait. */
const READ_WRITE = 'ShareUpdateExclusiveLock';
/** Blocks everybody, also those who only read. */
const ALL = 'AccessExclusiveLock';

// M5.6-AC-12: the claims of the sections "For administrators" about locks and rewrites, on the PostgreSQL of the tests (15 to 18).
describe('The locks and rewrites that the texts for administrators name', () => {
    test.each([
        ['alter-table-add-column without a default', ['alter table customer add column level varchar(10)'], { customer: ALL }, []],
        ['alter-table-add-column with a constant default', ["alter table customer add column level varchar(10) not null default 'BRONZE'"], { customer: ALL }, []],
        ['alter-table-add-column with a default computed for each row', ['alter table customer add column seen timestamp default clock_timestamp()'], { customer: ALL }, ['customer']],
        ['alter-table-drop-column', ['alter table customer drop column mail'], { customer: ALL }, []],
        ['alter-table-rename-column', ['alter table customer rename column mail to email'], { customer: ALL }, []],
        ['alter-table-alter-column, a new default', ["alter table customer alter column mail set default ''"], { customer: ALL }, []],
        ['alter-table-alter-column, set not null', ['alter table customer alter column mail drop not null', 'alter table book alter column title set not null'], { customer: ALL, book: ALL }, []],
        ['alter-table-alter-column, a longer varchar', ['alter table customer alter column mail type varchar(500)'], { customer: ALL }, []],
        ['alter-table-alter-column, integer to bigint', ['alter table order_item alter column price_cents type bigint'], { order_item: ALL }, ['order_item']],
        ['column-ensure, a numeric with a larger precision and the same scale',
            ['alter table book add column weight numeric(8, 2)', '---', 'alter table book alter column weight type numeric(12, 2)'], { book: ALL }, []],
        ['alter-table-add-constraint, a check', ['alter table book add constraint ck_stock check (stock >= 0)'], { book: ALL }, []],
        ['alter-table-add-constraint, unique', ['alter table customer add constraint uq_customer_mail unique (mail)'], { customer: ALL }, []],
        ['alter-table-add-constraint, a foreign key', ['alter table order_item add constraint fk_item_book foreign key (book_id) references book'],
            { order_item: 'ShareRowExclusiveLock', book: 'ShareRowExclusiveLock' }, []],
        ['constraint-add-check and column-set-not-null, step 1: not valid', ['alter table book add constraint ck_stock check (stock >= 0) not valid'], { book: ALL }, []],
        ['constraint-add-check and column-set-not-null, step 2: validate',
            ['alter table book add constraint ck_stock check (stock >= 0) not valid', '---', 'alter table book validate constraint ck_stock'], { book: READ_WRITE }, []],
        ['constraint-add-foreign-key, step 1: not valid', ['alter table order_item add constraint fk_item_book foreign key (book_id) references book not valid'],
            { order_item: 'ShareRowExclusiveLock', book: 'ShareRowExclusiveLock' }, []],
        ['constraint-add-foreign-key, step 2: validate',
            ['alter table order_item add constraint fk_item_book foreign key (book_id) references book not valid', '---', 'alter table order_item validate constraint fk_item_book'],
            { order_item: READ_WRITE, book: 'RowShareLock' }, []],
        ['create-index', ['create index ix_book_title on book (title)'], { book: 'ShareLock' }, []],
        ['drop-index', ['create index ix_book_title on book (title)', '---', 'drop index ix_book_title'], { book: ALL }, []],
        ['create-table with a foreign key', ['create table scratch (id bigint, book_id bigint references book)'], { book: 'ShareRowExclusiveLock' }, []],
        ['drop-table', ['create table scratch (id bigint)', '---', 'drop table scratch'], {}, []],
        ['update', ['update book set stock = stock'], { book: 'RowExclusiveLock' }, []],
        ['delete', ['delete from order_item where quantity < 0'], { order_item: 'RowExclusiveLock' }, []],
        ['insert-select', ['create table scratch (id bigint)', '---', 'insert into scratch select id from book'], { book: 'AccessShareLock' }, []],
        ['upsert', ['alter table book add constraint uq_book_title unique (title)', '---',
            "insert into book values (1, 'x', 'y', 1, 1) on conflict (id) do update set stock = excluded.stock"], { book: 'RowExclusiveLock' }, []],
        ['question-table-has-rows', ['select exists (select 1 from book)'], { book: 'AccessShareLock' }, []],
    ] as Array<[string, string[], Record<string, string>, string[]]>)('%s', async (_, statements, locks, rewritten) => {
        expect(await effectOf(await bookshop(), ...statements)).toEqual({ locks, rewritten });
    });
});
