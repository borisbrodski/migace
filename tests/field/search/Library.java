import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.*;
import java.time.Duration;
import java.util.*;
import org.openbrod.migace.*;

/**
 * An application that migrates with the library of MIG-Ace, as the page "Running migrations" shows it.
 *
 *   java -cp <lib of the runner>/* Library.java <address> <user> <script> <all|start|finish|again> [install] [odd] [keep] [veto] [patience=2] [attempts=2] [open]
 *
 * The password comes from MIGACE_PASSWORD. "odd": the connection has unusual settings, as an application may have them.
 * "keep": the connection is looked at before and after the call, and every difference is a line "CHANGED ...": the page
 * promises that it comes back as it was, with its settings and without a lock, after a failed run too. "open": the caller
 * has an open transaction with a row of its own (the table own_work). Exit code 0, or 1 with the name of the exception.
 */
public class Library {
    static final String[] ODD = {"search_path = elsewhere, public", "lock_timeout = '777ms'", "statement_timeout = '88888ms'", "standard_conforming_strings = off", "escape_string_warning = off",
        "client_min_messages = error", "datestyle = 'ISO, DMY'", "intervalstyle = sql_standard", "timezone = 'Asia/Tokyo'", "bytea_output = escape", "extra_float_digits = 0", "default_transaction_isolation = serializable",
        "client_connection_check_interval = '7s'", "quote_all_identifiers = on", "enable_seqscan = off", "application_name = 'the shop'", "idle_in_transaction_session_timeout = '99s'"};

    static Map<String, String> look(Connection connection) throws SQLException {
        Map<String, String> found = new TreeMap<>();
        // The JDBC side first: a question of its own must not end or begin anything that the caller did not.
        found.put("jdbc autocommit", "" + connection.getAutoCommit());
        try (Statement statement = connection.createStatement()) {
            statement.execute("load 'plpgsql'");   // its settings are there from its first use on, and are no change of anybody
            for (String sql : new String[] {"select name, setting from pg_settings where context in ('user', 'superuser')",
                "select 'lock ' || locktype || ' ' || classid || ' ' || objid || ' ' || mode, 'held' from pg_locks where pid = pg_backend_pid() and locktype = 'advisory'",
                "select 'temporary ' || p.oid::regprocedure, 'there' from pg_proc p where p.pronamespace = pg_my_temp_schema()",
                "select 'temporary ' || c.relname, 'there' from pg_class c where c.relnamespace = pg_my_temp_schema()",
                "select 'prepared ' || name, 'there' from pg_prepared_statements where name !~ '^S_'", "select 'channel ' || c, 'there' from pg_listening_channels() c"}) {
                try (ResultSet rows = statement.executeQuery(sql)) { while (rows.next()) { found.put(rows.getString(1), rows.getString(2)); } }
            }
        }
        found.put("jdbc isolation", "" + connection.getTransactionIsolation());
        found.put("jdbc read only", "" + connection.isReadOnly());
        return found;
    }

    public static void main(String[] given) throws Exception {
        List<String> options = Arrays.asList(given).subList(4, given.length);
        Path script = Path.of(given[2]);
        int code = 0;
        try (Connection connection = DriverManager.getConnection(given[0], given[1], System.getenv("MIGACE_PASSWORD"))) {
            if (options.contains("odd")) { try (Statement statement = connection.createStatement()) { for (String each : ODD) { statement.execute("set " + each); } } }
            if (options.contains("open")) { connection.setAutoCommit(false); try (Statement statement = connection.createStatement()) { statement.execute("insert into public.own_work values (1)"); } }
            boolean keep = options.contains("keep") && !options.contains("open");
            Map<String, String> before = keep ? look(connection) : Map.of();
            StartMigration migration = MigAce.forSchema(connection, "public").onNotice(System.out::println)
                .script(Files.readString(script), script.getFileName().toString(), Files.readString(Path.of(given[2].replaceAll("\\.sql$", ".json"))));
            if (options.contains("install")) { migration.installIfEmpty(); }
            if (options.contains("veto")) { migration.veto(() -> "the shop does not want it"); }
            for (String each : options) { if (each.startsWith("patience=")) { migration.waitForRun(Duration.ofSeconds(Long.parseLong(each.substring(9)))); } }
            for (String each : options) { if (each.startsWith("attempts=")) { migration.parameter("lock_attempts", each.substring(9)).parameter("lock_timeout", "1s"); } }
            try {
                switch (given[3]) { case "start" -> migration.migrateStart(); case "finish" -> migration.migrateFinish(); case "again" -> migration.migrateDecidingAgain(); default -> migration.migrateIfRequired(); }
            } catch (RuntimeException e) {
                code = 1; System.out.println("THROWN " + e.getClass().getSimpleName() + ": " + e.getMessage());
            }
            if (keep) {
                Map<String, String> after = look(connection); Set<String> names = new TreeSet<>(before.keySet()); names.addAll(after.keySet());
                for (String name : names) { if (!Objects.equals(before.get(name), after.get(name))) { System.out.println("CHANGED " + name + ": " + before.get(name) + " -> " + after.get(name)); } }
                System.out.println("LOOKED at " + before.size() + " things");
            }
            if (options.contains("open")) { System.out.println("autocommit is " + connection.getAutoCommit()); connection.rollback(); }
        }
        System.exit(code);
    }
}
