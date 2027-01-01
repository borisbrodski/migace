import jakarta.persistence.*;
import java.math.*;
import java.time.*;
import java.util.*;

enum Cover { HARD, SOFT }
/** From Hibernate 6.6 to 7, the classes stay. */
class After {
    @Entity(name = "Author") @Table(name = "author") public static class Author {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        LocalDate born;
        Instant joined;
    }
    @Entity(name = "Book") @Table(name = "book") public static class Book {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String title;
        @ManyToOne(optional = false) Author author;
        @Column(precision = 12, scale = 2) BigDecimal price;
        @Enumerated(EnumType.STRING) @Column(length = 10) Cover cover;
        @Enumerated Cover inside;
        boolean sold;
        LocalDateTime printed;
        OffsetDateTime seen;
        UUID code;
        double weight;
        byte[] small;
        @Version long version;
        @ElementCollection Set<String> tags = new HashSet<>();
        @Lob String blurb;
        Duration reading;
        ZonedDateTime due;
        LocalTime opens;
        Float stars;
        char shelf = 'a';
    }
}
