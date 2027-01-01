import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** An embeddable in a collection gets a field. */
class After {
    @Entity(name = "Author") @Table(name = "author") public static class Author {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
    }
    @Embeddable public static class Price { @Column(length = 3) String currency; int cents; String note; public boolean equals(Object o) { return o instanceof Price p && p.cents == cents; } public int hashCode() { return cents; } }
    @Entity(name = "Book") @Table(name = "book") public static class Book {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String title;
        @ElementCollection Set<Price> prices = new HashSet<>();
    }
}
