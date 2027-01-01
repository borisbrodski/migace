import jakarta.persistence.*;
import java.math.*;
import java.time.*;
import java.util.*;

/** The release before. */
class Before {
    @Entity(name = "Author") @Table(name = "author") public static class Author {
        @Id @GeneratedValue(generator = "g") @SequenceGenerator(name = "g", sequenceName = "author_seq", allocationSize = 50) Long id;
        @Column(nullable = false) String name;
    }
}
