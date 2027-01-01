import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** Fields go to a @SecondaryTable. */
class After {
    @Entity(name = "Customer") @Table(name = "customer") @SecondaryTable(name = "customer_detail") public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        @Column(table = "customer_detail") String notes;
    }
}
