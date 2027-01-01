import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** An @Index gets another name. */
class After {
    @Entity(name = "Customer") @Table(name = "customer", indexes = @Index(name = "ix_customer_mail", columnList = "mail")) public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        String mail;
    }
}
