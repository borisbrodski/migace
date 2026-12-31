// story.mjs — two years of the bookshop: what each commit changes, on which line, and when a line is merged into the next.
//
//   1.x  1.0.0 ── 1.1.0 ── 1.2.0 ── 1.3.0
//                   │         └──────────┐ └─────────┐        1.3.0 has the correction "discount", which 2.1.0 lacks
//   2.x             └── 2.0.0 ─── 2.1.0 (has 1.2.0) ── 2.2.0 (has 1.3.0) ── 2.3.0
//                                   │                    └──────┐             └──┐
//   3.x                             └── 3.0.0 ────────────── 3.1.0 (has 2.2.0) ─ 3.2.0 (has 2.3.0) ── 3.3.0 ── 3.4.0 (archived up to 2.0.0)
export async function LINES({ commit, merge, release, mig, git, read, write, said, TABLES, INDEXES, VIEWS, FUNCTIONS }) {
    // --- 1.x ---------------------------------------------------------------------------
    mig(['baseline', '1.0.0']); git('add', '-A'); git('commit', '-q', '-m', 'The bookshop'); release('1.0.0');
    mig(['ha', 'enable', '--name', 'bookshop', '--relevant', '1.0.0', '--yes']);
    // The trigger of the shop is right for the old and the new version alike: it writes the same total for both.
    write('migace.yaml', read('migace.yaml').replace('  enabled: true\n', '  enabled: true\n  triggers: { allowed: [ trg_order_item_total ] }\n'));
    git('add', '-A'); git('commit', '-q', '-m', 'Rolling upgrades on');

    commit({ id: 'notes', at: '20260105-0900', title: 'customer.notes with an index', edits: [
        [TABLES, '  loyalty_level varchar(10)   not null,', '  loyalty_level varchar(10)   not null,\n  notes         varchar(500),'],
        [INDEXES, '', 'create index ix_customer_notes on customer (notes);']] });
    commit({ id: 'supplier', at: '20260112-0900', title: 'the table supplier, and book.supplier_id that refers to it', edits: [
        [TABLES, 'create table customer (', 'create table supplier (\n  id   bigint       not null,\n  name varchar(100) not null,\n  primary key (id)\n);\n\ncreate table customer ('],
        [TABLES, '  stock       integer       not null,', '  stock       integer       not null,\n  supplier_id bigint references supplier,'],
        [INDEXES, '', 'create index ix_book_supplier on book (supplier_id);']] });
    release('1.1.0');
    git('branch', '2.x');

    // A longer review_text was meant here. No rolling upgrade can carry it: 2026-12-31-longer-varchar-goes-in-a-circle.md.
    commit({ id: 'headline', at: '20260202-0900', title: 'review.headline', edits: [
        [TABLES, '  review_text varchar(2000),', '  review_text varchar(2000),\n  headline    varchar(200),']] });
    commit({ id: 'stock-default', at: '20260209-0900', title: 'book.stock has a default', edits: [
        [TABLES, '  stock       integer       not null,', '  stock       integer       not null default 0,']] });
    release('1.2.0');

    commit({ id: 'discount', at: '20260302-0900', title: 'a correction: order_item.discount_cents with a default and a check', edits: [
        [TABLES, '  quantity    integer       not null,', '  quantity    integer       not null,\n  discount_cents integer    not null default 0,'],
        [INDEXES, '', 'alter table order_item add constraint ck_order_item_discount check (discount_cents >= 0);']] });
    commit({ id: 'order-date-index', at: '20260309-0900', title: 'an index on orders.created_at', edits: [[INDEXES, '', 'create index ix_orders_created on orders (created_at);']] });
    release('1.3.0');

    // --- 2.x: begun at 1.1.0 --------------------------------------------------------------
    git('checkout', '-q', '2.x');
    commit({ id: 'written-by', at: '20260216-0900', title: 'book.author is renamed to written_by', edits: [
        [TABLES, '  author      varchar(200)  not null,', '  written_by  varchar(200)  not null,']] });
    commit({ id: 'no-ship-by', at: '20260217-0900', title: 'orders.ship_by goes', edits: [[TABLES, '  ship_by     date,\n', '']] });
    commit({ id: 'currency', at: '20260218-0900', title: 'orders.currency, mandatory with a default', edits: [
        [TABLES, '  total_cents bigint        not null,', '  total_cents bigint        not null,\n  currency    varchar(3)    not null default \'EUR\',']] });
    release('2.0.0');

    merge('1.2.0', { again: [[TABLES, '  stock       integer       not null,', '  stock       integer       not null default 0,'], [TABLES, '  review_text varchar(2000),', '  review_text varchar(2000),\n  headline    varchar(200),']] });
    commit({ id: 'view-by-currency', at: '20260320-0900', title: 'a view of the totals under a new name, with the currency', edits: [
        [VIEWS, '', '\ncreate view v_currency_totals as\n  select o.customer_id, o.currency, sum(o.total_cents) as total_cents\n  from orders o\n  group by o.customer_id, o.currency;']] });
    release('2.1.0');
    git('branch', '3.x');

    // The correction of 1.3.0 comes only now, with snippets that sort before those that 2.1.0 has shipped.
    merge('1.3.0', { again: [
        [TABLES, '  quantity    integer       not null,', '  quantity    integer       not null,\n  discount_cents integer    not null default 0,'],
        [INDEXES, '', 'alter table order_item add constraint ck_order_item_discount check (discount_cents >= 0);'],
        [INDEXES, '', 'create index ix_orders_created on orders (created_at);']] });
    commit({ id: 'fill-notes', at: '20260406-0900', title: 'a data part in portions: every customer gets a note', hand: { 'fill-notes': `
doc: Gives every customer without a note one, from the loyalty level

parts:
  - fill:
      doc: Writes customer.notes where it is empty, 5000 customers at a time, each portion committed on its own.
      do: update customer set notes = 'level ' || loyalty_level where notes is null
      batch: 5000 by id

testdata:
  - table: customer
    fill: required
    row: { loyalty_level: 'GOLD' }` } });
    commit({ id: 'title-check', at: '20260413-0900', title: 'a check on book.title', edits: [[INDEXES, '', "alter table book add constraint ck_book_title check (title <> '');"]] });
    release('2.2.0');

    commit({ id: 'status-name', at: '20260504-0900', title: 'a unique constraint on order_status.label', edits: [
        [TABLES, '  constraint uq_order_status_code unique (code)', '  constraint uq_order_status_code unique (code),\n  constraint uq_order_status_label unique (label)']] });
    commit({ id: 'reminder', at: '20260511-0900', title: 'a table whose snippet has a part with a when', edits: [
        [TABLES, '', '\ncreate table reminder (\n  id          bigint       not null,\n  customer_id bigint       not null references customer,\n  due         date         not null,\n  done        boolean      not null default false,\n  primary key (id)\n);']],
        hand: { 'first-reminder': `
doc: Shops with gold customers get a first reminder

parts:
  - remind:
      doc: Adds one reminder for each gold customer, when the shop has one.
      when: exists (select 1 from customer where loyalty_level = 'GOLD')
      do: insert into reminder (id, customer_id, due) select id, id, date '2026-06-01' from customer where loyalty_level = 'GOLD'

testdata:
  - table: customer
    fill: required
    row: { loyalty_level: 'GOLD' }` } });
    release('2.3.0');

    // --- 3.x: begun at 2.1.0 --------------------------------------------------------------
    git('checkout', '-q', '3.x');
    commit({ id: 'buyer', at: '20260420-0900', title: 'review.customer_id is renamed to reviewer_id', edits: [
        [TABLES, '  customer_id bigint         not null,\n  stars', '  reviewer_id bigint         not null,\n  stars'],
        [TABLES, '  constraint fk_review_customer foreign key (customer_id) references customer', '  constraint fk_review_customer foreign key (reviewer_id) references customer']] });
    commit({ id: 'email-mandatory', at: '20260421-0900', title: 'customer.email becomes mandatory, after a fill', hand: { 'fill-email': `
doc: Customers without an e-mail address get an empty one, so that the column can become mandatory

parts:
  - fill:
      phase: finish
      doc: Writes an empty e-mail address where there is none, 5000 customers at a time.
      do: update customer set email = '' where email is null
      batch: 5000 by id

testdata:
  - table: customer
    fill: required` } });
    commit({ id: 'email-not-null', at: '20260422-1200', title: 'customer.email is not null', after: text => text.replace('email = ? where', "email = '' where")
        // mig make writes the default behind the mandatory rule; the rule has to wait for finish, and start parts come first.
        .replace(/( {2}- customer-set-not-null-email:\n(?: {6}.*\n)+)\n( {2}- customer-set-default-email:\n(?: {6}.*\n)+)/, '$2\n$1'), edits: [[TABLES, '  email         varchar(255),', "  email         varchar(255)  not null default '',"]] });
    release('3.0.0');

    merge('2.2.0', { again: [
        [TABLES, '  quantity    integer       not null,', '  quantity    integer       not null,\n  discount_cents integer    not null default 0,'],
        [INDEXES, '', 'alter table order_item add constraint ck_order_item_discount check (discount_cents >= 0);'],
        [INDEXES, '', 'create index ix_orders_created on orders (created_at);'],
        [INDEXES, '', "alter table book add constraint ck_book_title check (title <> '');"]] });
    commit({ id: 'publisher', at: '20260525-0900', title: 'the table publisher and book.publisher_id', edits: [
        [TABLES, 'create table customer (', 'create table publisher (\n  id   bigint       not null,\n  name varchar(100) not null,\n  constraint uq_publisher_name unique (name),\n  primary key (id)\n);\n\ncreate table customer ('],
        [TABLES, '  supplier_id bigint references supplier,', '  supplier_id bigint references supplier,\n  publisher_id bigint references publisher,']] });
    // The second reference of book cannot be proven from 1.x: the rows of a released snippet stand in the way, see
    // 2026-12-31-new-reference-column-has-no-way-through-the-proof.md. The only way out is to give those upgrades up.
    mig(['ha-baseline', '2.0.0']); said.push('ha-base  3.x  the HA baseline is 2.0.0 now');
    release('3.1.0');

    merge('2.3.0', { again: [
        [TABLES, '  constraint uq_order_status_code unique (code)', '  constraint uq_order_status_code unique (code),\n  constraint uq_order_status_label unique (label)'],
        [TABLES, '', '\ncreate table reminder (\n  id          bigint       not null,\n  customer_id bigint       not null references customer,\n  due         date         not null,\n  done        boolean      not null default false,\n  primary key (id)\n);']] });
    commit({ id: 'no-label-default', at: '20260601-0900', title: 'customer.notes goes again, with its index', edits: [
        [TABLES, '\n  notes         varchar(500),', ''], [INDEXES, 'create index ix_customer_notes on customer (notes);\n', '']] });
    release('3.2.0');

    // A view does not change in a rolling upgrade: the new one gets a name of its own, the old one goes a release later.
    commit({ id: 'order-summary', at: '20260608-0900', title: 'a view with the average order under a new name', edits: [
        [VIEWS, '', '\ncreate view v_order_summary as\n  select o.customer_id, count(*) as orders, sum(o.total_cents) as total_cents, min(o.created_at) as first_order_at\n  from orders o\n  group by o.customer_id;']] });
    commit({ id: 'no-reminder', at: '20260609-0900', title: 'the table reminder goes', edits: [
        [TABLES, /\ncreate table reminder \([\s\S]*?\n\);\n?/, '']] });
    commit({ id: 'discount-code', at: '20260610-0900', title: 'the column orders.discount_code with an index and a check', edits: [
        [TABLES, "  currency    varchar(3)    not null default 'EUR',", "  currency    varchar(3)    not null default 'EUR',\n  discount_code varchar(12),"],
        [INDEXES, '', 'create index ix_orders_discount_code on orders (discount_code);'],
        [INDEXES, '', "alter table orders add constraint ck_orders_discount_code check (discount_code <> '');"]] });
    release('3.3.0');

    commit({ id: 'no-currency-totals', at: '20260622-0900', title: 'the view v_currency_totals goes; the column review.headline is renamed to title', edits: [
        [VIEWS, /\ncreate view v_currency_totals as[\s\S]*?;\n?/, ''],
        [TABLES, '  headline    varchar(200)', '  title       varchar(200)']] });
    // Nobody is on 1.x any more: the baseline moves, and the snippets that it has run leave the script.
    mig(['baseline', '2.0.0', '--release', '2.0.0']); mig(['archive']);
    git('add', '-A'); git('commit', '-q', '-m', 'The baseline is 2.0.0; old snippets archived'); said.push('archive  3.x  the baseline is 2.0.0 now, its snippets are archived');
    release('3.4.0');
}
