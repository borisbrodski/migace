import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** An entity goes to another schema. */
class After {
    @Entity(name = "Customer") @Table(name = "customer", schema = "crm") public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
    }
}
