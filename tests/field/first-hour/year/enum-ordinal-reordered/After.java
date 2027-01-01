import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** The constants change their order, stored as numbers. */
class After {
    enum Mood { CALM, GLAD, SAD }
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        @Enumerated(EnumType.ORDINAL) @Column(length = 10) Mood mood;
    }
}
