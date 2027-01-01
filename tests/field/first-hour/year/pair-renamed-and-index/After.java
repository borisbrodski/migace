import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** A field gets another name and an index. */
class After {
    @Entity(name = "Customer") @Table(name = "customer", indexes = @Index(name = "customer_by_email", columnList = "email")) public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        String email;
    }
}
