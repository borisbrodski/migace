import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** An audited entity gets a field. */
class After {
    @Entity(name = "Customer") @org.hibernate.envers.Audited @Table(name = "customer") public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        String phone;
    }
}
