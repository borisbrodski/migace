CREATE TABLE customer (
  id NUMBER(19) GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email VARCHAR2(255 CHAR) NOT NULL,
  name VARCHAR2(200) NOT NULL,
  balance NUMBER(10,2) DEFAULT 0 NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  notes CLOB,
  CONSTRAINT uq_customer_email UNIQUE (email)
);
--#
CREATE TABLE orders (
  id NUMBER(10) NOT NULL,
  customer_id NUMBER(19) NOT NULL,
  status VARCHAR2(20) DEFAULT 'OPEN' NOT NULL CONSTRAINT ck_orders_status CHECK (status IN ('OPEN', 'PAID', 'CANCELLED')),
  total NUMBER(10,2),
  created DATE DEFAULT SYSDATE,
  CONSTRAINT pk_orders PRIMARY KEY (id) USING INDEX TABLESPACE users,
  CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) REFERENCES customer (id) ON DELETE CASCADE
) TABLESPACE users PCTFREE 10;
--#
ALTER TABLE orders ADD (note VARCHAR2(500), shipped_at DATE);
--#
ALTER TABLE orders MODIFY (note VARCHAR2(1000) DEFAULT 'n/a' NOT NULL);
--#
ALTER TABLE orders MODIFY status VARCHAR2(30);
--#
ALTER TABLE orders RENAME COLUMN note TO remark;
--#
ALTER TABLE orders DROP COLUMN remark;
--#
ALTER TABLE orders ADD CONSTRAINT ck_orders_total CHECK (total >= 0) ENABLE NOVALIDATE;
--#
ALTER TABLE orders DROP CONSTRAINT ck_orders_total;
--#
DROP TABLE tmp_import CASCADE CONSTRAINTS PURGE;
--#
CREATE INDEX ix_orders_customer ON orders (customer_id) TABLESPACE users ONLINE;
--#
CREATE UNIQUE INDEX ix_customer_email_upper ON customer (UPPER(email));
--#
CREATE BITMAP INDEX ix_orders_status ON orders (status);
--#
COMMENT ON TABLE customer IS 'A person who buys books';
--#
COMMENT ON COLUMN orders.total IS 'Sum of the items';
--#
CREATE SEQUENCE order_seq START WITH 1000 INCREMENT BY 1 NOCACHE NOCYCLE;
--#
INSERT INTO orders (id, customer_id, status) VALUES (order_seq.NEXTVAL, 1, 'OPEN');
--#
SELECT order_seq.CURRVAL FROM dual;
--#
MERGE INTO customer c
USING (SELECT 'a@example.org' AS email, 'Ada' AS name FROM dual) s
ON (c.email = s.email)
WHEN MATCHED THEN UPDATE SET c.name = s.name WHERE c.name <> s.name
WHEN NOT MATCHED THEN INSERT (email, name) VALUES (s.email, s.name);
--#
UPDATE orders o SET (total, status) = (SELECT SUM(i.quantity * i.price), 'PAID' FROM order_item i WHERE i.order_id = o.id) WHERE o.status = 'OPEN' RETURNING o.id INTO :v_id;
--#
DELETE FROM orders WHERE created < ADD_MONTHS(SYSDATE, -60) AND ROWNUM <= 1000;
--#
SELECT c.name, NVL(SUM(o.total), 0) AS total, DECODE(o.status, 'OPEN', 1, 0) AS is_open,
       TO_CHAR(o.created, 'YYYY-MM-DD') AS d, LISTAGG(o.id, ',') WITHIN GROUP (ORDER BY o.id) AS ids
FROM customer c, orders o
WHERE c.id = o.customer_id(+) AND o.created >= TRUNC(SYSDATE) - 30
GROUP BY c.name, o.status, TO_CHAR(o.created, 'YYYY-MM-DD')
ORDER BY 2 DESC
FETCH FIRST 10 ROWS ONLY;
--#
SELECT employee_id, manager_id, LEVEL, SYS_CONNECT_BY_PATH(last_name, '/') AS path
FROM employees
START WITH manager_id IS NULL
CONNECT BY PRIOR employee_id = manager_id
ORDER SIBLINGS BY last_name;
--#
CREATE OR REPLACE VIEW open_orders AS SELECT id, customer_id FROM orders WHERE status = 'OPEN' WITH READ ONLY;
--#
CREATE OR REPLACE PROCEDURE cancel_open_orders (p_days IN NUMBER, p_count OUT NUMBER) AS
  v_limit DATE := SYSDATE - p_days;
BEGIN
  UPDATE orders SET status = 'CANCELLED' WHERE status = 'OPEN' AND created < v_limit;
  p_count := SQL%ROWCOUNT;
  COMMIT;
EXCEPTION
  WHEN OTHERS THEN
    ROLLBACK;
    RAISE;
END cancel_open_orders;
--#
CREATE OR REPLACE FUNCTION order_total (p_order_id IN orders.id%TYPE) RETURN NUMBER DETERMINISTIC IS
  v_total NUMBER(10,2);
BEGIN
  SELECT NVL(SUM(quantity * price), 0) INTO v_total FROM order_item WHERE order_id = p_order_id;
  RETURN v_total;
EXCEPTION
  WHEN NO_DATA_FOUND THEN
    RETURN 0;
END;
--#
CREATE OR REPLACE PACKAGE shop_api AS
  c_max_items CONSTANT PLS_INTEGER := 100;
  TYPE t_id_tab IS TABLE OF NUMBER INDEX BY PLS_INTEGER;
  PROCEDURE cancel_order (p_id IN NUMBER);
  FUNCTION order_total (p_id IN NUMBER) RETURN NUMBER;
END shop_api;
--#
CREATE OR REPLACE PACKAGE BODY shop_api AS
  PROCEDURE cancel_order (p_id IN NUMBER) IS
  BEGIN
    UPDATE orders SET status = 'CANCELLED' WHERE id = p_id;
    IF SQL%NOTFOUND THEN
      RAISE_APPLICATION_ERROR(-20001, 'order ' || p_id || ' not found');
    END IF;
  END cancel_order;

  FUNCTION order_total (p_id IN NUMBER) RETURN NUMBER IS
    v NUMBER;
  BEGIN
    SELECT SUM(quantity * price) INTO v FROM order_item WHERE order_id = p_id;
    RETURN NVL(v, 0);
  END order_total;
END shop_api;
--#
BEGIN
  EXECUTE IMMEDIATE 'ALTER TABLE orders ADD (flag CHAR(1))';
EXCEPTION
  WHEN OTHERS THEN
    IF SQLCODE != -1430 THEN
      RAISE;
    END IF;
END;
--#
DECLARE
  v_count PLS_INTEGER;
  CURSOR c_open IS SELECT id, total FROM orders WHERE status = 'OPEN' FOR UPDATE;
  e_too_many EXCEPTION;
  PRAGMA EXCEPTION_INIT(e_too_many, -20002);
BEGIN
  SELECT COUNT(*) INTO v_count FROM user_tables WHERE table_name = 'ORDERS_ARCHIVE';
  IF v_count = 0 THEN
    EXECUTE IMMEDIATE 'CREATE TABLE orders_archive AS SELECT * FROM orders WHERE 1 = 0';
  ELSIF v_count > 1 THEN
    RAISE e_too_many;
  END IF;
  FOR r IN c_open LOOP
    UPDATE orders SET total = NVL(r.total, 0) WHERE CURRENT OF c_open;
    EXIT WHEN c_open%ROWCOUNT > 1000;
  END LOOP;
  FOR i IN 1 .. 10 LOOP
    DBMS_OUTPUT.PUT_LINE('step ' || TO_CHAR(i));
  END LOOP;
  EXECUTE IMMEDIATE 'UPDATE orders SET status = :1 WHERE id = :2' USING 'PAID', 42;
  COMMIT;
EXCEPTION
  WHEN e_too_many THEN
    DBMS_OUTPUT.PUT_LINE('too many');
  WHEN NO_DATA_FOUND OR TOO_MANY_ROWS THEN
    NULL;
END;
--#
CREATE OR REPLACE TRIGGER trg_orders_bi
BEFORE INSERT ON orders
FOR EACH ROW
WHEN (NEW.id IS NULL)
BEGIN
  :NEW.id := order_seq.NEXTVAL;
  :NEW.created := SYSDATE;
END;
--#
CREATE OR REPLACE TYPE address_t AS OBJECT (street VARCHAR2(100), city VARCHAR2(50));
--#
GRANT SELECT, INSERT ON orders TO shop_app;
--#
CREATE GLOBAL TEMPORARY TABLE tmp_ids (id NUMBER) ON COMMIT DELETE ROWS;
--#
CREATE SYNONYM cust FOR shop.customer;
--#
TRUNCATE TABLE order_item;
--#
DROP SEQUENCE order_seq;
