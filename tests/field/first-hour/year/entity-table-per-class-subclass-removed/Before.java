import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** The release before. */
class Before {
    @Entity(name = "Payment") @Table(name = "payment") @Inheritance(strategy = InheritanceType.TABLE_PER_CLASS) public static abstract class Payment {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) long cents;
    }
    @Entity(name = "Card") @Table(name = "card") public static class Card extends Payment {
        @Column(length = 4) String digits;
    }
    @Entity(name = "Cash") @Table(name = "cash") public static class Cash extends Payment {
        String till;
    }
    @Entity(name = "Voucher") @Table(name = "voucher") public static class Voucher extends Payment {
        @Column(length = 20) String code;
    }
}
