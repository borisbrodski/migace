import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** Two entities share a sequence from now on. */
class After {
    @Entity(name = "Author") @Table(name = "author") public static class Author {
        @Id @GeneratedValue(generator = "g") @SequenceGenerator(name = "g", sequenceName = "shop_seq") Long id;
        @Column(nullable = false) String name;
    }
    @Entity(name = "Book") @Table(name = "book") public static class Book {
        @Id @GeneratedValue(generator = "h") @SequenceGenerator(name = "h", sequenceName = "shop_seq") Long id;
        @Column(nullable = false) String title;
    }
}
