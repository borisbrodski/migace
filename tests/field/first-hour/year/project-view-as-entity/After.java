import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** A view as an entity. */
class After {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
    }
    @Entity(name = "Total") @Table(name = "v_total") @Immutable @View(query = "select min(id) as id, name, count(*) as many from customer group by name") public static class Total {
        @Id Long id;
        String name;
        long many;
    }
}
