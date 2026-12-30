# The next state of the sample

The sample in the folder above is the bookshop as `examples/bookshop` has it. This folder holds what its next version changes: a book gets a language.

| File | What it is |
|---|---|
| `src/main/java/shop/Book.java`, `BookController.java` | The entity and its addresses with the language. |
| `src/main/migace/schema/101-generated.sql` | The schema file that Hibernate writes for the entities then. |
| `src/main/migace/migrations/20261222-1051-book-language.migql.yaml` | The snippet that adds the column to a database of the state before. |

The tests of the samples build the sample as it is, and a copy of it with these files in place. They start the first JAR and then the second on the same database, to show an upgrade of a database with rows, and both side by side for a rolling upgrade.
