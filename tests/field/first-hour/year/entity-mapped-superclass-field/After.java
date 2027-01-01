import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** A @MappedSuperclass gets a mandatory field. */
class After {
    @MappedSuperclass public static abstract class Base { @Id @GeneratedValue Long id; @Column(nullable = false) String tenant = "main"; }
    @Entity(name = "Author") @Table(name = "author") public static class Author extends Base {
        String name;
    }
    @Entity(name = "Book") @Table(name = "book") public static class Book extends Base {
        String title;
    }
}
