import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** A class gets another name, the table keeps its own. */
class After {
    @Entity(name = "Client") @Table(name = "customer") public static class Client {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
    }
}
