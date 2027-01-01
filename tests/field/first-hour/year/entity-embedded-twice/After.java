import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** A second one with @AttributeOverride. */
class After {
    @Embeddable public static class Address { String street; @Column(length = 10) String zip; }
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        @Embedded Address home;
        @Embedded @AttributeOverrides({ @AttributeOverride(name = "street", column = @Column(name = "bill_street")), @AttributeOverride(name = "zip", column = @Column(name = "bill_zip", length = 10)) }) Address bill;
    }
}
