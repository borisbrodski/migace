import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** A constant gets another name. */
class After {
    enum Mood { GLAD, SAD, QUIET }
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        @Enumerated(EnumType.STRING) @Column(length = 10) Mood mood;
    }
}
