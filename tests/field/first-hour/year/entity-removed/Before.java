import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** The release before. */
class Before {
    @Entity(name = "Book") @Table(name = "book") public static class Book {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String title;
    }
    @Entity(name = "Genre") @Table(name = "genre") public static class Genre {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
    }
}
