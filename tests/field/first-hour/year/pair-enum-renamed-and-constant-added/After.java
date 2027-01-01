import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** A field with an enum gets another name, and the enum a constant. */
class After {
    public enum Status { NEW, PAID, SENT }
    @Entity(name = "Orders") @Table(name = "orders") public static class Orders {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String number;
        @Enumerated(EnumType.STRING) Status state;
    }
}
