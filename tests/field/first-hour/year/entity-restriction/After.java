import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** @SQLRestriction with a field. */
class After {
    @Entity(name = "Customer") @SQLRestriction("hidden = false") @Table(name = "customer") public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        @Column(nullable = false) @ColumnDefault("false") boolean hidden;
        void sample(int n) { hidden = false; }
    }
}
