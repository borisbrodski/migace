import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** @UniqueConstraint of two columns. */
class After {
    @Entity(name = "Customer") @Table(name = "customer", uniqueConstraints = @UniqueConstraint(name = "uk_both", columnNames = { "name", "mail" })) public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        String mail;
    }
}
