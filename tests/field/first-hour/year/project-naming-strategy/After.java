import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** Names with underscores. */
class After {
    @Entity(name = "OrderLine") public static class OrderLine {
        @Id @GeneratedValue Long id;
        String bookTitle;
        @Column(nullable = false) int unitPrice;
        @ManyToOne OrderLine replacedBy;
    }
}
