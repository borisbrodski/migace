import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** A natural key becomes a surrogate. */
class After {
    @Entity(name = "Country") @Table(name = "country") public static class Country {
        @Id @GeneratedValue Long id;
        @Column(nullable = false, unique = true, length = 20) String code;
        @Column(nullable = false) String name;
    }
}
