import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** An embedded value becomes an entity. */
class After {
    @Entity(name = "Address") @Table(name = "address") public static class Address {
        @Id @GeneratedValue Long id;
        String street;
        @Column(length = 10) String zip;
    }
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        @OneToOne Address home;
    }
}
