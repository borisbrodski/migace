// cases.mjs — the cases of both-write.mjs. A case is data: two schemas, the parts between them, and who writes what.

const table = (...columns) => `create table customer (\n  id bigint not null,\n  ${columns.map(each => `${each},`).join('\n  ')}\n  primary key (id)\n);\n`;
const rows = '  - table: customer\n    fill: all\n  - table: customer\n    fill: required\n';
const ask = "select id || ' ' || coalesce(email::text, 'null') from customer order by id";

/** A rename of mail to email. What differs is the column, what the new one has besides, and the values. */
function rename(name, type, { more = [], newType = type, before = '', after = '', values, old, young, expect, ...rest }) {
    const [a, b] = values;
    return {
        name, before: table(`mail ${type}`) + before, after: table(`email ${newType}`) + after,
        parts: `  - rename-mail:\n      column-rename: { table: customer, from: mail, to: email }\n      new-column:\n        - alter table customer add column email ${newType}\n${more.map(each => `        - ${each}\n`).join('')}`,
        testdata: rows,
        seed: `insert into customer (id, mail) values (1, ${a}), (2, ${a}), (3, ${a});`,
        old: old ?? [`update customer set mail = ${b} where id = 1`, `insert into customer (id, mail) values (11, ${b})`],
        young: young ?? [`update customer set email = ${b} where id = 2`, `insert into customer (id, email) values (12, ${b})`],
        ask, expect, ...rest,
    };
}

/** Two renames in a row, each in its release, and a database that takes both at once: first > second > third. */
function chain(name, first, second, third, type = 'varchar(100)') {
    const one = (from, to) => `  - rename-${from}:\n      column-rename: { table: customer, from: ${from}, to: ${to} }\n      new-column:\n        - alter table customer add column ${to} ${type}\n`;
    return {
        name, before: table(`${first} ${type}`), after: table(`${second} ${type}`), parts: one(first, second), testdata: rows,
        then: { after: table(`${third} ${type}`), parts: one(second, third), testdata: rows },
        seed: `insert into customer (id, ${first}) values (1, 'a'), (2, 'a'), (3, 'a');`,
        old: [`update customer set ${first} = 'b' where id = 1`, `insert into customer (id, ${first}) values (11, 'b')`],
        young: [`update customer set ${third} = 'b' where id = 2`, `insert into customer (id, ${third}) values (12, 'b')`],
        ask: `select id || ' ' || coalesce(${third}, 'null') from customer order by id`, expect: ['1 b', '2 b', '3 a', '11 b', '12 b'],
        reads: [['new', `select string_agg(coalesce(${third}, 'null'), ' ' order by id) from customer where id in (1, 11)`, 'b b'], ['old', `select string_agg(coalesce(${first}, 'null'), ' ' order by id) from customer where id in (2, 12)`, 'b b']],
    };
}

const orders = (...columns) => `create table orders (\n  id bigint not null,\n  ${columns.map(each => `${each},`).join('\n  ')}\n  primary key (id)\n);\n`;
const shipment = 'create table shipment (\n  order_id bigint not null,\n  ship_by date,\n  primary key (order_id),\n  constraint fk_shipment_order foreign key (order_id) references orders\n);\n';
const makeShipment = `  - make-shipment:
      do: |
        create table shipment (order_id bigint not null, ship_by date, primary key (order_id))
  - make-fk:
      constraint-add-foreign-key: { name: fk_shipment_order, table: shipment, columns: order_id, references: orders }
  - copy-ship-by:
      do: insert into shipment (order_id, ship_by) select id, ship_by from orders
`;
// The test rows are those that "mig make" writes for this split.
const splitRows = ['all', 'required'].map((fill, i) => `  - table: orders\n    fill: ${fill}\n  - table: orders\n    as: orders_${i + 1}\n    fill: ${fill}\n  - table: shipment\n    fill: ${fill}\n    row: { order_id: orders_${i + 1}.id }\n`).join('');

/** The day of an order moves to a table of its own, in one rolling upgrade. "again" is what finish does before the drop. */
const split = (name, again, rest) => ({
    name, before: orders('note varchar(20)', 'ship_by date'), after: orders('note varchar(20)') + shipment, testdata: splitRows,
    parts: `${makeShipment}${again}  - drop-ship-by:\n      phase: finish\n      do: alter table orders drop column ship_by\n`,
    seed: "insert into orders (id, ship_by) values (1, '2027-01-01'), (2, '2027-01-01'), (3, '2027-01-01');",
    ask: "select o.id || ' ' || coalesce(s.ship_by::text, 'null') from orders o left join shipment s on s.order_id = o.id order by o.id", ...rest,
});
const AGAIN = `  - copy-ship-by-again:
      phase: finish
      native:
        postgresql: |
          insert into shipment (order_id, ship_by) select id, ship_by from orders
          on conflict (order_id) do update set ship_by = excluded.ship_by where shipment.ship_by is distinct from excluded.ship_by
`;

/** A data part in portions, by a key of this type: five rows, two in a portion. */
const batchBy = (name, type, keys) => ({
    name: `batch-by-${name}`, before: table('email varchar(100)').replace('id bigint', `id ${type}`), after: table('email varchar(100)').replace('id bigint', `id ${type}`), testdata: '',
    parts: '  - lower-email:\n      do: update customer set email = lower(email) where email <> lower(email)\n      batch: 2 by id\n',
    seed: `insert into customer (id, email) values ${keys.map((key, i) => `(${key}, 'X${i}')`).join(', ')};`, old: [], young: [],
    ask: 'select email from customer order by email', expect: keys.map((_, i) => `x${i}`),
});

export const CASES = [
    // The play against itself: the ordinary rename has to hold.
    rename('rename', 'varchar(100) not null', { values: ["'a'", "'b'"], expect: ['1 b', '2 b', '3 a', '11 b', '12 b'] }),
    // Values that PostgreSQL calls equal although they are not the same.
    rename('rename-numeric-scale', 'numeric', { values: ['1.0', '1.00'], expect: ['1 1.00', '2 1.00', '3 1.0', '11 1.00', '12 1.00'] }),
    // Types without an equality.
    rename('rename-json', 'json', { values: [`'{"a":1}'`, `'{"a":2}'`], expect: ['1 {"a":2}', '2 {"a":2}', '3 {"a":1}', '11 {"a":2}', '12 {"a":2}'] }),
    rename('rename-jsonb', 'jsonb', { values: [`'{"a":1}'`, `'{"a":2}'`], expect: ['1 {"a": 2}', '2 {"a": 2}', '3 {"a": 1}', '11 {"a": 2}', '12 {"a": 2}'] }),
    // The new column is stricter than the old one. The old version knows nothing of it.
    rename('rename-with-a-new-check', 'varchar(100)', { more: ["alter table customer add constraint ck_email check (email like '%@%')"], after: "alter table customer add constraint ck_email check (email like '%@%');\n",
        values: ["'a@x'", "'b@x'"], old: ["insert into customer (id, mail) values (11, 'no address')"], young: [], expect: ['1 a@x', '2 a@x', '3 a@x', '11 no address'] }),
    rename('rename-with-a-new-unique', 'varchar(100)', { more: ['alter table customer add constraint uq_email unique (email)'], after: 'alter table customer add constraint uq_email unique (email);\n',
        values: ["'a'", "'b'"], seed: "insert into customer (id, mail) values (1, 'a'), (2, 'b');", old: ["insert into customer (id, mail) values (11, 'a')"], young: [], expect: ['1 a', '2 b', '11 a'] }),
    rename('rename-to-mandatory', 'varchar(100)', { newType: 'varchar(100) not null',
        values: ["'a'", "'b'"], old: ['insert into customer (id, mail) values (11, null)', 'update customer set mail = null where id = 1'], young: [], expect: ['1 null', '2 a', '3 a', '11 null'] }),
    // The new column is looser than the old one. The new version may use that from start on.
    rename('rename-to-optional', 'varchar(100) not null', { newType: 'varchar(100)',
        values: ["'a'", "'b'"], old: [], young: ['insert into customer (id, email) values (12, null)', 'update customer set email = null where id = 2'], expect: ['1 a', '2 null', '3 a', '12 null'] }),
    rename('rename-without-the-unique', 'varchar(100)', { before: 'alter table customer add constraint uq_mail unique (mail);\n',
        values: ["'a'", "'b'"], seed: "insert into customer (id, mail) values (1, 'a'), (2, 'b');", old: [], young: ["insert into customer (id, email) values (12, 'a')"], expect: ['1 a', '2 b', '12 a'] }),
    rename('rename-with-a-looser-check', 'varchar(100)', { before: "alter table customer add constraint ck_mail check (mail <> 'c');\n", more: ["alter table customer add constraint ck_mail check (email <> 'd')"], after: "alter table customer add constraint ck_mail check (email <> 'd');\n",
        values: ["'a'", "'b'"], old: [], young: ["insert into customer (id, email) values (12, 'c')"], expect: ['1 a', '2 a', '3 a', '12 c'] }),
    // The new column gets a check that every row of the proof passes, and the old version may write what it refuses.
    { name: 'rename-with-a-check-the-rows-pass', before: table('stock integer'), after: table('pieces integer') + 'alter table customer add constraint ck_pieces check (pieces >= 0);\n', testdata: rows,
      parts: '  - rename-stock:\n      column-rename: { table: customer, from: stock, to: pieces }\n      new-column:\n        - alter table customer add column pieces integer\n        - alter table customer add constraint ck_pieces check (pieces >= 0)\n',
      seed: 'insert into customer (id, stock) values (1, 5), (2, 5);', old: ['update customer set stock = -1 where id = 1', 'insert into customer (id, stock) values (11, -1)'], young: [],
      ask: "select id || ' ' || pieces from customer order by id", expect: ['1 -1', '2 5', '11 -1'] },
    chain('two-renames-a-b-c', 'a_mail', 'b_mail', 'c_mail'),
    chain('two-renames-c-b-a', 'c_mail', 'b_mail', 'a_mail'),
    chain('two-renames-a-b-c-mandatory', 'a_mail', 'b_mail', 'c_mail', 'varchar(100) not null'),
    chain('two-renames-c-b-a-mandatory', 'c_mail', 'b_mail', 'a_mail', 'varchar(100) not null'),
    chain('two-renames-mail-email-address', 'mail', 'email', 'address'),
    split('split', '', { old: ["update orders set ship_by = '2027-02-02' where id = 1", "insert into orders (id, ship_by) values (11, '2027-02-02')"], young: [], expect: ['1 2027-02-02', '2 2027-01-01', '3 2027-01-01', '11 2027-02-02'] }),
    split('split-second-copy', AGAIN, { old: ["update orders set ship_by = '2027-02-02' where id = 1", "insert into orders (id, ship_by) values (11, '2027-02-02')"], young: [], expect: ['1 2027-02-02', '2 2027-01-01', '3 2027-01-01', '11 2027-02-02'] }),
    split('split-second-copy-both-write', AGAIN, { old: ["update orders set ship_by = '2027-02-02' where id = 1"],
        young: ["update shipment set ship_by = '2027-03-03' where order_id = 2", 'insert into orders (id) values (12)', "insert into shipment (order_id, ship_by) values (12, '2027-03-03')"], expect: ['1 2027-02-02', '2 2027-03-03', '3 2027-01-01', '12 2027-03-03'] }),
    // The new version writes both places, as "Moving columns" asks of the first of two releases: the old column stays the one that counts.
    split('split-second-copy-new-version-writes-both', AGAIN, { old: ["update orders set ship_by = '2027-02-02' where id = 1"],
        young: ["update orders set ship_by = '2027-03-03' where id = 2; update shipment set ship_by = '2027-03-03' where order_id = 2", "insert into orders (id, ship_by) values (12, '2027-03-03'); insert into shipment (order_id, ship_by) values (12, '2027-03-03')"], expect: ['1 2027-02-02', '2 2027-03-03', '3 2027-01-01', '12 2027-03-03'] }),
    // A trigger of the author in schema/ carries what the old version writes. The column stays; a later release drops both.
    { name: 'split-with-a-trigger', before: orders('note varchar(20)', 'ship_by date'), after: orders('note varchar(20)', 'ship_by date') + shipment, testdata: splitRows, parts: makeShipment,
      objectsAfter: { '120-carry.sql': `create function carry_ship_by() returns trigger language plpgsql as $$
begin
  insert into shipment (order_id, ship_by) values (new.id, new.ship_by) on conflict (order_id) do update set ship_by = excluded.ship_by;
  return null;
end $$;
create trigger carry_ship_by_insert after insert on orders for each row when (new.ship_by is not null) execute function carry_ship_by();
create trigger carry_ship_by_update after update of ship_by on orders for each row when (new.ship_by is distinct from old.ship_by) execute function carry_ship_by();
` },
      seed: "insert into orders (id, ship_by) values (1, '2027-01-01'), (2, '2027-01-01'), (3, '2027-01-01');",
      old: ["update orders set ship_by = '2027-02-02' where id = 1", "insert into orders (id, ship_by) values (11, '2027-02-02')"],
      young: ["update shipment set ship_by = '2027-03-03' where order_id = 2", 'insert into orders (id) values (12)', "insert into shipment (order_id, ship_by) values (12, '2027-03-03')"],
      ask: "select o.id || ' ' || coalesce(s.ship_by::text, 'null') from orders o left join shipment s on s.order_id = o.id order by o.id", expect: ['1 2027-02-02', '2 2027-03-03', '3 2027-01-01', '11 2027-02-02', '12 2027-03-03'] },
    split('split-and-the-old-version-deletes', AGAIN, { old: ['delete from orders where id = 1'], young: [], expect: ['2 2027-01-01', '3 2027-01-01'] }),
    // What helps: the reference goes with the row, or comes in finish.
    split('split-and-deletes-cascade', AGAIN, { after: orders('note varchar(20)') + shipment.replace('references orders', 'references orders on delete cascade'),
        parts: `${makeShipment.replace(/  - make-fk:\n.*\n/, "  - make-fk:\n      do: alter table shipment add constraint fk_shipment_order foreign key (order_id) references orders on delete cascade\n")}${AGAIN}  - drop-ship-by:\n      phase: finish\n      do: alter table orders drop column ship_by\n`,
        old: ['delete from orders where id = 1'], young: [], expect: ['2 2027-01-01', '3 2027-01-01'] }),
    split('split-and-deletes-reference-in-finish', AGAIN, { parts: `${makeShipment.replace(/  - make-fk:\n.*\n/, '')}${AGAIN}  - make-fk:\n      phase: finish\n      constraint-add-foreign-key: { name: fk_shipment_order, table: shipment, columns: order_id, references: orders }\n  - drop-ship-by:\n      phase: finish\n      do: alter table orders drop column ship_by\n`,
        old: ['delete from orders where id = 1'], young: [], expect: ['2 2027-01-01', '3 2027-01-01'] }),
    // The same without a copy: a new table that refers to an old one, and the new version writes the first row into it.
    { name: 'new-table-and-the-old-version-deletes', before: orders('note varchar(20)'), after: orders('note varchar(20)') + shipment, testdata: splitRows, parts: makeShipment.replace(/  - copy-ship-by:\n.*\n/, ''),
      seed: 'insert into orders (id) values (1), (2);', old: [], young: ["insert into shipment (order_id, ship_by) values (1, '2027-03-03')"], late: ['delete from orders where id = 1'],
      ask: 'select id::text from orders order by id', expect: ['2'] },
    // The new column is mandatory from finish on; the rows are filled in start.
    { name: 'mandatory-in-finish', before: table('level varchar(10)'), after: table('level varchar(10) not null'), testdata: rows,
      parts: "  - fill-level:\n      do: update customer set level = 'BRONZE' where level is null\n  - level-mandatory:\n      phase: finish\n      column-set-not-null: { table: customer, column: level }\n",
      seed: "insert into customer (id, level) values (1, 'GOLD'), (2, null);", old: ['insert into customer (id, level) values (11, null)'], young: [],
      ask: "select id || ' ' || coalesce(level, 'null') from customer order by id", expect: ['1 GOLD', '2 BRONZE', '11 BRONZE'] },
    // A table goes, and its column comes back into the other one: the join of "Moving columns".
    { name: 'join', before: orders('note varchar(20)') + shipment, after: orders('note varchar(20)', 'ship_by date'),
      testdata: '  - table: orders\n    fill: all\n  - table: orders\n    fill: required\n',
      parts: '  - add-ship-by:\n      do: alter table orders add column ship_by date\n  - copy-ship-by:\n      do: update orders set ship_by = (select o.ship_by from shipment o where o.order_id = orders.id)\n  - drop-shipment:\n      phase: finish\n      do: drop table shipment\n',
      seed: "insert into orders (id) values (1), (2), (3), (4); insert into shipment (order_id, ship_by) values (1, '2027-01-01'), (2, '2027-01-01'), (3, '2027-01-01');",
      old: ["update shipment set ship_by = '2027-02-02' where order_id = 1", "insert into shipment (order_id, ship_by) values (4, '2027-02-02')", 'delete from shipment where order_id = 3'], young: ["update orders set ship_by = '2027-03-03' where id = 2"],
      ask: "select id || ' ' || coalesce(ship_by::text, 'null') from orders order by id", expect: ['1 2027-02-02', '2 2027-03-03', '3 null', '4 2027-02-02'] },
    // The type changes in place: wider, and to another kind.
    { name: 'type-wider-in-place', before: table('email varchar(20)'), after: table('email varchar(100)'), testdata: rows, parts: '  - widen:\n      do: alter table customer alter column email type varchar(100)\n',
      seed: "insert into customer (id, email) values (1, 'a'), (2, 'a');", old: ["update customer set email = 'b' where id = 1"], young: ["update customer set email = repeat('x', 60) where id = 2"],
      ask: "select id || ' ' || email from customer order by id", expect: ['1 b', `2 ${'x'.repeat(60)}`] },
    { name: 'type-integer-to-bigint-in-place', before: table('email integer'), after: table('email bigint'), testdata: rows, parts: '  - widen:\n      do: alter table customer alter column email type bigint\n',
      seed: 'insert into customer (id, email) values (1, 1), (2, 1);', old: ['update customer set email = 2 where id = 1'], young: ['update customer set email = 5000000000 where id = 2'], ask, expect: ['1 2', '2 5000000000'] },
    // A constant of an enum gets another name: the rows are changed in start, the check goes from one list to the other.
    { name: 'enum-constant-renamed', repair: "update customer set email = 'PREMIUM' where email = 'GOLD'", before: table("email varchar(20) constraint customer_email_check check (email <> 'PREMIUM')"), after: table("email varchar(20) constraint customer_email_check check (email <> 'GOLD')"), testdata: rows,
      parts: "  - drop-check:\n      do: alter table customer drop constraint customer_email_check\n  - convert:\n      do: update customer set email = 'PREMIUM' where email = 'GOLD'\n  - new-check:\n      phase: finish\n      constraint-add-check:\n        name: customer_email_check\n        table: customer\n        check: email <> 'GOLD'\n",
      seed: "insert into customer (id, email) values (1, 'GOLD'), (2, 'SILVER');", old: ["update customer set email = 'GOLD' where id = 2", "insert into customer (id, email) values (11, 'GOLD')"], young: ["insert into customer (id, email) values (12, 'PREMIUM')"], ask, expect: ['1 PREMIUM', '2 PREMIUM', '11 PREMIUM', '12 PREMIUM'] },
    { name: 'enum-constant-renamed-converted-again', before: table("email varchar(20) constraint customer_email_check check (email <> 'PREMIUM')"), after: table("email varchar(20) constraint customer_email_check check (email <> 'GOLD')"), testdata: rows,
      parts: "  - drop-check:\n      do: alter table customer drop constraint customer_email_check\n  - convert:\n      do: update customer set email = 'PREMIUM' where email = 'GOLD'\n  - convert-again:\n      phase: finish\n      do: update customer set email = 'PREMIUM' where email = 'GOLD'\n  - new-check:\n      phase: finish\n      constraint-add-check:\n        name: customer_email_check\n        table: customer\n        check: email <> 'GOLD'\n",
      seed: "insert into customer (id, email) values (1, 'GOLD'), (2, 'SILVER');", old: ["update customer set email = 'GOLD' where id = 2", "insert into customer (id, email) values (11, 'GOLD')"], young: ["insert into customer (id, email) values (12, 'PREMIUM')"], ask, expect: ['1 PREMIUM', '2 PREMIUM', '11 PREMIUM', '12 PREMIUM'] },
    // A repair of the values in portions, in start. The old version goes on writing them the old way.
    { name: 'values-made-uniform-in-batches', before: table('email varchar(100)'), after: table('email varchar(100)'), testdata: '',
      parts: "  - lower-email:\n      batch: 20000 by id\n      do: update customer set email = lower(email) where email <> lower(email)\n",
      seed: "insert into customer (id, email) values (1, 'Anna'), (2, 'Bert');", old: ["update customer set email = 'Bert' where id = 2", "insert into customer (id, email) values (11, 'Carl')"], young: [], ask, expect: ['1 anna', '2 bert', '11 carl'] },
    // A rename, and the next release changes something about the new column. The database takes both at once.
    { name: 'rename-then-mandatory', before: table('mail varchar(100)'), after: table('email varchar(100)'), testdata: rows,
      parts: '  - rename-mail:\n      column-rename: { table: customer, from: mail, to: email }\n      new-column:\n        - alter table customer add column email varchar(100)\n',
      then: { after: table('email varchar(100) not null'), testdata: rows, parts: "  - fill:\n      do: update customer set email = 'none' where email is null\n  - mandatory:\n      phase: finish\n      column-set-not-null: { table: customer, column: email }\n" },
      seed: "insert into customer (id, mail) values (1, 'a'), (2, null);", old: ["update customer set mail = 'b' where id = 1", "insert into customer (id, mail) values (11, 'b')"], young: ["insert into customer (id, email) values (12, 'b')"], ask, expect: ['1 b', '2 none', '11 b', '12 b'] },
    { name: 'rename-then-drop', before: orders('note varchar(20)', 'due date'), after: orders('note varchar(20)', 'ship_by date'), testdata: '  - table: orders\n    fill: all\n  - table: orders\n    fill: required\n',
      parts: '  - rename-due:\n      column-rename: { table: orders, from: due, to: ship_by }\n      new-column:\n        - alter table orders add column ship_by date\n',
      then: { after: orders('note varchar(20)'), testdata: '  - table: orders\n    fill: all\n', parts: '  - drop-ship-by:\n      do: alter table orders drop column ship_by\n' },
      seed: "insert into orders (id, due) values (1, '2027-01-01');", old: ["update orders set due = '2027-02-02' where id = 1", "insert into orders (id, due) values (11, '2027-02-02')"], young: ['insert into orders (id) values (12)'],
      reads: [['old', "select string_agg(due::text, ' ' order by id) from orders where id in (1, 11)", '2027-02-02 2027-02-02']], ask: 'select id::text from orders order by id', expect: ['1', '11', '12'] },
    batchBy('bigint', 'bigint', [1, 2, 3, 4, 5]),
    batchBy('uuid', 'uuid', [1, 2, 3, 4, 5].map(n => `'0000000${n}-0000-4000-8000-000000000000'`)),
    batchBy('varchar', 'varchar(20)', ["'b'", "'B'", "'a-1'", "'a 1'", "'\u00e4'"]),
    batchBy('numeric', 'numeric(19,2)', [1.5, 2, 3, 4, 5]),
    batchBy('timestamp', 'timestamp(6)', [1, 2, 3, 4, 5].map(n => `'2027-01-01 00:00:00.00000${n}'`)),
    batchBy('timestamptz', 'timestamp(6) with time zone', [1, 2, 3, 4, 5].map(n => `'2027-01-01 00:00:00.00000${n}+00'`)),
    batchBy('date', 'date', [1, 2, 3, 4, 5].map(n => `'2027-01-0${n}'`)),
];
