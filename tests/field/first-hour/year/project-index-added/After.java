import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** @Index at the table. */
class After {
    @Entity(name = "Customer") @Table(name = "customer", indexes = { @Index(name = "ix_mail", columnList = "mail"), @Index(name = "ix_both", columnList = "name, mail desc") }) public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        String mail;
    }
}
