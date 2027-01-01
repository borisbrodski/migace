import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** The release before. */
class Before {
    @Embeddable public static class LineKey implements Serializable { long orderId; int line; public boolean equals(Object o) { return o instanceof LineKey k && k.orderId == orderId && k.line == line; } public int hashCode() { return line; } }
    @Entity(name = "OrderLine") @Table(name = "order_line") public static class OrderLine {
        @EmbeddedId LineKey id;
        int amount;
    }
}
