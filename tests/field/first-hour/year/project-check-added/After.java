import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** @Check at a field. */
class After {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        @Check(name = "ck_points", constraints = "points >= 0") int points;
        void sample(int n) { points = Math.abs(points % 1000); }
    }
}
