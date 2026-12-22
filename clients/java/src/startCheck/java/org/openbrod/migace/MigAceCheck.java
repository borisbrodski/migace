package org.openbrod.migace;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Savepoint;
import java.sql.Statement;
import javax.sql.DataSource;

/**
 * The check at the start of an application: is the schema at the state that this application was built for?
 *
 * <p>The build of the application packs the migration script and its fingerprint file. The check reads the
 * fingerprint from that file and the one that the last run without a failure stored in the database, and throws
 * when they differ.
 *
 * <pre>
 * MigAceCheck.forSchema(dataSource, "public").verify();
 * </pre>
 *
 * <p>It sends one statement, a {@code select} on the meta table of the ledger. It sets nothing in the session and
 * changes nothing. The application needs {@code usage} on the schema and {@code select} on that table, and no more.
 */
public final class MigAceCheck {

    /** Where the build of an application puts the fingerprint file of its migration script. */
    public static final String RESOURCE = "META-INF/migace/migration-script-pg.json";

    private static final System.Logger LOG = System.getLogger(MigAceCheck.class.getName());

    private final DataSource dataSource;
    private final Connection connection;
    private final String schema;
    private ClassLoader loader;
    private String resource = RESOURCE;
    private String fingerprintFile;

    private MigAceCheck(DataSource dataSource, Connection connection, String schema) {
        this.dataSource = dataSource;
        this.connection = connection;
        this.schema = schema;
    }

    /**
     * A check of the given schema, on a connection of the data source. The connection is closed afterwards.
     * Without a schema, the check looks where the connection finds its tables.
     */
    public static MigAceCheck forSchema(DataSource dataSource, String schema) {
        return new MigAceCheck(dataSource, null, schema);
    }

    /** A check of the schema in which the connection finds its tables. The connection is closed afterwards. */
    public static MigAceCheck forSchema(DataSource dataSource) {
        return new MigAceCheck(dataSource, null, null);
    }

    /** A check of the given schema on the connection. The connection stays open and keeps its settings. */
    public static MigAceCheck forSchema(Connection connection, String schema) {
        return new MigAceCheck(null, connection, schema);
    }

    /** A check of the schema in which the connection finds its tables. The connection stays open and keeps its settings. */
    public static MigAceCheck forSchema(Connection connection) {
        return new MigAceCheck(null, connection, null);
    }

    /** Another place of the fingerprint file on the class path than {@link #RESOURCE}. */
    public MigAceCheck resource(ClassLoader classLoader, String nameOfTheResource) {
        this.loader = classLoader;
        this.resource = nameOfTheResource;
        return this;
    }

    /** The text of the fingerprint file, for an application that reads the file itself. Without a text, the file of the class path is read. */
    public MigAceCheck fingerprintFile(String text) {
        this.fingerprintFile = text;
        return this;
    }

    /**
     * Compares the fingerprint of the build with the one that the database holds, and returns when they are equal.
     *
     * @throws SchemaOutOfDateException when the schema is not at the state of this application
     * @throws SchemaCheckException when the fingerprint file or the database cannot be read
     */
    public void verify() {
        FingerprintFile file;
        String table;
        try {
            file = FingerprintFile.read(fingerprintFile != null ? fingerprintFile : textOfTheResource(), "This version of MIG-Ace");
            table = file.ledgerPrefix() + "meta";
        } catch (FingerprintFile.Unreadable e) {
            throw new SchemaCheckException("The fingerprint file of this build " + e.getMessage(), null);
        }
        String[] held = held((schema == null ? "" : quoted(schema) + ".") + quoted(table), table);
        judge(file.fingerprint, held[0], held[1]);
        LOG.log(System.Logger.Level.INFO, "The schema " + name() + " is up to date: " + file.fingerprint + ".");
    }

    /** The schema, as the messages name it. */
    private String name() {
        return schema == null ? "of the connection" : quoted(schema);
    }

    private static String quoted(String name) {
        return "\"" + name.replace("\"", "\"\"") + "\"";
    }

    private String textOfTheResource() {
        String text = textOf(loader, resource);
        if (text == null) {
            throw new SchemaCheckException("The fingerprint file " + resource + " is not on the class path. "
                + "The build of the application puts it there, next to the migration script.", null);
        }
        return text;
    }

    /**
     * The text of a resource of the class path, or nothing when it is not there. Without a class loader, the one of
     * the thread is asked, which sees the application in an application server, and else the one of this class.
     */
    static String textOf(ClassLoader classLoader, String resource) {
        ClassLoader context = Thread.currentThread().getContextClassLoader();
        ClassLoader from = classLoader != null ? classLoader : context != null ? context : MigAceCheck.class.getClassLoader();
        try (InputStream input = from.getResourceAsStream(resource)) {
            if (input == null) {
                return null;
            }
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            input.transferTo(bytes);
            return new String(bytes.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new SchemaCheckException("The resource " + resource + " cannot be read: " + e.getMessage(), e);
        }
    }

    /** The fingerprint and the state of the last run that the meta table holds; nothing for one that it does not hold. */
    private String[] held(String qualified, String table) {
        try {
            if (connection != null) {
                return read(connection, qualified);
            }
            try (Connection own = dataSource.getConnection()) {
                return read(own, qualified);
            }
        } catch (SQLException e) {
            // The table or the schema is not there: no script of MIG-Ace has run on this schema.
            if ("42P01".equals(e.getSQLState()) || "3F000".equals(e.getSQLState())) {
                throw new SchemaOutOfDateException("The schema " + name() + " has no ledger of MIG-Ace: its table " + table + " is not there. "
                    + "Run the migration script of this build first.");
            }
            throw new SchemaCheckException("The fingerprint of the schema " + name() + " cannot be read: " + e.getMessage(), e);
        }
    }

    private static String[] read(Connection on, String qualified) throws SQLException {
        // A statement that fails inside a transaction would end the transaction of the caller. The check goes back to where it started.
        Savepoint before = on.getAutoCommit() ? null : savepointOf(on);
        String[] held = new String[2];
        try (Statement statement = on.createStatement()) {
            statement.execute("select key, value from " + qualified + " where key in ('fingerprint', 'run')");
            try (ResultSet rows = statement.getResultSet()) {
                while (rows.next()) {
                    held["fingerprint".equals(rows.getString(1)) ? 0 : 1] = rows.getString(2);
                }
            }
        } catch (SQLException e) {
            if (before != null) {
                on.rollback(before);
            }
            throw e;
        }
        return held;
    }

    /**
     * A savepoint, or nothing where the connection refuses one: a connection inside a transaction of an application
     * server does. Then the check reads without it.
     */
    private static Savepoint savepointOf(Connection on) {
        try {
            return on.setSavepoint();
        } catch (SQLException e) {
            return null;
        }
    }

    /** A run that failed or has not ended comes first: then the fingerprint that the database holds is that of a run before. */
    private void judge(String built, String held, String run) {
        String state = run == null ? "" : run;
        String where = state.contains(": ") ? state.substring(state.indexOf(": ")) : "";
        if (state.startsWith("failed")) {
            throw new SchemaOutOfDateException("The last run of the migration script on the schema " + name() + " failed" + where + ". "
                + "Repair what that run reported, then run the migration script of this build.");
        }
        if (state.startsWith("running")) {
            throw new SchemaOutOfDateException("A run of the migration script on the schema " + name() + " has not ended" + where + ". "
                + "Wait for its end. If it was interrupted, run the migration script of this build again.");
        }
        if (held == null) {
            throw new SchemaOutOfDateException("The schema " + name() + " holds no fingerprint: no run of a migration script has ended there without a failure. "
                + "Run the migration script of this build first.");
        }
        if (!held.equals(built)) {
            throw new SchemaOutOfDateException("The schema " + name() + " is not at the state of this application: the database holds the fingerprint " + held
                + ", and this build has " + built + ". Run the migration script of this build first.");
        }
    }
}
