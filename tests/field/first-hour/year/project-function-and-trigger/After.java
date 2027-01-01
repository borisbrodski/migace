import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** A trigger that fills a column beside the entities. */
class After {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        @Column(insertable = false, updatable = false) String loud;
    }
}
