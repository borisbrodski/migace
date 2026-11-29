-- Find a book by its title, whatever the case of its letters: the search compares lower(title).
-- MigQL indexes name columns only, so the snippet that adds this index is a native part.

create index ix_book_title_lower on book (lower(title));
