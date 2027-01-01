import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** Two fields of one type get other names at once. */
class After {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        String road;
        String city;
    }
}
