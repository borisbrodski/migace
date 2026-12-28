import { describe, expect, test } from 'vitest';
import { indexThatHoldsWritesUp } from '../../src/validation/index-that-holds-writes-up.js';

// M7.21-AC-19
describe('A statement of native SQL that builds an index while it holds every write to the table up', () => {
    test.each([
        ['create index ix_orders_note on orders (note)', 'an index'],
        ['CREATE UNIQUE INDEX ix_orders_note ON orders (note)', 'an index'],
        ['create index if not exists ix_orders_note on orders (lower(note)) where note is not null', 'an index'],
        ['alter table orders add constraint uq_orders_note unique (note)', 'a unique constraint'],
        ['alter table orders\n  add unique (note, id)', 'a unique constraint'],
        ['alter table only public.orders add column code varchar(10) unique', 'a unique constraint'],
        ['alter table orders add constraint pk_orders primary key (id)', 'a primary key'],
        ['alter table orders add primary key (id)', 'a primary key'],
        ['alter table orders add column id bigint generated always as identity primary key', 'a primary key'],
        ['-- the index of the notes\ncreate index ix_orders_note on orders (note)', 'an index'],
    ])('%s builds %s', (sql, what) => {
        expect(indexThatHoldsWritesUp(sql)).toBe(what);
    });

    test.each([
        ['create index concurrently ix_orders_note on orders (note)'],
        ['create unique index concurrently if not exists ix_orders_note on orders (note)'],
        ['alter table orders add constraint uq_orders_note unique using index ix_orders_note'],
        ['alter table orders add constraint pk_orders primary key using index ix_orders_id'],
        // A new table has no rows and nobody who writes to it.
        ['create table review (id bigint primary key, code text unique)'],
        ['alter table orders add column note text'],
        ['alter table orders add constraint ck_orders_note check (note <> \'unique\')'],
        ["update orders set note = 'create index ix on orders (note)'"],
        ["alter table orders add column kind text default 'unique'"],
        ["alter table orders add column kind text default 'a primary key'"],
        ['-- create index ix_orders_note on orders (note)\nselect 1'],
        ['/* alter table orders add primary key (id) */ select 1'],
        ['drop index ix_orders_note'],
        ['alter table orders drop constraint uq_orders_note'],
        ['comment on index ix_orders_note is \'the unique index of the notes\''],
    ])('%s builds none', sql => {
        expect(indexThatHoldsWritesUp(sql)).toBeUndefined();
    });
});
