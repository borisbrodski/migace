-- The rows of a shop on release 1.0.0. The status values are as untidy as an old application left them.
insert into customer (id, name, mail, created_at) values
    (1, 'Maria', 'maria@example.org', timestamp '2025-11-03 09:15'),
    (2, 'Jo', null, timestamp '2025-12-20 17:40'),
    (3, 'Harbour Books', 'orders@harbour.example', timestamp '2026-01-05 08:00');
insert into book (id, title, author, price_cents, stock) values
    (1, 'The Trial', 'Franz Kafka', 990, 3),
    (2, 'Middlemarch', 'George Eliot', 1450, 0),
    (3, 'The Leopard', 'Giuseppe Tomasi di Lampedusa', 1290, 7);
insert into orders (id, customer_id, status, created_at, total_cents) values
    (1, 1, 'SHIPPED', timestamp '2026-01-10 10:00', 990),
    (2, 1, 'shipped ', timestamp '2026-02-01 09:00', 990),
    (3, 2, 'no idea', timestamp '2026-02-02 09:00', 0),
    (4, 3, 'Paid', timestamp '2026-02-03 11:30', 2740);
insert into order_item (id, order_id, book_id, quantity, price_cents) values
    (1, 1, 1, 1, 990),
    (2, 2, 1, 1, 990),
    (3, 4, 2, 1, 1450),
    (4, 4, 3, 1, 1290),
    (5, 3, 2, 0, 1450);
