# The first state of the sample

The sample in the folder above is the bookshop in its version 1.1.0: a book has a language, and a snippet adds the column to a database of 1.0.0.

This folder holds the three files of version 1.0.0 that differ: the entity `Book` and the controller without the language, and the schema file that Hibernate wrote then. The test of the samples builds 1.0.0 from a copy of the sample with these files in place and without the snippet. It starts that JAR first and the JAR of 1.1.0 after it, to show an upgrade of a database with rows.
