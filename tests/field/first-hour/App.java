import jakarta.persistence.*;
import java.io.*;
import java.lang.reflect.*;
import java.math.*;
import java.nio.file.*;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.*;
import org.hibernate.boot.MetadataSources;
import org.hibernate.boot.registry.StandardServiceRegistryBuilder;
import org.hibernate.cfg.Configuration;
import org.hibernate.tool.schema.spi.SchemaManagementToolCoordinator;

/**
 * A Hibernate application for any set of entities, those that are nested in one class. It writes what it did as lines of JSON.
 *
 *   App write <class> <file> [setting=value …]        the DDL, as GenerateSchema of the Spring sample writes it
 *   App work  <class> <url> <role> [setting=value …]  an instance: it starts with ddl-auto=validate and takes commands from its input:
 *     seed <n>    n rows of every entity, and then a third of them deleted
 *     burst <n>   n rounds: each saves one of every entity, changes one and now and then deletes one that it may
 *     run / stop  rounds without an end, until "stop"
 *     read        every row of every entity
 *     restart     the instance goes and a new one comes, with its validation
 *     quit
 *   Every command ends with a line "done <command>" or "failed <command> <error>".
 *
 * The role, 0 or 1, says which rows an instance changes: two instances never touch the same one. An entity may have a method
 * "void sample(int n)" for values that a constraint asks for. NOEDGE=1 keeps to values in the middle of their types.
 */
public final class App {
    static final boolean EDGE = System.getenv("NOEDGE") == null;
    static List<Class<?>> classes(String name) throws Exception {
        List<Class<?>> found = new ArrayList<>();
        for (Class<?> each : Class.forName(name).getDeclaredClasses()) { if (Stream.of(Entity.class, MappedSuperclass.class, Embeddable.class, Converter.class).anyMatch(each::isAnnotationPresent)) { found.add(each); } }
        found.sort(Comparator.comparing(Class::getName));
        return found;
    }
    static Map<String, String> settings(String[] a, int from) { Map<String, String> m = new LinkedHashMap<>(); for (int i = from; i < a.length; i++) { m.put(a[i].split("=", 2)[0], a[i].split("=", 2)[1]); } return m; }

    public static void main(String[] a) throws Exception {
        if (a[0].equals("write")) { write(a[1], Path.of(a[2]), settings(a, 3)); } else { new App(a[1], a[2], Integer.parseInt(a[3]), settings(a, 4)).serve(); }
    }

    static void write(String name, Path file, Map<String, String> more) throws Exception {
        Files.deleteIfExists(file);
        var builder = new StandardServiceRegistryBuilder().applySetting("hibernate.dialect", "org.hibernate.dialect.PostgreSQLDialect").applySetting("hibernate.boot.allow_jdbc_metadata_access", "false");
        more.forEach(builder::applySetting);
        var registry = builder.build();
        var sources = new MetadataSources(registry);
        for (Class<?> each : classes(name)) { sources.addAnnotatedClass(each); }
        var metadata = sources.getMetadataBuilder();
        if (more.containsKey("hibernate.physical_naming_strategy")) { metadata.applyPhysicalNamingStrategy((org.hibernate.boot.model.naming.PhysicalNamingStrategy) Class.forName(more.get("hibernate.physical_naming_strategy")).getDeclaredConstructor().newInstance()); }
        Map<String, Object> script = new HashMap<>(Map.of("jakarta.persistence.schema-generation.scripts.action", "create", "jakarta.persistence.schema-generation.scripts.create-target", file.toString(), "hibernate.format_sql", "true", "hibernate.hbm2ddl.delimiter", ";"));
        script.putAll(more);
        SchemaManagementToolCoordinator.process(metadata.build(), registry, script, action -> { });
        StandardServiceRegistryBuilder.destroy(registry);
    }

    final String name, url; final int role; final Map<String, String> more; final List<Class<?>> entities = new ArrayList<>(); final Set<Class<?>> referred = new HashSet<>();
    EntityManagerFactory f; volatile boolean running; int n; final Map<Class<?>, List<Object>> keys = new HashMap<>(); final Random chance;
    App(String name, String url, int role, Map<String, String> more) throws Exception {
        this.name = name; this.url = url; this.role = role; this.more = more; this.chance = new Random(7 + role); this.n = role * 500_000 + 1;
        for (Class<?> each : classes(name)) {
            if (each.isAnnotationPresent(Entity.class)) { entities.add(each); }
            for (Field field : each.getDeclaredFields()) { if (refers(field)) { for (Class<?> t = target(field); t != null && t != Object.class; t = t.getSuperclass()) { referred.add(t); } } }
        }
        // What others refer to comes first.
        entities.sort(Comparator.comparing((Class<?> each) -> depth(each, 0)).thenComparing(Class::getName));
    }
    static boolean refers(Field f) { return Stream.of(ManyToOne.class, OneToOne.class, ManyToMany.class, OneToMany.class).anyMatch(f::isAnnotationPresent); }
    static Class<?> target(Field f) { if (Map.class.isAssignableFrom(f.getType())) { return (Class<?>) ((ParameterizedType) f.getGenericType()).getActualTypeArguments()[1]; }
        return Collection.class.isAssignableFrom(f.getType()) ? (Class<?>) ((ParameterizedType) f.getGenericType()).getActualTypeArguments()[0] : f.getType(); }
    static List<Field> fields(Class<?> type) { List<Field> all = new ArrayList<>(); for (Class<?> at = type; at != null && at != Object.class; at = at.getSuperclass()) { all.addAll(Arrays.asList(at.getDeclaredFields())); }
        all.removeIf(each -> Modifier.isStatic(each.getModifiers()) || each.isAnnotationPresent(Transient.class) || each.isSynthetic()); all.forEach(each -> each.setAccessible(true)); return all; }
    int depth(Class<?> type, int so) { if (so > 5) { return so; } int most = so; for (Field each : fields(type)) { if ((each.isAnnotationPresent(ManyToOne.class) || each.isAnnotationPresent(OneToOne.class)) && target(each) != type) { most = Math.max(most, depth(target(each), so + 1)); } } return most; }

    void open() {
        var c = new Configuration().setProperty("hibernate.connection.url", url).setProperty("hibernate.connection.username", "postgres").setProperty("hibernate.connection.password", System.getenv("MIGACE_PASSWORD")).setProperty("hibernate.hbm2ddl.auto", "validate").setProperty("hibernate.connection.pool_size", "3");
        more.forEach((key, value) -> { if (!key.equals("hibernate.physical_naming_strategy")) { c.setProperty(key, value); } });
        if (more.containsKey("hibernate.physical_naming_strategy")) { try { c.setPhysicalNamingStrategy((org.hibernate.boot.model.naming.PhysicalNamingStrategy) Class.forName(more.get("hibernate.physical_naming_strategy")).getDeclaredConstructor().newInstance()); } catch (ReflectiveOperationException e) { throw new IllegalStateException(e); } }
        try { classes(name).forEach(c::addAnnotatedClass); } catch (Exception e) { throw new IllegalStateException(e); }
        f = c.buildSessionFactory();
    }

    void serve() throws Exception {
        var in = new BufferedReader(new InputStreamReader(System.in)); Thread worker = null;
        try { open(); say("done open"); } catch (Throwable e) { say("failed open " + root(e)); return; }
        for (String line; (line = in.readLine()) != null;) {
            String[] words = line.trim().split(" ");
            try {
                switch (words[0]) {
                    case "seed" -> { int rows = Integer.parseInt(words[1]); for (int i = 0; i < rows; i++) { transaction("save", m -> { for (Class<?> each : entities) { if (!abstractOne(each)) { save(m, each); } } }); } keys.clear(); for (int i = 0; i < rows / 3; i++) { remove(); } keys.clear(); }
                    case "burst" -> { for (int i = 0; i < Integer.parseInt(words[1]); i++) { round(i); } }
                    case "run" -> { running = true; worker = new Thread(() -> { for (int i = 0; running; i++) { round(i); try { Thread.sleep(5); } catch (InterruptedException e) { return; } } }); worker.start(); }
                    case "stop" -> { running = false; if (worker != null) { worker.join(); } }
                    case "read" -> read();
                    case "restart" -> { f.close(); open(); }
                    case "quit" -> { f.close(); say("done quit"); return; }
                    default -> throw new IllegalArgumentException(line);
                }
                say("done " + words[0]);
            } catch (Throwable e) { say("failed " + words[0] + " " + root(e)); }
        }
    }
    static synchronized void say(String line) { System.out.println(line); System.out.flush(); }
    static String root(Throwable e) { Throwable at = e; while (at.getCause() != null && at.getCause() != at) { at = at.getCause(); } return (at.getClass().getSimpleName() + ": " + at.getMessage()).replaceAll("\\s+", " "); }
    boolean abstractOne(Class<?> type) { return Modifier.isAbstract(type.getModifiers()) || type.isAnnotationPresent(org.hibernate.annotations.Immutable.class); }

    interface Work { void in(EntityManager m) throws Exception; }
    final List<String[]> told = new ArrayList<>();
    /** One transaction. What it did is said when it is committed, and what refused it in place of that. */
    void transaction(String what, Work work) {
        told.clear();
        try (var held = new Held(f.createEntityManager())) { var m = held.m();
            m.getTransaction().begin();
            try { work.in(m); m.getTransaction().commit(); long now = System.currentTimeMillis() * 1000 + (System.nanoTime() / 1000) % 1000;
                for (String[] each : told) { say("{\"t\":" + now + ",\"op\":\"" + each[0] + "\",\"e\":\"" + each[1] + "\",\"id\":" + quoted(each[2]) + (each[3] == null ? "" : ",\"v\":" + each[3]) + "}"); } }
            catch (Throwable e) { if (m.getTransaction().isActive()) { m.getTransaction().rollback(); } throw e; }
        } catch (Throwable e) { say("{\"op\":\"error\",\"what\":\"" + what + "\",\"error\":" + quoted(root(e)) + "}"); }
    }
    void round(int i) {
        transaction("save", m -> { for (Class<?> each : entities) { if (!abstractOne(each)) { save(m, each); } } });
        for (Class<?> each : entities) { if (!abstractOne(each)) { transaction("change " + each.getSimpleName(), m -> change(m, each)); } }
        if (i % 4 == 3) { remove(); }
    }
    Object id(Object one) { return f.getPersistenceUnitUtil().getIdentifier(one); }
    /** The keys that this instance may change: every second one by its text. They are asked for once, and again when they are used up. */
    Object own(EntityManager m, Class<?> type) {
        List<Object> mine = keys.get(type);
        if (mine == null || mine.isEmpty()) {
            mine = new ArrayList<>(); for (Object each : m.createQuery("select e from " + f.getMetamodel().entity(type).getName() + " e", Object.class).getResultList()) { if (org.hibernate.Hibernate.getClass(each) == type && Math.floorMod(text(id(each), 0).hashCode(), 2) == role) { mine.add(id(each)); } }
            mine.sort(Comparator.comparing(each -> text(each, 0))); Collections.shuffle(mine, chance); keys.put(type, mine); m.clear();
        }
        return mine.isEmpty() ? null : mine.remove(mine.size() - 1);
    }
    void save(EntityManager m, Class<?> type) throws Exception { Object one = made(m, type, 0); m.persist(one); m.flush(); told.add(new String[] {"save", type.getSimpleName(), text(id(one), 0), json(one)}); }
    void change(EntityManager m, Class<?> type) throws Exception {
        Object key = own(m, type); if (key == null) { return; } Object one = m.find(type, key); if (one == null) { return; }
        fill(m, one, true, 0); m.flush(); told.add(new String[] {"change", type.getSimpleName(), text(key, 0), json(one)});
    }
    void remove() { for (Class<?> each : entities) { if (abstractOne(each) || referred.contains(each)) { continue; }
        transaction("delete " + each.getSimpleName(), m -> { Object key = own(m, each); if (key == null) { return; } Object one = m.find(each, key); if (one != null) { m.remove(one); m.flush(); told.add(new String[] {"delete", each.getSimpleName(), text(key, 0), null}); } }); } }
    void read() throws Exception {
        try (var held = new Held(f.createEntityManager())) { var m = held.m();
            m.getTransaction().begin(); Set<String> seen = new HashSet<>();
            for (Class<?> each : entities) { for (Object one : m.createQuery("select e from " + f.getMetamodel().entity(each).getName() + " e", Object.class).getResultList()) {
                Object real = org.hibernate.Hibernate.unproxy(one); String line = "{\"op\":\"read\",\"e\":\"" + real.getClass().getSimpleName() + "\",\"id\":" + quoted(text(id(real), 0)) + ",\"v\":" + json(real) + "}"; if (seen.add(real.getClass().getSimpleName() + id(real))) { say(line); } } }
            m.getTransaction().commit();
        }
    }

    // --- values ---------------------------------------------------------------------------------------------------------

    Object made(EntityManager m, Class<?> type, int depth) throws Exception { var maker = type.getDeclaredConstructor(); maker.setAccessible(true); Object one = maker.newInstance(); fill(m, one, false, depth); return one; }
    static boolean mandatory(Field f) {
        if (f.getType().isPrimitive()) { return true; } if (f.isAnnotationPresent(Id.class) || f.isAnnotationPresent(EmbeddedId.class)) { return true; }
        if (f.isAnnotationPresent(Column.class) && !f.getAnnotation(Column.class).nullable()) { return true; } if (f.isAnnotationPresent(Basic.class) && !f.getAnnotation(Basic.class).optional()) { return true; }
        if (f.isAnnotationPresent(ManyToOne.class) && !f.getAnnotation(ManyToOne.class).optional() || f.isAnnotationPresent(OneToOne.class) && !f.getAnnotation(OneToOne.class).optional()) { return true; }
        return f.isAnnotationPresent(JoinColumn.class) && !f.getAnnotation(JoinColumn.class).nullable() || f.isAnnotationPresent(MapsId.class);
    }
    void fill(EntityManager m, Object one, boolean again, int depth) throws Exception {
        int row = ++n;
        for (Field each : fields(one.getClass())) {
            if (Stream.of(GeneratedValue.class, Version.class, org.hibernate.annotations.CreationTimestamp.class, org.hibernate.annotations.UpdateTimestamp.class, org.hibernate.annotations.Formula.class, org.hibernate.annotations.Generated.class).anyMatch(each::isAnnotationPresent)) { continue; }
            if (each.isAnnotationPresent(Column.class) && !each.getAnnotation(Column.class).insertable()) { continue; }
            if (again && (each.isAnnotationPresent(Id.class) || each.isAnnotationPresent(EmbeddedId.class) || each.isAnnotationPresent(MapsId.class) || each.isAnnotationPresent(org.hibernate.annotations.NaturalId.class) || each.isAnnotationPresent(OneToOne.class))) { continue; }
            if (refers(each)) { refer(m, one, each, depth); continue; }
            // @EmbeddedId beside @MapsId: an empty key that Hibernate fills.
            Object value = !mandatory(each) && row % 5 == 0 ? null : value(each.getGenericType(), each, m, depth);
            if (Collection.class.isAssignableFrom(each.getType()) && again && each.get(one) != null && value != null && Arrays.stream(each.getAnnotations()).noneMatch(a -> a.annotationType().getSimpleName().equals("JdbcTypeCode"))) { @SuppressWarnings("unchecked") var now = (Collection<Object>) each.get(one); now.clear(); now.addAll((Collection<?>) value); }
            else if (Map.class.isAssignableFrom(each.getType()) && again && each.get(one) != null && value != null && Arrays.stream(each.getAnnotations()).noneMatch(a -> a.annotationType().getSimpleName().equals("JdbcTypeCode"))) { @SuppressWarnings("unchecked") var now = (Map<Object, Object>) each.get(one); now.clear(); now.putAll((Map<?, ?>) value); }
            else { each.set(one, value); }
        }
        for (Class<?> at = one.getClass(); at != Object.class; at = at.getSuperclass()) { try { Method sample = at.getDeclaredMethod("sample", int.class); sample.setAccessible(true); sample.invoke(one, row); break; } catch (NoSuchMethodException e) { /* most have none */ } }
    }
    @SuppressWarnings({"unchecked", "rawtypes"})
    void refer(EntityManager m, Object one, Field field, int depth) throws Exception {
        Class<?> target = target(field);
        if (field.isAnnotationPresent(ManyToMany.class) || field.isAnnotationPresent(OneToMany.class)) {
            String by = field.isAnnotationPresent(ManyToMany.class) ? field.getAnnotation(ManyToMany.class).mappedBy() : field.getAnnotation(OneToMany.class).mappedBy(); if (!by.isEmpty()) { return; }
            // A @OneToMany owns what it points to, so its rows are new ones.
            List<Object> some = new ArrayList<>(); if (field.isAnnotationPresent(OneToMany.class)) { if (target != one.getClass()) { Object child = made(m, target, depth + 1); m.persist(child); some.add(child); } } else { some.addAll(some(m, target, 2)); }
            Collection now = (Collection) field.get(one); if (now == null) { now = Set.class.isAssignableFrom(field.getType()) ? new HashSet<>() : new ArrayList<>(); field.set(one, now); }
            if (!field.isAnnotationPresent(OneToMany.class)) { now.clear(); } now.addAll(some); return;
        }
        if (field.isAnnotationPresent(OneToOne.class)) { if (!field.getAnnotation(OneToOne.class).mappedBy().isEmpty() || depth > 3) { return; } Object other = made(m, target, depth + 1); m.persist(other); field.set(one, other); return; }
        if (!mandatory(field) && n % 3 == 0) { field.set(one, null); return; }
        List<Object> some = some(m, target, 1);
        if (!some.isEmpty() && some.get(0) != one) { field.set(one, some.get(0)); } else if (target != one.getClass() && depth < 4) { Object other = made(m, concrete(target), depth + 1); m.persist(other); field.set(one, other); }
    }
    Class<?> concrete(Class<?> type) { if (!Modifier.isAbstract(type.getModifiers())) { return type; } return entities.stream().filter(each -> type.isAssignableFrom(each) && !abstractOne(each)).findFirst().orElseThrow(); }
    List<Object> some(EntityManager m, Class<?> type, int most) { String entity = f.getMetamodel().entity(type).getName(); return new ArrayList<>(m.createQuery("select e from " + entity + " e", Object.class).setFirstResult(chance.nextInt(5)).setMaxResults(most).getResultList()); }

    static final String[] TEXTS = {"Ann", "Jürgen Groß", "Книга", "书籍", "it's", "a\\b", "two words ", "x\ty", "é́", "100%"};
    static final LocalDateTime[] TIMES = {LocalDateTime.of(2026, 1, 15, 12, 0), LocalDateTime.of(2026, 7, 15, 12, 30, 15, 123_456_000), LocalDateTime.of(2026, 3, 29, 3, 30), LocalDateTime.of(2026, 10, 25, 2, 30), LocalDateTime.of(1950, 6, 1, 0, 0), LocalDateTime.of(2026, 12, 31, 23, 59, 59, 999_999_000), LocalDateTime.of(2400, 2, 29, 1, 2, 3)};
    Object value(Type of, Field field, EntityManager m, int depth) throws Exception {
        Class<?> t = of instanceof Class<?> c ? c : (Class<?>) ((ParameterizedType) of).getRawType(); int i = ++n; Column column = field == null ? null : field.getAnnotation(Column.class);
        boolean unique = column != null && column.unique() || field != null && (field.isAnnotationPresent(Id.class) || field.isAnnotationPresent(org.hibernate.annotations.NaturalId.class)), edge = EDGE && !unique && i % 6 == 0; int turn = (i / 6) % 4;
        if (t == String.class) { int length = column != null ? column.length() : 60; String s = TEXTS[i % TEXTS.length] + i; if (edge && length <= 255) { s = "W".repeat(length); } return s.codePointCount(0, s.length()) > length ? s.substring(s.length() - length) : s; }
        if (t == int.class || t == Integer.class) { return edge ? new int[] {0, -1, Integer.MAX_VALUE, Integer.MIN_VALUE}[turn] : i; } if (t == long.class || t == Long.class) { return edge ? new long[] {0, -1, Long.MAX_VALUE, Long.MIN_VALUE}[turn] : (long) i; }
        if (t == short.class || t == Short.class) { return edge ? new short[] {0, -1, Short.MAX_VALUE, Short.MIN_VALUE}[turn] : (short) (i % 30000); } if (t == byte.class || t == Byte.class) { return (byte) (i % 120); }
        if (t == boolean.class || t == Boolean.class) { return i % 2 == 0; } if (t == char.class || t == Character.class) { return (char) ('a' + i % 26); }
        if (t == double.class || t == Double.class) { return edge ? new double[] {0, -0.1, 1.0e300, 1.0 / 3}[turn] : i + 0.25; } if (t == float.class || t == Float.class) { return edge ? new float[] {0, -0.1f, 1.0e30f, 1f / 3}[turn] : i + 0.5f; }
        if (t == BigDecimal.class) { int p = column != null && column.precision() > 0 ? column.precision() : 38, s = column != null && (column.scale() > 0 || column.precision() > 0) ? column.scale() : 2; BigInteger most = BigInteger.TEN.pow(Math.min(p, 30)).subtract(BigInteger.ONE); return edge ? new BigDecimal(turn % 2 == 0 ? most : most.negate(), s) : new BigDecimal(BigInteger.valueOf(i % 900 + 100).min(most), Math.min(s, 2)); }
        if (t == BigInteger.class) { return BigInteger.valueOf(i); } if (t == UUID.class) { return new UUID(0x1000L + role, i); } if (t == byte[].class) { return new byte[] {0, (byte) i, (byte) 0xff}; }
        LocalDateTime time = TIMES[i % TIMES.length]; ZoneId zone = ZoneId.systemDefault();
        if (t == LocalDate.class) { return time.toLocalDate(); } if (t == LocalDateTime.class) { return time; } if (t == LocalTime.class) { return time.toLocalTime().truncatedTo(ChronoUnit.SECONDS); } if (t == Instant.class) { return time.atZone(zone).toInstant(); } if (t == OffsetDateTime.class) { return time.atZone(zone).toOffsetDateTime(); } if (t == ZonedDateTime.class) { return time.atZone(zone); }
        if (t == OffsetTime.class) { return time.toLocalTime().truncatedTo(ChronoUnit.SECONDS).atOffset(ZoneOffset.UTC); } if (t == Duration.class) { return Duration.ofSeconds(i, 500_000_000); } if (t == Year.class) { return Year.of(1900 + i % 200); } if (t == java.util.Date.class || t == java.sql.Timestamp.class) { return java.sql.Timestamp.from(time.atZone(zone).toInstant()); } if (t == java.sql.Date.class) { return java.sql.Date.valueOf(time.toLocalDate()); } if (t == Calendar.class) { return GregorianCalendar.from(time.atZone(zone)); }
        if (t == Currency.class) { return Currency.getInstance(i % 2 == 0 ? "EUR" : "USD"); } if (t == Locale.class) { return i % 2 == 0 ? Locale.GERMANY : Locale.FRENCH; } if (t == java.net.URL.class) { return java.net.URI.create("https://example.org/" + i).toURL(); } if (t == java.net.InetAddress.class) { return java.net.InetAddress.getByAddress(new byte[] {10, 0, (byte) (i >> 8), (byte) i}); }
        if (t.isEnum()) { return t.getEnumConstants()[i % t.getEnumConstants().length]; } if (t.isArray()) { Object made = Array.newInstance(t.getComponentType(), 2); for (int k = 0; k < 2; k++) { Array.set(made, k, value(t.getComponentType(), null, m, depth)); } return made; }
        if (t.isAnnotationPresent(Embeddable.class)) { Object made = made(m, t, depth + 1); return made; }
        if (of instanceof ParameterizedType p && Map.class.isAssignableFrom(t)) { Map<Object, Object> made = new HashMap<>(); for (int k = 0; k < 2; k++) { made.put(value(p.getActualTypeArguments()[0], null, m, depth), value(p.getActualTypeArguments()[1], null, m, depth)); } return made; }
        if (of instanceof ParameterizedType p && Collection.class.isAssignableFrom(t)) { Collection<Object> made = Set.class.isAssignableFrom(t) ? new HashSet<>() : new ArrayList<>(); for (int k = 0; k < 2; k++) { made.add(value(p.getActualTypeArguments()[0], null, m, depth)); } return made; }
        // A plain class: the value of a converter or of a JSON column.
        return made(m, t, depth + 1);
    }

    // --- one text for one value, whatever its type -----------------------------------------------------------------------

    String text(Object v, int depth) {
        if (v == null) { return null; } v = org.hibernate.Hibernate.unproxy(v);
        if (v instanceof BigDecimal d) { return d.signum() == 0 ? "0" : d.stripTrailingZeros().toPlainString(); } if (v instanceof Double d) { return text(new BigDecimal(d.toString()), 0); } if (v instanceof Float d) { return text(new BigDecimal(d.toString()), 0); }
        if (v instanceof java.sql.Date d) { return d.toLocalDate().toString(); } if (v instanceof java.sql.Time d) { return d.toLocalTime().toString(); } if (v instanceof java.util.Date d) { return Instant.ofEpochMilli(d.getTime()).plusNanos(d instanceof java.sql.Timestamp s ? s.getNanos() % 1_000_000 : 0).toString(); } if (v instanceof Calendar c) { return c.toInstant().toString(); }
        if (v instanceof OffsetDateTime o) { return o.toInstant().toString(); } if (v instanceof ZonedDateTime z) { return z.toInstant().toString(); } if (v instanceof OffsetTime o) { return o.withOffsetSameInstant(ZoneOffset.UTC).toString(); } if (v instanceof Enum<?> e) { return e.name(); } if (v instanceof byte[] b) { return HexFormat.of().formatHex(b); }
        if (v.getClass().isArray()) { List<Object> all = new ArrayList<>(); for (int i = 0; i < Array.getLength(v); i++) { all.add(Array.get(v, i)); } v = all; }
        if (v instanceof Map<?, ?> map) { return map.entrySet().stream().map(each -> text(each.getKey(), depth) + "=" + text(each.getValue(), depth)).sorted().collect(Collectors.joining(", ", "{", "}")); }
        if (v instanceof Collection<?> c) { Stream<String> all = c.stream().map(each -> String.valueOf(text(each, depth))); return (v instanceof List ? all : all.sorted()).collect(Collectors.joining(", ", "[", "]")); }
        if (v.getClass().isAnnotationPresent(Entity.class)) { return "#" + text(id(v), 0); }
        if (v.getClass().getEnclosingClass() != null && v.getClass().getEnclosingClass().getName().equals(name) && !v.getClass().isEnum()) { List<String> all = new ArrayList<>(); for (Field each : fields(v.getClass())) { try { all.add(each.getName() + "=" + text(each.get(v), depth + 1)); } catch (IllegalAccessException e) { throw new IllegalStateException(e); } } Collections.sort(all); return "(" + String.join(", ", all) + ")"; }
        return v.toString();
    }
    /** The fields of an entity; those of an embedded value one by one, so that a field that comes or goes is seen alone. */
    String json(Object one) throws Exception { List<String> all = new ArrayList<>(); put(all, "", one); return "{" + String.join(",", all) + "}"; }
    void put(List<String> all, String before, Object one) throws Exception {
        for (Field each : fields(one.getClass())) {
            if (each.isAnnotationPresent(Version.class) || each.isAnnotationPresent(org.hibernate.annotations.Formula.class)) { continue; } Object v = each.get(one);
            if (each.isAnnotationPresent(Embedded.class) && v != null) { put(all, before + each.getName() + ".", v); } else { String s = text(v, 0); all.add(quoted(before + each.getName()) + ":" + (s == null ? "null" : quoted(s))); }
        }
    }
    static String quoted(String s) { StringBuilder b = new StringBuilder("\""); for (char c : s.toCharArray()) { if (c == '"' || c == '\\') { b.append('\\').append(c); } else if (c < 32 || c > 126) { b.append(String.format("\\u%04x", (int) c)); } else { b.append(c); } } return b.append('"').toString(); }

    /** An EntityManager that closes itself: the one of Hibernate 5 does not say that it can. */
    record Held(EntityManager m) implements AutoCloseable { @Override public void close() { m.close(); } }
}
