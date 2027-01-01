import jakarta.persistence.*;
import java.io.Serializable;
import java.math.*;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

/** A field gets a converter that writes another text. */
class After {
    @Converter public static class Loud implements AttributeConverter<String, String> { public String convertToDatabaseColumn(String s) { return s == null ? null : "#" + s; } public String convertToEntityAttribute(String s) { return s == null ? null : s.startsWith("#") ? s.substring(1) : s; } }
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer {
        @Id @GeneratedValue Long id;
        @Column(nullable = false) String name;
        @Convert(converter = Loud.class) @Column(length = 300) String color;
    }
}
