import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** Two entities, one of which refers to the other, get other names. */
class After {
    @Entity(name = "Writer") @Table(name = "writer") public static class Writer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
    }
    @Entity(name = "Novel") @Table(name = "novel") public static class Novel {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String title;
        @ManyToOne Writer writer;
    }
}
