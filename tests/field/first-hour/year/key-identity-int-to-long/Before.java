import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** The release before. */
class Before {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer {
        @Id @GeneratedValue(strategy = GenerationType.IDENTITY) Integer id;
        @Column(nullable = false) String name;
    }
}
