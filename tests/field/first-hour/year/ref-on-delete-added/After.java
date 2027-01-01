import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** @OnDelete comes. */
class After {
    @Entity(name = "Author") @Table(name = "author") public static class Author {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
    }
    @Entity(name = "Book") @Table(name = "book") public static class Book {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String title;
        @ManyToOne @OnDelete(action = OnDeleteAction.CASCADE) Author author;
    }
}
