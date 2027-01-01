import jakarta.persistence.*;
import java.math.*;
import java.time.*;
import java.util.*;

/** From Hibernate 5.6 to 7 with identities. */
class After {
    @Entity(name = "Author") @Table(name = "author") public static class Author {
        @Id @GeneratedValue(strategy = GenerationType.IDENTITY) Long id;
        @Column(nullable = false) String name;
    }
}
