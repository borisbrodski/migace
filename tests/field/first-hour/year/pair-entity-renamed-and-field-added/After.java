import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** An entity gets another name and a new field. */
class After {
    @Entity(name = "Client") @Table(name = "client") public static class Client {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        String mail;
        Integer points;
    }
}
