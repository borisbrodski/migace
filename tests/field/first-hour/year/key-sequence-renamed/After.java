import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** Another name of the sequence. */
class After {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer {
        @Id @GeneratedValue @SequenceGenerator(name = "s", sequenceName = "client_numbers") Long id;
        @Column(nullable = false) String name;
    }
}
