package shop;

import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.MappedSuperclass;
import jakarta.persistence.SequenceGenerator;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;

/** A row whose key the shop takes from its one sequence, bookshop_seq, fifty keys at a time. */
@MappedSuperclass
public abstract class Keyed {

    /** A time without a zone and without a set number of digits for the second, as the shop has it since its first release. */
    static final String TIMESTAMP = "timestamp";

    /** The time of now as the database keeps it: PostgreSQL has six digits for the second. */
    static LocalDateTime now() {
        return LocalDateTime.now().truncatedTo(ChronoUnit.MICROS);
    }

    @Id
    @GeneratedValue(strategy = GenerationType.SEQUENCE, generator = "bookshop_seq")
    @SequenceGenerator(name = "bookshop_seq", sequenceName = "bookshop_seq", allocationSize = 50)
    private Long id;

    public Long getId() {
        return id;
    }
}
