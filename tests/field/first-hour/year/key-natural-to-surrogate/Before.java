import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** The release before. */
class Before {
    @Entity(name = "Country") @Table(name = "country") public static class Country {
        @Id @Column(length = 20) String code;
        @Column(nullable = false) String name;
    }
}
