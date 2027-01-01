import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** A constant more, stored as a type of the database. */
class After {
    enum Mood { GLAD, SAD, CALM }
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        @JdbcTypeCode(SqlTypes.NAMED_ENUM) @Column(length = 10) Mood mood;
    }
}
