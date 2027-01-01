import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** A composite key becomes a surrogate. */
class After {
    @Entity(name = "OrderLine") @Table(name = "order_line") public static class OrderLine {
        @Id @GeneratedValue Long id;
        long orderId;
        int line;
        int amount;
    }
}
