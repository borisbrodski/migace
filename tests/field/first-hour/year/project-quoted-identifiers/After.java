import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** globally_quoted_identifiers comes. */
class After {
    @Entity(name = "OrderLine") public static class OrderLine {
        @Id @GeneratedValue Long id;
        String bookTitle;
    }
}
