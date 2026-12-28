alter table book add constraint ck_book_price check (price_cents >= 0);
