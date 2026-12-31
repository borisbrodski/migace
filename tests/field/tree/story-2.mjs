// story-2.mjs — a second, smaller tree, for what story.mjs lacks: a table split in two and joined again, a function and
// its trigger that change, two lines that both change the same table and even the same column, and an archive on the lower line.
//
//   1.x  1.0.0 ── 1.1.0 (split) ── 1.2.0 (function, trigger, an index on email) ── 1.3.0 (archived, phone)
//                   │                 └───────────────┐                              └──────┐
//   2.x             └── 2.0.0 (email renamed to mail) ─ 2.1.0 (has 1.2.0) ───────────────── 2.2.0 (has 1.3.0, joined again)
export async function LINES({ commit, merge, release, mig, git, read, write, said, TABLES, INDEXES, FUNCTIONS }) {
    mig(['baseline', '1.0.0']); git('add', '-A'); git('commit', '-q', '-m', 'The bookshop'); release('1.0.0');
    mig(['ha', 'enable', '--name', 'bookshop', '--relevant', '1.0.0', '--yes']);
    write('migace.yaml', read('migace.yaml').replace('  enabled: true\n', '  enabled: true\n  triggers: { allowed: [ trg_order_item_total ] }\n'));
    git('add', '-A'); git('commit', '-q', '-m', 'Rolling upgrades on');

    // Split: the day of the delivery gets a table of its own. The old column stays one release longer, and what the old
    // version writes there while both run is brought over in the phase finish.
    const move = 'insert into shipment (id, order_id, ship_by) select next value for bookshop_seq, o.id, o.ship_by from orders o where o.ship_by is not null and not exists (select 1 from shipment s where s.order_id = o.id)';
    commit({ id: 'shipment', at: '20260105-0900', title: 'split: orders.ship_by gets a table of its own, shipment', edits: [
        [TABLES, '', '\ncreate table shipment (\n  id       bigint not null,\n  order_id bigint not null references orders,\n  ship_by  date,\n  primary key (id)\n);'],
        [INDEXES, '', 'create index ix_shipment_order on shipment (order_id);']],
    hand: { 'move-ship-by': `
doc: Brings the day of the delivery into its own table

parts:
  - bring-over:
      doc: Copies the days that are there.
      do: ${move}
  - bring-the-rest:
      phase: finish
      doc: Copies what the version before wrote while both versions ran.
      do: ${move}

testdata:
  - table: orders
    fill: all` } });
    release('1.1.0');
    git('branch', '2.x');

    // The function and its trigger change. In a rolling upgrade a function gets a new name, and the trigger is replaced.
    commit({ id: 'order-total', at: '20260202-0900', title: 'the function of the trigger changes: a new one that leaves a right total alone', edits: [
        [FUNCTIONS, 'create function sum_order_total() returns trigger', 'create function keep_order_total() returns trigger'],
        [FUNCTIONS, 'set total_cents = (select coalesce(sum(cast(i.quantity as bigint) * i.price_cents), 0)\n                     from order_item i\n                     where i.order_id = o.id)\n  where o.id = coalesce(new.order_id, old.order_id);', 'set total_cents = (select coalesce(sum(cast(i.quantity as bigint) * i.price_cents), 0)\n                     from order_item i\n                     where i.order_id = o.id)\n  where o.id = coalesce(new.order_id, old.order_id)\n    and o.total_cents is distinct from (select coalesce(sum(cast(i.quantity as bigint) * i.price_cents), 0) from order_item i where i.order_id = o.id);'],
        [FUNCTIONS, 'execute function sum_order_total()', 'execute function keep_order_total()']] });
    commit({ id: 'email-index', at: '20260203-0900', title: 'a correction: an index on customer.email', edits: [[INDEXES, '', 'create index ix_customer_email on customer (email);']] });
    release('1.2.0');

    mig(['ha-baseline', '1.1.0']); mig(['baseline', '1.1.0', '--release', '1.1.0']); mig(['archive']);
    git('add', '-A'); git('commit', '-q', '-m', 'The baseline is 1.1.0; old snippets archived'); said.push('archive  1.x  the baseline is 1.1.0 now, its snippets are archived');
    commit({ id: 'phone', at: '20260302-0900', title: 'customer.phone', edits: [[TABLES, '  email         varchar(255),', '  email         varchar(255),\n  phone         varchar(30),']] });
    release('1.3.0');

    git('checkout', '-q', '2.x');
    commit({ id: 'mail', at: '20260216-0900', title: 'customer.email is renamed to mail', edits: [[TABLES, '  email         varchar(255),', '  mail          varchar(255),']] });
    release('2.0.0');

    // Both lines have changed the same column. The index of 1.2.0 stands on a name that 2.0.0 does not have.
    merge('1.2.0');
    if (process.env.STOP === 'merge') { return; }
    // What the messages of "mig test" lead to: schema/ names the column as this line has it, the snippet of 1.x runs only
    // where the old name is still there, and the index under the new name is a snippet of this line.
    const index = 'migrations/20260203-0900-email-index.migql.yaml';
    write(INDEXES, read(INDEXES).replace('create index ix_customer_email on customer (email);', 'create index ix_customer_mail on customer (mail);'));
    write(index, read(index).replace(/^(doc: .*\n)/m, '$1changed: The column is called mail from 2.0.0 on; a database that has the new name gets the index by a snippet of its own.\n').replace('      do: create index', '      when: column customer.email exists\n      do: create index'));
    commit({ id: 'mail-index', at: '20260330-0900', title: 'the index of the correction under the new name of the column', hand: { 'mail-index': `
doc: The index on the mail address, for the new name of the column

parts:
  - add-index:
      do: create index concurrently ix_customer_mail on customer (mail)` } });
    release('2.1.0');

    // The archive of the lower line comes with the merge; the column phone stands next to the renamed one.
    merge('1.3.0', { again: [[TABLES, '  mail          varchar(255),', '  mail          varchar(255),\n  phone         varchar(30),']] });
    if (process.env.STOP === 'archive') { return; }

    // Joined again: the day goes back into orders, and the table goes when nobody writes it any more.
    const back = 'update orders o set ship_by = (select max(s.ship_by) from shipment s where s.order_id = o.id) where exists (select 1 from shipment s where s.order_id = o.id and s.ship_by is not null)';
    commit({ id: 'joined', at: '20260420-0900', title: 'joined: shipment goes back into orders.ship_by', hand: { 'ship-by-back': `
doc: Brings the day of the delivery back into the order

parts:
  - bring-back:
      doc: Copies the days that are there.
      do: ${back}
  - bring-the-rest-back:
      phase: finish
      doc: Copies what the version before wrote while both versions ran.
      do: ${back}

testdata:
  - table: orders
    fill: required` } });
    commit({ id: 'no-shipment', at: '20260421-0900', title: 'the table shipment goes', edits: [
        [TABLES, /\ncreate table shipment \([\s\S]*?\n\);\n?/, ''], [INDEXES, 'create index ix_shipment_order on shipment (order_id);\n', '']] });
    release('2.2.0');
}
