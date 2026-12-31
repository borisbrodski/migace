import jakarta.persistence.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import org.hibernate.boot.MetadataSources;
import org.hibernate.boot.registry.StandardServiceRegistryBuilder;
import org.hibernate.cfg.Configuration;
import org.hibernate.tool.schema.spi.SchemaManagementToolCoordinator;

/**
 * What a Hibernate project does with its entities, for the classes that are nested in one class of Kinds.java.
 *
 *   Schema write <kind> <file> [setting=value …]   the DDL, as GenerateSchema of the Spring sample writes it
 *   Schema start <kind> <url> [setting=value …]    the application starts with ddl-auto=validate, writes one row of every entity
 *                                                  and reads all rows; rows=<n> writes n of every entity, each in a transaction, with pause=<ms> behind it
 */
public final class Schema {
    static List<Class<?>> entities(String kind) throws Exception {
        List<Class<?>> found = new ArrayList<>();
        for (Class<?> each : Class.forName(kind).getDeclaredClasses()) { if (each.isAnnotationPresent(Entity.class) || each.isAnnotationPresent(MappedSuperclass.class) || each.isAnnotationPresent(Embeddable.class)) { found.add(each); } }
        found.sort(Comparator.comparing(Class::getName));
        return found;
    }

    public static void main(String[] a) throws Exception {
        Map<String, String> more = new LinkedHashMap<>();
        for (int i = 3; i < a.length; i++) { more.put(a[i].split("=", 2)[0], a[i].split("=", 2)[1]); }
        if (a[0].equals("write")) { write(a[1], Path.of(a[2]), more); } else { start(a[1], a[2], more); }
    }

    static void write(String kind, Path file, Map<String, String> more) throws Exception {
        Files.deleteIfExists(file);
        var builder = new StandardServiceRegistryBuilder().applySetting("hibernate.dialect", "org.hibernate.dialect.PostgreSQLDialect").applySetting("hibernate.boot.allow_jdbc_metadata_access", "false");
        more.forEach(builder::applySetting);
        var registry = builder.build();
        var sources = new MetadataSources(registry);
        entities(kind).forEach(sources::addAnnotatedClass);
        Map<String, Object> script = new HashMap<>(Map.of("jakarta.persistence.schema-generation.scripts.action", "create", "jakarta.persistence.schema-generation.scripts.create-target", file.toString(), "hibernate.format_sql", "true", "hibernate.hbm2ddl.delimiter", ";"));
        script.putAll(more);
        SchemaManagementToolCoordinator.process(sources.buildMetadata(), registry, script, action -> { });
        StandardServiceRegistryBuilder.destroy(registry);
    }

    static void start(String kind, String url, Map<String, String> more) throws Exception {
        var c = new Configuration().setProperty("hibernate.connection.url", url).setProperty("hibernate.connection.username", "postgres").setProperty("hibernate.connection.password", System.getenv("MIGACE_PASSWORD")).setProperty("hibernate.hbm2ddl.auto", "validate");
        int rows = Integer.parseInt(more.getOrDefault("rows", "1")); more.remove("rows"); long pause = Long.parseLong(more.getOrDefault("pause", "0")); more.remove("pause");
        more.forEach(c::setProperty);
        entities(kind).forEach(c::addAnnotatedClass);
        try (EntityManagerFactory f = c.buildSessionFactory(); EntityManager m = f.createEntityManager()) {
            int written = 0, read = 0;
            for (int i = 0; i < rows; i++) {
                m.getTransaction().begin();
                for (Class<?> each : entities(kind)) { if (each.isAnnotationPresent(Entity.class) && !Modifier.isAbstract(each.getModifiers())) { m.persist(filled(each, m, 0)); written++; } }
                m.getTransaction().commit(); m.clear(); Thread.sleep(pause);
            }
            for (Class<?> each : entities(kind)) { if (each.isAnnotationPresent(Entity.class)) { read += m.createQuery("from " + f.getMetamodel().entity(each).getName(), Object.class).getResultList().size(); } }
            System.out.println("started, wrote " + written + ", read " + read);
        }
    }

    static int count = (int) (System.currentTimeMillis() % 1_000_000);

    /** An instance with a value in every field that needs no other entity, and new entities in the references that must be there. */
    static Object filled(Class<?> type, EntityManager m, int depth) throws Exception {
        var made = type.getDeclaredConstructor(); made.setAccessible(true);
        Object one = made.newInstance();
        for (Class<?> at = type; at != Object.class; at = at.getSuperclass()) {
            for (Field field : at.getDeclaredFields()) {
                if (Modifier.isStatic(field.getModifiers()) || field.isAnnotationPresent(GeneratedValue.class) || field.isAnnotationPresent(Version.class) || field.isAnnotationPresent(Transient.class)) { continue; }
                field.setAccessible(true);
                boolean reference = field.isAnnotationPresent(ManyToOne.class) || field.isAnnotationPresent(OneToOne.class);
                if (reference) {
                    if (depth > 3 || field.isAnnotationPresent(OneToOne.class) && !field.getAnnotation(OneToOne.class).mappedBy().isEmpty() || field.getType() == type) { continue; }
                    Object other = filled(field.getType(), m, depth + 1); m.persist(other); field.set(one, other);
                } else { Object value = value(field, m, depth); if (value != null) { field.set(one, value); } }
            }
        }
        return one;
    }

    static Object value(Field field, EntityManager m, int depth) throws Exception {
        Class<?> t = field.getType(); int n = ++count;
        if (t == String.class) { int length = field.isAnnotationPresent(Column.class) ? field.getAnnotation(Column.class).length() : 20; String s = "v" + n; return s.length() > length ? s.substring(s.length() - length) : s; }
        if (t == int.class || t == Integer.class) { return n; } if (t == long.class || t == Long.class) { return (long) n; } if (t == short.class) { return (short) (n % 30000); }
        if (t == boolean.class || t == Boolean.class) { return true; } if (t == double.class) { return 1.5; } if (t == float.class) { return 1.5f; }
        if (t == java.math.BigDecimal.class) { return new java.math.BigDecimal("12.50"); } if (t == UUID.class) { return UUID.randomUUID(); } if (t == byte[].class) { return new byte[] {1, 2, 3}; }
        if (t == java.time.LocalDate.class) { return java.time.LocalDate.now(); } if (t == java.time.LocalDateTime.class) { return java.time.LocalDateTime.now(); } if (t == java.time.Instant.class) { return java.time.Instant.now(); }
        if (t == java.time.OffsetDateTime.class) { return java.time.OffsetDateTime.now(); } if (t == java.time.LocalTime.class) { return java.time.LocalTime.NOON; } if (t == java.time.Duration.class) { return java.time.Duration.ofMinutes(3); }
        if (t == String[].class) { return new String[] {"a", "b"}; } if (t.isEnum()) { return t.getEnumConstants()[t.getEnumConstants().length - 1]; }
        if (t.isAnnotationPresent(Embeddable.class)) { return filled(t, m, depth + 1); }
        return null;
    }
}
