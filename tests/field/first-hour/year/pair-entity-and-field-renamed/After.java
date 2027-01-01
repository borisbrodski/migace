import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** An entity and one of its fields get other names. */
class After {
    @Entity(name = "Client") @Table(name = "client") public static class Client {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        String email;
    }
}
