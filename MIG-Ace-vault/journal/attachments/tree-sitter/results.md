| grammar | runtime | wasm bytes | ABI | pg-repo-constructs (106) | pg-repo-bookshop (17) | pg-general (57) | mysql (37) | oracle (37) | sqlserver (40) | pg-plpgsql-bodies (9) | negative (8) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| derekstride-sql | web-tree-sitter | 13368217 | 15 | **69/106** | **13/17** | **35/57** | **16/37** | **12/37** | **7/40** | 0/9 | 1/8 |
| m-novikov-sql | web-tree-sitter | 303447 | – | load failed: Language.load: Error /     at failIf (file://<the folder of the attachments>/node_modules/web-tree-sitter/web-tree-sitter.js:1949:28) |
| gmr-postgres | web-tree-sitter | 14977858 | 15 | **106/106** | **17/17** | **57/57** | 3/37 | 13/37 | 7/40 | 0/9 | 1/8 |
| willbooster-postgresql | web-tree-sitter | 127445 | – | load failed: setLanguage: Incompatible language version 1463943190. Compatibility range 13 through 15. |
| willbooster-mysql | web-tree-sitter | 115887 | – | load failed: setLanguage: Incompatible language version 1463943190. Compatibility range 13 through 15. |
| willbooster-oracle | web-tree-sitter | 169731 | – | load failed: setLanguage: Incompatible language version 1463943190. Compatibility range 13 through 15. |
| willbooster-postgresql@wb-runtime | @willbooster/web-tree-sitter | 127445 | 1463943190 | **106/106** | **17/17** | **57/57 (10 by catch-all)** | 12/37 (7 by catch-all) | 26/37 (10 by catch-all) | 20/40 (11 by catch-all) | 9/9 (8 by catch-all) | 1/8 (1 by catch-all) |
| willbooster-mysql@wb-runtime | @willbooster/web-tree-sitter | 115887 | 1463943190 | 73/106 (3 by catch-all) | 14/17 (3 by catch-all) | 30/57 (19 by catch-all) | **34/37 (6 by catch-all)** | 23/37 (13 by catch-all) | 13/40 (9 by catch-all) | 4/9 (4 by catch-all) | 1/8 (1 by catch-all) |
| willbooster-oracle@wb-runtime | @willbooster/web-tree-sitter | 169731 | 1463943190 | 89/106 | 14/17 (1 by catch-all) | 33/57 (11 by catch-all) | 9/37 (3 by catch-all) | **37/37 (6 by catch-all)** | 14/40 (4 by catch-all) | 0/9 | 0/8 |
| gmr-plpgsql (built) | web-tree-sitter | 135122 | 15 | 0/106 | 0/17 | 0/57 | 0/37 | 1/37 | 0/40 | **9/9** | 0/8 |
| njank-plsql (built) | web-tree-sitter | 4765280 | 15 | 83/106 | 14/17 | 19/57 (2 by catch-all) | 5/37 | **37/37** | 7/40 | 0/9 | 1/8 |
| grammar-grove-tsql (built) | web-tree-sitter | 19135278 | 15 | 43/106 | 12/17 | 4/57 | 3/37 | 9/37 | **40/40** | 0/9 | 0/8 |
| polyglot-postgres (built) | web-tree-sitter | 2627366 | 15 | **77/106** | **12/17** | **39/57** | 3/37 | 12/37 | 8/40 | 0/9 | 1/8 |
| polyglot-mysql (built) | web-tree-sitter | 2302669 | 15 | 70/106 | 11/17 | 26/57 | **20/37** | 12/37 | 8/40 | 2/9 | 1/8 |
| polyglot-mariadb (built) | web-tree-sitter | 3958247 | 15 | 70/106 | 11/17 | 28/57 | **20/37** | 12/37 | 8/40 | 2/9 | 1/8 |
| polyglot-oracle (built) | web-tree-sitter | 3510290 | 15 | 67/106 | 11/17 | 26/57 | 2/37 | **16/37** | 7/40 | 3/9 | 1/8 |
| polyglot-tsql (built) | web-tree-sitter | 5316408 | 15 | 67/106 | 12/17 | 24/57 | 1/37 | 13/37 | **19/40** | 1/9 | 1/8 |


#### derekstride-sql

- pg-repo-constructs: 69/106 without error
  - `-- 20260309-1410-review-foreign-keys -- part: fk-book alter table review add constraint fk_review_book foreign key (boo…` (ERROR at `references book;`)
  - `-- 20260310-0910-review-on-delete -- part: fk-book alter table review add constraint fk_review_book foreign key (book_i…` (ERROR at `references book on delete restrict;`)
  - `-- 20260610-0900-orders-note -- part: note-column do $ensure$ declare existing record; begin select a.atttypid, a.attty…` (ERROR at `do $ensure$ declare existing record;`)
  - `-- 20260610-0910-review-title -- part: title-column do $ensure$ declare existing record; begin select a.atttypid, a.att…` (ERROR at `do $ensure$ declare existing record;`)
  - `-- part: weight-column do $ensure$ declare existing record; begin select a.atttypid, a.atttypmod, format_type(a.atttypi…` (ERROR at `do $ensure$ declare existing record;`)
  - `-- 20260801-1000-loyalty-level-mixed-case -- part: loyalty-level do $ensure$ declare existing record; begin select a.at…` (ERROR at `do $ensure$ declare existing record;`)
  - `-- part: key-is-longer do $ensure$ declare existing record; begin select a.atttypid, a.atttypmod, format_type(a.atttypi…` (ERROR at `do $ensure$ declare existing record;`)
  - `-- 20260302-0920-loyalty-mandatory -- part: make-mandatory -- step 1 of 4 alter table customer add constraint customer_…` (ERROR at `not valid;`)
  - `-- step 2 of 4 alter table customer validate constraint customer_loyalty_level_not_null;` (ERROR at `customer_loyalty_level_not_null;`)
  - `-- 20260801-1020-email-mandatory-mixed-case -- part: make-mandatory -- step 1 of 4 alter table "Customer" add constrain…` (ERROR at `not valid;`)
- pg-repo-bookshop: 13/17 without error; of the error-free ones 1 hold a dollar-quoted body, 1 of them with nodes inside the body
  - `create table order_status ( id bigint not null, code varchar(20) not null, label varchar(50) not null, primary key (id)…` (ERROR at `, constraint uq_order_status_code uniq`)
  - `create table orders ( id bigint not null, customer_id bigint not null references customer, status varchar(20) not null,…` (ERROR at `references customer, status varch`)
  - `create table order_item ( id bigint not null, order_id bigint not null references orders, book_id bigint not null refer…` (ERROR at `references orders, book_id bigint`)
  - `create table review ( id bigint not null, book_id bigint not null, customer_id bigint not null, stars integer not null …` (ERROR at `constraint fk_review_book foreign key (b`)
- pg-general: 35/57 without error; of the error-free ones 1 hold a dollar-quoted body, 1 of them with nodes inside the body
  - `create table if not exists shop.orders ( id bigserial primary key, customer_id bigint not null references customer (id)…` (ERROR at `, constraint orders_customer_status_uq`)
  - `alter table orders add column shipped_at timestamp with time zone, alter column status set default 'NEW', alter column …` (ERROR at `varchar(500) using note::varchar(500),`)
  - `alter table order_item add constraint fk_order_item_order foreign key (order_id) references orders (id) on update restr…` (ERROR at `deferrable initially deferred;`)
  - `alter table book add constraint ck_book_price check (price_cents > 0) not valid;` (ERROR at `not valid;`)
  - `alter table book validate constraint ck_book_price;` (ERROR at `ck_book_price;`)
  - `drop table if exists temp_import, temp_import_errors cascade;` (ERROR at `, temp_import_errors cascade;`)
  - `create index ix_orders_payload on orders using gin (payload jsonb_path_ops) with (fastupdate = off);` (ERROR at `with (fastupdate = off);`)
  - `grant usage on schema shop to shop_reader;` (ERROR at `grant usage on schema shop to shop_reade`)
  - `insert into customer (email, name) values ('a@example.org', 'Ada'), ('b@example.org', 'Bob') on conflict (email) do upd…` (ERROR at `(email) do update set name = excluded.na`)
  - `delete from order_item i using orders o where o.id = i.order_id and o.status = 'CANCELLED' returning i.id;` (ERROR at `i using orders o where o.id = i.order_id`)
- mysql: 16/37 without error
  - `CREATE TABLE 'customer' ( 'id' BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, 'email' VARCHAR(255) NOT NULL, 'name' VARCHAR(2…` (ERROR at `CHARACTER SET utf8mb4 COLLATE utf8mb4_un`)
  - `CREATE TABLE IF NOT EXISTS 'orders' ( 'id' INT NOT NULL AUTO_INCREMENT PRIMARY KEY, 'customer_id' BIGINT UNSIGNED NOT N…` (ERROR at `CONSTRAINT 'fk_orders_customer' FOREIGN`)
  - `ALTER TABLE 'orders' DROP COLUMN 'remark', ADD INDEX 'ix_orders_status' ('status'), ALGORITHM=INPLACE, LOCK=NONE;` (ERROR at `('status'), ALGORITHM=INPLACE, LOCK=NONE`)
  - `ALTER TABLE 'orders' DROP FOREIGN KEY 'fk_orders_status';` (ERROR at `KEY 'fk_orders_status';`)
  - `ALTER TABLE customer ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4;` (ERROR at `=InnoDB, CONVERT TO CHARACTER SET utf8mb`)
  - `ALTER TABLE 'orders' AUTO_INCREMENT = 5000;` (ERROR at `ALTER TABLE 'orders' AUTO_INCREMENT = 50`)
  - `CREATE UNIQUE INDEX ix_orders_cust_status ON orders (customer_id, status) USING BTREE;` (ERROR at `USING BTREE;`)
  - `CREATE FULLTEXT INDEX 'ft_book_title' ON 'book' ('title', 'subtitle');` (ERROR at `FULLTEXT INDEX 'ft_book_title' ON 'book'`)
  - `UPDATE 'orders' o JOIN 'customer' c ON c.id = o.customer_id SET o.status = 'CANCELLED' WHERE c.email LIKE '%@example.or…` (ERROR at `ORDER BY o.id LIMIT 100;`)
  - `DELETE o FROM orders o LEFT JOIN customer c ON c.id = o.customer_id WHERE c.id IS NULL;` (ERROR at `o FROM orders o LEFT JOIN customer c ON`)
- oracle: 12/37 without error
  - `CREATE TABLE customer ( id NUMBER(19) GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email VARCHAR2(255 CHAR) NOT NULL, name…` (ERROR at `(255 CHAR) NOT NULL, name VARCHAR2(200`)
  - `CREATE TABLE orders ( id NUMBER(10) NOT NULL, customer_id NUMBER(19) NOT NULL, status VARCHAR2(20) DEFAULT 'OPEN' NOT N…` (ERROR at `(20) DEFAULT 'OPEN' NOT NULL CONSTRAINT`)
  - `ALTER TABLE orders ADD (note VARCHAR2(500), shipped_at DATE);` (ERROR at `(note VARCHAR2(500), shipped_at DATE);`)
  - `ALTER TABLE orders MODIFY (note VARCHAR2(1000) DEFAULT 'n/a' NOT NULL);` (ERROR at `(note VARCHAR2(1000) DEFAULT 'n/a' NOT N`)
  - `ALTER TABLE orders MODIFY status VARCHAR2(30);` (ERROR at `(30);`)
  - `ALTER TABLE orders ADD CONSTRAINT ck_orders_total CHECK (total >= 0) ENABLE NOVALIDATE;` (ERROR at `ENABLE NOVALIDATE;`)
  - `DROP TABLE tmp_import CASCADE CONSTRAINTS PURGE;` (ERROR at `CONSTRAINTS PURGE;`)
  - `CREATE INDEX ix_orders_customer ON orders (customer_id) TABLESPACE users ONLINE;` (ERROR at `ONLINE;`)
  - `CREATE BITMAP INDEX ix_orders_status ON orders (status);` (ERROR at `BITMAP INDEX ix_orders_status ON orders`)
  - `CREATE SEQUENCE order_seq START WITH 1000 INCREMENT BY 1 NOCACHE NOCYCLE;` (ERROR at `NOCACHE NOCYCLE;`)
- sqlserver: 7/40 without error
  - `CREATE TABLE [dbo].[Customer] ( [Id] BIGINT IDENTITY(1,1) NOT NULL, [Email] NVARCHAR(255) NOT NULL, [Name] NVARCHAR(200…` (ERROR at `[dbo].[Customer] ( [Id] BIGINT IDENTIT`)
  - `CREATE TABLE dbo.Orders ( Id INT IDENTITY(1,1) PRIMARY KEY, CustomerId BIGINT NOT NULL FOREIGN KEY REFERENCES dbo.Custo…` (ERROR at `IDENTITY(1,1) PRIMARY KEY, CustomerId`)
  - `ALTER TABLE [dbo].[Orders] ADD [Note] NVARCHAR(500) NULL, [ShippedAt] DATETIME NULL;` (ERROR at `[dbo].[Orders] ADD [Note] NVARCHAR(500)`)
  - `ALTER TABLE [dbo].[Orders] ALTER COLUMN [Note] NVARCHAR(MAX) NOT NULL;` (ERROR at `ALTER TABLE [dbo].[Orders] ALTER COLUMN`)
  - `ALTER TABLE [dbo].[Orders] WITH CHECK ADD CONSTRAINT [FK_Orders_Status] FOREIGN KEY ([StatusId]) REFERENCES [dbo].[Orde…` (ERROR at `[dbo].[Orders] WITH CHECK ADD CONSTRAINT`)
  - `ALTER TABLE dbo.Orders ADD CONSTRAINT DF_Orders_Status DEFAULT ('NEW') FOR Status;` (ERROR at `ALTER TABLE dbo.Orders ADD CONSTRAINT DF`)
  - `CREATE NONCLUSTERED INDEX [IX_Orders_Customer] ON [dbo].[Orders] ([CustomerId] ASC) INCLUDE ([Status], [Total]) WHERE […` (ERROR at `NONCLUSTERED INDEX [IX_Orders_Customer]`)
  - `CREATE UNIQUE CLUSTERED INDEX IX_OrderItem ON dbo.OrderItem (OrderId, LineNumber);` (ERROR at `CLUSTERED INDEX IX_OrderItem ON dbo.Orde`)
  - `DROP INDEX [IX_Orders_Customer] ON [dbo].[Orders];` (ERROR at `[IX_Orders_Customer] ON [dbo].[Orders];`)
  - `EXEC sp_rename 'dbo.Orders.Note', 'Remark', 'COLUMN';` (ERROR at `EXEC sp_rename 'dbo.Orders.Note', 'Remar`)

#### gmr-postgres

- pg-repo-constructs: 106/106 without error; of the error-free ones 5 hold a dollar-quoted body, 0 of them with nodes inside the body
- pg-repo-bookshop: 17/17 without error; of the error-free ones 1 hold a dollar-quoted body, 0 of them with nodes inside the body
- pg-general: 57/57 without error; of the error-free ones 5 hold a dollar-quoted body, 0 of them with nodes inside the body

#### willbooster-postgresql@wb-runtime

- pg-repo-constructs: 106/106 without error; of the error-free ones 5 hold a dollar-quoted body, 0 of them with nodes inside the body
  - read through a catch-all statement rule: 0; with a flat token group inside an otherwise structured statement: 10
- pg-repo-bookshop: 17/17 without error; of the error-free ones 1 hold a dollar-quoted body, 0 of them with nodes inside the body
  - read through a catch-all statement rule: 0; with a flat token group inside an otherwise structured statement: 0
- pg-general: 57/57 without error; of the error-free ones 5 hold a dollar-quoted body, 0 of them with nodes inside the body
  - read through a catch-all statement rule: 10; with a flat token group inside an otherwise structured statement: 6
    - catch-all: `refresh materialized view concurrently sales_per_day;`
    - catch-all: `drop trigger if exists trg_orders_updated on orders;`
    - catch-all: `create type order_state as enum ('open', 'paid', 'cancelled');`
    - catch-all: `alter type order_state add value if not exists 'refunded' after 'paid';`
    - catch-all: `create type money_amount as (cents bigint, currency char(3));`
    - catch-all: `alter sequence order_number_seq restart with 5000;`
    - catch-all: `create extension if not exists pgcrypto with schema public;`
    - catch-all: `create schema if not exists shop authorization shop_owner;`
    - catch-all: `create policy orders_owner on orders for select to shop_app using (customer_id = current_setting('app.customer_id')::bi…`
    - catch-all: `truncate table order_item, orders restart identity cascade;`

#### willbooster-mysql@wb-runtime

- mysql: 34/37 without error
  - read through a catch-all statement rule: 6; with a flat token group inside an otherwise structured statement: 0
    - catch-all: `RENAME TABLE 'orders' TO 'orders_old', 'orders_new' TO 'orders';`
    - catch-all: `DROP INDEX 'ix_customer_name' ON 'customer';`
    - catch-all: `CREATE DEFINER='root'@'localhost' PROCEDURE 'recalc_totals'() MODIFIES SQL DATA BEGIN DECLARE done INT DEFAULT 0; DECLA…`
    - catch-all: `CREATE TRIGGER 'trg_order_item_ai' AFTER INSERT ON 'order_item' FOR EACH ROW BEGIN IF NEW.quantity <= 0 THEN SIGNAL SQL…`
    - catch-all: `CREATE SEQUENCE order_seq START WITH 1000 INCREMENT BY 1;`
    - catch-all: `SHOW CREATE TABLE 'orders';`
  - `CREATE OR REPLACE TABLE t_versioned (id INT PRIMARY KEY, v VARCHAR(10)) WITH SYSTEM VERSIONING;` (ERROR at `OR REPLACE TABLE t_versioned (id INT PRI`)
  - `SELECT NEXT VALUE FOR order_seq, NEXTVAL(order_seq);` (ERROR at `SELECT NEXT VALUE FOR order_seq, NEXTVAL`)
  - `INSERT INTO customer (email, name) VALUES ('c@example.org', 'Cy') RETURNING id;` (MISSING ; at `RETURNING id;`)

#### willbooster-oracle@wb-runtime

- oracle: 37/37 without error
  - read through a catch-all statement rule: 6; with a flat token group inside an otherwise structured statement: 2
    - catch-all: `CREATE SEQUENCE order_seq START WITH 1000 INCREMENT BY 1 NOCACHE NOCYCLE;`
    - catch-all: `CREATE OR REPLACE PROCEDURE cancel_open_orders (p_days IN NUMBER, p_count OUT NUMBER) AS v_limit DATE := SYSDATE - p_da…`
    - catch-all: `DECLARE v_count PLS_INTEGER; CURSOR c_open IS SELECT id, total FROM orders WHERE status = 'OPEN' FOR UPDATE; e_too_many…`
    - catch-all: `GRANT SELECT, INSERT ON orders TO shop_app;`
    - catch-all: `CREATE SYNONYM cust FOR shop.customer;`
    - catch-all: `TRUNCATE TABLE order_item;`

#### gmr-plpgsql (built)

- pg-plpgsql-bodies: 9/9 without error

#### njank-plsql (built)

- oracle: 37/37 without error
  - read through a catch-all statement rule: 0; with a flat token group inside an otherwise structured statement: 2

#### grammar-grove-tsql (built)

- sqlserver: 40/40 without error
  - read through a catch-all statement rule: 0; with a flat token group inside an otherwise structured statement: 0

#### polyglot-postgres (built)

- pg-repo-constructs: 77/106 without error; of the error-free ones 5 hold a dollar-quoted body, 0 of them with nodes inside the body
  - `-- 20260309-1410-review-foreign-keys -- part: fk-book alter table review add constraint fk_review_book foreign key (boo…` (ERROR at `references book;`)
  - `-- 20260310-0910-review-on-delete -- part: fk-book alter table review add constraint fk_review_book foreign key (book_i…` (ERROR at `references book on delete restrict;`)
  - `-- 20260302-0920-loyalty-mandatory -- part: make-mandatory -- step 1 of 4 alter table customer add constraint customer_…` (ERROR at `not valid;`)
  - `-- step 2 of 4 alter table customer validate constraint customer_loyalty_level_not_null;` (ERROR at `customer_loyalty_level_not_null;`)
  - `-- 20260801-1020-email-mandatory-mixed-case -- part: make-mandatory -- step 1 of 4 alter table "Customer" add constrain…` (ERROR at `not valid;`)
  - `-- step 2 of 4 alter table "Customer" validate constraint "Customer_Email_not_null";` (ERROR at `"Customer_Email_not_null";`)
  - `-- 20260601-0910-book-price-check -- part: price-not-negative -- step 1 of 2 alter table book add constraint ck_book_pr…` (ERROR at `not valid;`)
  - `-- step 2 of 2 alter table book validate constraint ck_book_price;` (ERROR at `ck_book_price;`)
  - `-- 20260601-0920-stock-check -- part: stock-known -- step 1 of 2 alter table book add constraint ck_book_stock check (t…` (ERROR at `alter table book add constraint ck_book_`)
  - `-- step 2 of 2 alter table book validate constraint ck_book_stock;` (ERROR at `ck_book_stock;`)
- pg-repo-bookshop: 12/17 without error
  - `create table order_status ( id bigint not null, code varchar(20) not null, label varchar(50) not null, primary key (id)…` (ERROR at `constraint uq_order_status_code unique (`)
  - `create table orders ( id bigint not null, customer_id bigint not null references customer, status varchar(20) not null,…` (ERROR at `references customer, status varch`)
  - `create table order_item ( id bigint not null, order_id bigint not null references orders, book_id bigint not null refer…` (ERROR at `references orders, book_id bigint`)
  - `create table review ( id bigint not null, book_id bigint not null, customer_id bigint not null, stars integer not null …` (ERROR at `check (stars between 1 and 5), review_`)
  - `create function refresh_order_total() returns trigger language plpgsql as $$ begin update orders o set total_cents = (s…` (ERROR at `() returns trigger language plpgsql as $`)
- pg-general: 39/57 without error; of the error-free ones 1 hold a dollar-quoted body, 0 of them with nodes inside the body
  - `create table if not exists shop.orders ( id bigserial primary key, customer_id bigint not null references customer (id)…` (ERROR at `constraint orders_customer_status_uq uni`)
  - `alter table orders add column shipped_at timestamp with time zone, alter column status set default 'NEW', alter column …` (ERROR at `varchar(500) using note::varchar(500),`)
  - `alter table order_item add constraint fk_order_item_order foreign key (order_id) references orders (id) on update restr…` (ERROR at `deferrable initially deferred;`)
  - `alter table book add constraint ck_book_price check (price_cents > 0) not valid;` (ERROR at `not valid;`)
  - `alter table book validate constraint ck_book_price;` (ERROR at `ck_book_price;`)
  - `drop table if exists temp_import, temp_import_errors cascade;` (ERROR at `, temp_import_errors cascade;`)
  - `create index ix_orders_payload on orders using gin (payload jsonb_path_ops) with (fastupdate = off);` (ERROR at `with (fastupdate = off);`)
  - `delete from order_item i using orders o where o.id = i.order_id and o.status = 'CANCELLED' returning i.id;` (ERROR at `i using orders o where o.id = i.order_id`)
  - `select payload -> 'address' ->> 'city' as city, payload #>> '{items,0,sku}' as first_sku, payload @> '{"gift": true}'::…` (ERROR at `& array['urgent', 'vip'] and payload @?`)
  - `select '42'::int + cast('1' as integer), now()::date, '{1,2,3}'::int[], (total_cents / 100.0)::numeric(10, 2), e'tab\th…` (error flag on the root, no ERROR node found at ``)

#### polyglot-mysql (built)

- mysql: 20/37 without error
  - `CREATE TABLE 'customer' ( 'id' BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, 'email' VARCHAR(255) NOT NULL, 'name' VARCHAR(2…` (ERROR at `UNSIGNED NOT NULL AUTO_INCREMENT, 'ema`)
  - `CREATE TABLE IF NOT EXISTS 'orders' ( 'id' INT NOT NULL AUTO_INCREMENT PRIMARY KEY, 'customer_id' BIGINT UNSIGNED NOT N…` (ERROR at `UNSIGNED NOT NULL, 'status' ENUM('OPEN`)
  - `ALTER TABLE 'orders' DROP COLUMN 'remark', ADD INDEX 'ix_orders_status' ('status'), ALGORITHM=INPLACE, LOCK=NONE;` (ERROR at `('status'), ALGORITHM=INPLACE, LOCK=NONE`)
  - `ALTER TABLE 'orders' DROP FOREIGN KEY 'fk_orders_status';` (ERROR at `KEY 'fk_orders_status';`)
  - `ALTER TABLE customer ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4;` (ERROR at `CHARACTER SET utf8mb4;`)
  - `CREATE UNIQUE INDEX ix_orders_cust_status ON orders (customer_id, status) USING BTREE;` (ERROR at `USING BTREE;`)
  - `CREATE FULLTEXT INDEX 'ft_book_title' ON 'book' ('title', 'subtitle');` (ERROR at `CREATE FULLTEXT INDEX 'ft_book_title' ON`)
  - `UPDATE 'orders' o JOIN 'customer' c ON c.id = o.customer_id SET o.status = 'CANCELLED' WHERE c.email LIKE '%@example.or…` (ERROR at `'%@example.org' ORDER BY o.id LIMIT 100;`)
  - `SELECT c.'name', COUNT(*) AS n, GROUP_CONCAT(o.id ORDER BY o.id SEPARATOR ',') AS ids, IFNULL(SUM(o.total_cents), 0) DI…` (ERROR at `100 AS euros FROM 'customer' c STRAIGHT_`)
  - `CREATE PROCEDURE cancel_open_orders(IN p_days INT, OUT p_count INT) BEGIN DECLARE v_limit DATETIME; SET v_limit = DATE_…` (error flag on the root, no ERROR node found at ``)

#### polyglot-mariadb (built)

- mysql: 20/37 without error
  - `CREATE TABLE 'customer' ( 'id' BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, 'email' VARCHAR(255) NOT NULL, 'name' VARCHAR(2…` (ERROR at `UNSIGNED NOT NULL AUTO_INCREMENT, 'ema`)
  - `CREATE TABLE IF NOT EXISTS 'orders' ( 'id' INT NOT NULL AUTO_INCREMENT PRIMARY KEY, 'customer_id' BIGINT UNSIGNED NOT N…` (ERROR at `UNSIGNED NOT NULL, 'status' ENUM('OPEN`)
  - `ALTER TABLE 'orders' DROP COLUMN 'remark', ADD INDEX 'ix_orders_status' ('status'), ALGORITHM=INPLACE, LOCK=NONE;` (ERROR at `('status'), ALGORITHM=INPLACE, LOCK=NONE`)
  - `ALTER TABLE 'orders' DROP FOREIGN KEY 'fk_orders_status';` (ERROR at `KEY 'fk_orders_status';`)
  - `ALTER TABLE customer ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4;` (ERROR at `CHARACTER SET utf8mb4;`)
  - `CREATE UNIQUE INDEX ix_orders_cust_status ON orders (customer_id, status) USING BTREE;` (ERROR at `USING BTREE;`)
  - `CREATE FULLTEXT INDEX 'ft_book_title' ON 'book' ('title', 'subtitle');` (ERROR at `CREATE FULLTEXT INDEX 'ft_book_title' ON`)
  - `UPDATE 'orders' o JOIN 'customer' c ON c.id = o.customer_id SET o.status = 'CANCELLED' WHERE c.email LIKE '%@example.or…` (ERROR at `'%@example.org' ORDER BY o.id LIMIT 100;`)
  - `DELETE o FROM orders o LEFT JOIN customer c ON c.id = o.customer_id WHERE c.id IS NULL;` (ERROR at `o FROM orders o LEFT JOIN customer c ON`)
  - `SELECT c.'name', COUNT(*) AS n, GROUP_CONCAT(o.id ORDER BY o.id SEPARATOR ',') AS ids, IFNULL(SUM(o.total_cents), 0) DI…` (ERROR at `100 AS euros FROM 'customer' c STRAIGHT_`)

#### polyglot-oracle (built)

- oracle: 16/37 without error
  - `CREATE TABLE customer ( id NUMBER(19) GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email VARCHAR2(255 CHAR) NOT NULL, name…` (ERROR at `0 NOT NULL, created_at TIMESTAMP WITH`)
  - `CREATE TABLE orders ( id NUMBER(10) NOT NULL, customer_id NUMBER(19) NOT NULL, status VARCHAR2(20) DEFAULT 'OPEN' NOT N…` (ERROR at `NULL CONSTRAINT ck_orders_status CHECK (`)
  - `ALTER TABLE orders ADD (note VARCHAR2(500), shipped_at DATE);` (ERROR at `(note VARCHAR2(500), shipped_at DATE);`)
  - `ALTER TABLE orders MODIFY (note VARCHAR2(1000) DEFAULT 'n/a' NOT NULL);` (ERROR at `(note VARCHAR2(1000) DEFAULT 'n/a' NOT N`)
  - `ALTER TABLE orders ADD CONSTRAINT ck_orders_total CHECK (total >= 0) ENABLE NOVALIDATE;` (ERROR at `ENABLE NOVALIDATE;`)
  - `CREATE INDEX ix_orders_customer ON orders (customer_id) TABLESPACE users ONLINE;` (ERROR at `ONLINE;`)
  - `CREATE BITMAP INDEX ix_orders_status ON orders (status);` (ERROR at `BITMAP INDEX ix_orders_status ON orders`)
  - `CREATE SEQUENCE order_seq START WITH 1000 INCREMENT BY 1 NOCACHE NOCYCLE;` (ERROR at `NOCACHE NOCYCLE;`)
  - `MERGE INTO customer c USING (SELECT 'a@example.org' AS email, 'Ada' AS name FROM dual) s ON (c.email = s.email) WHEN MA…` (ERROR at `WHERE c.name <> s.name WHEN NOT MATCHED`)
  - `UPDATE orders o SET (total, status) = (SELECT SUM(i.quantity * i.price), 'PAID' FROM order_item i WHERE i.order_id = o.…` (ERROR at `, status) = (SELECT SUM(i.quantity * i.p`)

#### polyglot-tsql (built)

- sqlserver: 19/40 without error
  - `CREATE TABLE [dbo].[Customer] ( [Id] BIGINT IDENTITY(1,1) NOT NULL, [Email] NVARCHAR(255) NOT NULL, [Name] NVARCHAR(200…` (ERROR at `(MAX) NULL, [CreatedAt] DATETIME2(7) N`)
  - `CREATE TABLE dbo.Orders ( Id INT IDENTITY(1,1) PRIMARY KEY, CustomerId BIGINT NOT NULL FOREIGN KEY REFERENCES dbo.Custo…` (ERROR at `FOREIGN KEY REFERENCES dbo.Customer (Id)`)
  - `ALTER TABLE [dbo].[Orders] ALTER COLUMN [Note] NVARCHAR(MAX) NOT NULL;` (ERROR at `(MAX) NOT NULL;`)
  - `ALTER TABLE [dbo].[Orders] WITH CHECK ADD CONSTRAINT [FK_Orders_Status] FOREIGN KEY ([StatusId]) REFERENCES [dbo].[Orde…` (ERROR at `ADD CONSTRAINT [FK_Orders_Status] FOREIG`)
  - `ALTER TABLE dbo.Orders ADD CONSTRAINT DF_Orders_Status DEFAULT ('NEW') FOR Status;` (ERROR at `ALTER TABLE dbo.Orders ADD CONSTRAINT DF`)
  - `CREATE NONCLUSTERED INDEX [IX_Orders_Customer] ON [dbo].[Orders] ([CustomerId] ASC) INCLUDE ([Status], [Total]) WHERE […` (ERROR at `NONCLUSTERED INDEX [IX_Orders_Customer]`)
  - `CREATE UNIQUE CLUSTERED INDEX IX_OrderItem ON dbo.OrderItem (OrderId, LineNumber);` (ERROR at `CLUSTERED INDEX IX_OrderItem ON dbo.Orde`)
  - `DELETE TOP (1000) FROM dbo.Orders WHERE CreatedAt < DATEADD(year, -5, GETDATE());` (ERROR at `TOP (1000) FROM dbo.Orders WHERE Created`)
  - `MERGE INTO dbo.Customer AS t USING (VALUES (N'a@example.org', N'Ada')) AS s (Email, Name) ON t.Email = s.Email WHEN MAT…` (ERROR at `(VALUES (N'a@example.org', N'Ada')) AS s`)
  - `CREATE VIEW [dbo].[OpenOrders] WITH SCHEMABINDING AS SELECT [Id], [CustomerId] FROM [dbo].[Orders] WHERE [Status] = 'OP…` (ERROR at `WITH SCHEMABINDING AS SELECT [Id], [Cust`)
