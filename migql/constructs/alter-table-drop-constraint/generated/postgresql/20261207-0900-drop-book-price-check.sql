-- 20261207-0900-drop-book-price-check

-- part: drop-price-check
alter table book drop constraint ck_book_price;
