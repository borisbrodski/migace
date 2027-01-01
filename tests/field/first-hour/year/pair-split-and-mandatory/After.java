import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** Fields go to a new entity and become mandatory there. */
class After {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
    }
    @Entity(name = "Residence") @Table(name = "residence") public static class Residence {
        @Id @GeneratedValue Long id;
        @ManyToOne(optional = false) Customer customer;
        @Column(nullable = false) String street;
    }
}
