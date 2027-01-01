import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** A new entity with @MapsId. */
class After {
    @Entity(name = "Author") @Table(name = "author") public static class Author {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
    }
    @Entity(name = "Portrait") @Table(name = "portrait") public static class Portrait {
        @Id Long id;
        @OneToOne @MapsId Author author;
        String file;
    }
}
