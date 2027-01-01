import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** Two fields become an embedded value, the columns stay. */
class After {
    @Embeddable public static class Address { String street; @Column(length = 10) String zip; }
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        @Embedded Address home;
    }
}
