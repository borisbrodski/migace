import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** The class above gets a field. */
class After {
    @Entity(name = "Payment") @Table(name = "payment") @Inheritance(strategy = InheritanceType.TABLE_PER_CLASS) public static abstract class Payment {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) long cents;
        String note;
    }
    @Entity(name = "Card") @Table(name = "card") public static class Card extends Payment {
        @Column(length = 4) String digits;
    }
    @Entity(name = "Cash") @Table(name = "cash") public static class Cash extends Payment {
        String till;
    }
}
