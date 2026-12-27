CREATE TABLE `customer` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `email` VARCHAR(255) NOT NULL,
  `name` VARCHAR(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_customer_email` (`email`)
) ENGINE=InnoDB AUTO_INCREMENT=1000 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Customers';
--#
CREATE TABLE IF NOT EXISTS `orders` (
  `id` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `customer_id` BIGINT UNSIGNED NOT NULL,
  `status` ENUM('OPEN','PAID','CANCELLED') NOT NULL DEFAULT 'OPEN',
  `total_cents` INT NOT NULL DEFAULT 0,
  `payload` JSON,
  `flags` TINYINT(1) NOT NULL DEFAULT 0,
  KEY `ix_orders_customer` (`customer_id`),
  CONSTRAINT `fk_orders_customer` FOREIGN KEY (`customer_id`) REFERENCES `customer` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT `ck_orders_total` CHECK (`total_cents` >= 0)
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC;
--#
ALTER TABLE `orders` ADD COLUMN `note` TEXT NULL AFTER `status`;
--#
ALTER TABLE `orders` MODIFY COLUMN `note` VARCHAR(500) NOT NULL DEFAULT '' COMMENT 'free text';
--#
ALTER TABLE `orders` CHANGE COLUMN `note` `remark` VARCHAR(500) NULL;
--#
ALTER TABLE `orders` DROP COLUMN `remark`, ADD INDEX `ix_orders_status` (`status`), ALGORITHM=INPLACE, LOCK=NONE;
--#
ALTER TABLE `orders` ADD CONSTRAINT `fk_orders_status` FOREIGN KEY (`status_id`) REFERENCES `order_status` (`id`);
--#
ALTER TABLE `orders` DROP FOREIGN KEY `fk_orders_status`;
--#
ALTER TABLE customer ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4;
--#
ALTER TABLE `orders` AUTO_INCREMENT = 5000;
--#
RENAME TABLE `orders` TO `orders_old`, `orders_new` TO `orders`;
--#
DROP TABLE IF EXISTS `tmp_import`;
--#
CREATE INDEX `ix_customer_name` ON `customer` (`name`(20) ASC);
--#
CREATE UNIQUE INDEX ix_orders_cust_status ON orders (customer_id, status) USING BTREE;
--#
CREATE FULLTEXT INDEX `ft_book_title` ON `book` (`title`, `subtitle`);
--#
DROP INDEX `ix_customer_name` ON `customer`;
--#
INSERT INTO `customer` (`email`, `name`) VALUES ('a@example.org', 'Ada'), ('b@example.org', 'Bob')
ON DUPLICATE KEY UPDATE `name` = VALUES(`name`), `updated_at` = NOW();
--#
INSERT IGNORE INTO order_status (code) VALUES ('OPEN'), ('PAID');
--#
REPLACE INTO settings (k, v) VALUES ('theme', 'dark');
--#
UPDATE `orders` o JOIN `customer` c ON c.id = o.customer_id SET o.status = 'CANCELLED' WHERE c.email LIKE '%@example.org' ORDER BY o.id LIMIT 100;
--#
DELETE o FROM orders o LEFT JOIN customer c ON c.id = o.customer_id WHERE c.id IS NULL;
--#
SELECT c.`name`, COUNT(*) AS n, GROUP_CONCAT(o.id ORDER BY o.id SEPARATOR ',') AS ids, IFNULL(SUM(o.total_cents), 0) DIV 100 AS euros
FROM `customer` c STRAIGHT_JOIN `orders` o ON o.customer_id = c.id
WHERE o.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) AND o.payload->>'$.gift' = 'true'
GROUP BY c.`name` WITH ROLLUP
HAVING n > 1
LIMIT 10, 20;
--#
CREATE OR REPLACE VIEW `open_orders` AS SELECT `id`, `customer_id` FROM `orders` WHERE `status` = 'OPEN';
--#
CREATE PROCEDURE cancel_open_orders(IN p_days INT, OUT p_count INT)
BEGIN
  DECLARE v_limit DATETIME;
  SET v_limit = DATE_SUB(NOW(), INTERVAL p_days DAY);
  UPDATE orders SET status = 'CANCELLED' WHERE status = 'OPEN' AND created_at < v_limit;
  SET p_count = ROW_COUNT();
END;
--#
CREATE DEFINER=`root`@`localhost` PROCEDURE `recalc_totals`()
    MODIFIES SQL DATA
BEGIN
  DECLARE done INT DEFAULT 0;
  DECLARE v_id INT;
  DECLARE v_total INT;
  DECLARE cur CURSOR FOR SELECT id FROM orders WHERE status = 'OPEN';
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = 1;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;
  START TRANSACTION;
  OPEN cur;
  read_loop: LOOP
    FETCH cur INTO v_id;
    IF done THEN
      LEAVE read_loop;
    END IF;
    SELECT COALESCE(SUM(quantity * price_cents), 0) INTO v_total FROM order_item WHERE order_id = v_id;
    IF v_total = 0 THEN
      DELETE FROM orders WHERE id = v_id;
    ELSEIF v_total > 100000 THEN
      UPDATE orders SET total_cents = v_total, flags = 1 WHERE id = v_id;
    ELSE
      UPDATE orders SET total_cents = v_total WHERE id = v_id;
    END IF;
  END LOOP;
  CLOSE cur;
  COMMIT;
END;
--#
CREATE FUNCTION `full_name`(p_first VARCHAR(100), p_last VARCHAR(100)) RETURNS VARCHAR(201)
    DETERMINISTIC
BEGIN
  DECLARE v VARCHAR(201) DEFAULT '';
  WHILE CHAR_LENGTH(v) < 1 DO
    SET v = CONCAT(TRIM(p_first), ' ', TRIM(p_last));
  END WHILE;
  RETURN v;
END;
--#
CREATE TRIGGER `trg_order_item_ai` AFTER INSERT ON `order_item`
FOR EACH ROW
BEGIN
  IF NEW.quantity <= 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'quantity must be positive';
  END IF;
  UPDATE orders SET total_cents = total_cents + NEW.quantity * NEW.price_cents WHERE id = NEW.order_id;
END;
--#
CREATE TRIGGER trg_customer_bu BEFORE UPDATE ON customer FOR EACH ROW SET NEW.updated_at = NOW();
--#
DROP PROCEDURE IF EXISTS `recalc_totals`;
--#
CALL cancel_open_orders(30, @cancelled);
--#
SET @rank := 0, @@session.sql_mode = 'STRICT_TRANS_TABLES';
--#
CREATE TABLE audit_log (
  id BIGINT NOT NULL AUTO_INCREMENT,
  at DATETIME NOT NULL,
  doc LONGTEXT,
  hash BINARY(16) GENERATED ALWAYS AS (UNHEX(MD5(doc))) STORED,
  PRIMARY KEY (id, at)
) ENGINE=InnoDB PARTITION BY RANGE (YEAR(at)) (PARTITION p2025 VALUES LESS THAN (2026), PARTITION pmax VALUES LESS THAN MAXVALUE);
--#
CREATE OR REPLACE TABLE t_versioned (id INT PRIMARY KEY, v VARCHAR(10)) WITH SYSTEM VERSIONING;
--#
CREATE SEQUENCE order_seq START WITH 1000 INCREMENT BY 1;
--#
SELECT NEXT VALUE FOR order_seq, NEXTVAL(order_seq);
--#
INSERT INTO customer (email, name) VALUES ('c@example.org', 'Cy') RETURNING id;
--#
SHOW CREATE TABLE `orders`;
