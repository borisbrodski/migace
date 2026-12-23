package org.openbrod.migace;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.SQLWarning;
import java.sql.Statement;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.logging.Logger;
import javax.sql.DataSource;

/**
 * Runs a migration script of MIG-Ace.
 *
 * <p>All logic of a migration is in the script. This library sends it to the database, one statement
 * at a time, stops at the first error and passes the notices of the database on.
 *
 * <pre>
 * MigAce.execFromJar(BookshopApp.class, "/migace/migration-script-pg.sql", dataSource);
 * </pre>
 */
public final class MigAce {

    private static final Logger LOG = Logger.getLogger(MigAce.class.getName());

    private final String script;
    private final Map<String, String> parameters = new LinkedHashMap<>();
    private NoticeListener listener = LOG::info;
    private String fingerprintFile;
    private String scriptName;
    private boolean always;
    private Veto veto;

    private MigAce(String script) {
        this.script = script;
    }

    /** Reads the script from a resource of the JAR that holds the given class, and runs it on a connection of the data source. */
    public static void execFromJar(Class<?> classOfTheJar, String resource, DataSource dataSource) {
        fromJar(classOfTheJar, resource).exec(dataSource);
    }

    /** Reads the script from a resource of the JAR that holds the given class, and runs it on the connection. */
    public static void execFromJar(Class<?> classOfTheJar, String resource, Connection connection) {
        fromJar(classOfTheJar, resource).exec(connection);
    }

    /** A script from a resource of the JAR that holds the given class. Set parameters and a listener, then call {@code exec}. */
    public static MigAce fromJar(Class<?> classOfTheJar, String resource) {
        try (InputStream input = classOfTheJar.getResourceAsStream(resource)) {
            if (input == null) {
                throw new MigrationFailedException("No migration script at the resource \"" + resource + "\" of the JAR of " + classOfTheJar.getName() + ".", null, true, null);
            }
            MigAce migration = new MigAce(textOf(input));
            // The build puts the fingerprint file next to the script. With it the database is asked first.
            try (InputStream file = classOfTheJar.getResourceAsStream(fingerprintFileOf(resource))) {
                return file == null ? migration : migration.fingerprintFile(textOf(file), resource.substring(resource.lastIndexOf('/') + 1));
            }
        } catch (IOException e) {
            throw new MigrationFailedException("The migration script at the resource \"" + resource + "\" cannot be read: " + e.getMessage(), null, true, e);
        }
    }

    /** The fingerprint file of a script: the name of the script with {@code .json} in place of {@code .sql}. */
    static String fingerprintFileOf(String script) {
        return (script.endsWith(".sql") ? script.substring(0, script.length() - ".sql".length()) : script) + ".json";
    }

    private static String textOf(InputStream input) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        input.transferTo(bytes);
        return new String(bytes.toByteArray(), StandardCharsets.UTF_8);
    }

    /**
     * The start of an application: the script that its build packed is sent when the database does not hold its
     * fingerprint, and the schema is verified. The script gets the schema as its parameter.
     */
    public static StartMigration forSchema(DataSource dataSource, String schema) {
        return new StartMigration(dataSource, null, schema);
    }

    /** The same for the schema in which the connection finds its tables. */
    public static StartMigration forSchema(DataSource dataSource) {
        return new StartMigration(dataSource, null, null);
    }

    /** The same on a connection, which stays open and gets back the autocommit setting it had. */
    public static StartMigration forSchema(Connection connection, String schema) {
        return new StartMigration(null, connection, schema);
    }

    /** The same on a connection, for the schema in which it finds its tables. */
    public static StartMigration forSchema(Connection connection) {
        return new StartMigration(null, connection, null);
    }

    /** A script that is given as text. */
    public static MigAce script(String text) {
        return new MigAce(text);
    }

    /** A parameter of the run. The script reads it as the session setting {@code migace.<name>}; {@code schema} is the schema of the migration. */
    public MigAce parameter(String name, String value) {
        if (!name.matches("\\w+")) {
            throw new MigrationFailedException("The name of a parameter is made of letters, digits and underscores: \"" + name + "\".", null, true, null);
        }
        parameters.put(name, value);
        return this;
    }

    /**
     * The fingerprint file that the build wrote next to the script, and the file name of the script. With it the
     * database is asked first: a database that has run this script gets no statement of it.
     */
    public MigAce fingerprintFile(String text, String nameOfTheScript) {
        this.fingerprintFile = text;
        this.scriptName = nameOfTheScript;
        return this;
    }

    /** Sends the script also to a database that has run it. */
    public MigAce always() {
        this.always = true;
        return this;
    }

    /**
     * The caller of a run can refuse to go on at the point where the script could still take back what it did: in the
     * phase finish, right after the mark that older instances of the application read, and before the first part.
     */
    @FunctionalInterface
    public interface Veto {
        /** The reason to stop here, or null to go on. */
        String reason();
    }

    /** Asks the caller before the phase finish goes on behind its mark. With a reason the run takes the mark back and fails with the reason. */
    public MigAce veto(Veto asked) {
        this.veto = asked;
        return this;
    }

    /** Where the notices of the database go. Without a listener they go to the logging of the JDK. */
    public MigAce onNotice(NoticeListener noticeListener) {
        this.listener = noticeListener;
        return this;
    }

    /** Runs the script on a connection of the data source. The connection is closed afterwards. */
    public void exec(DataSource dataSource) {
        try (Connection connection = dataSource.getConnection()) {
            exec(connection);
        } catch (SQLException e) {
            throw new MigrationFailedException(e.getMessage(), e.getSQLState(), false, e);
        }
    }

    /** Runs the script on the connection. The connection stays open and gets back the autocommit setting it had. */
    public void exec(Connection connection) {
        Script.Parts parts = Script.read(script);
        String expected = fingerprintFile == null ? null : fingerprintOf(fingerprintFile, scriptName);
        try {
            boolean autoCommit = connection.getAutoCommit();
            // Every statement of the script is a transaction of its own.
            connection.setAutoCommit(true);
            try {
                MigrationFailedException first = null;
                try {
                    for (Map.Entry<String, String> parameter : parameters.entrySet()) {
                        send(connection, "select set_config('migace." + parameter.getKey() + "', '" + parameter.getValue().replace("'", "''") + "', false)", null);
                    }
                    // The script cannot see which settings exist. It learns the names from this list and refuses one it does not know.
                    if (!parameters.isEmpty()) {
                        send(connection, "select set_config('migace.parameters', '" + String.join(",", parameters.keySet()) + "', false)", null);
                    }
                    // The first check: a database that holds the fingerprint of this script has run it, and gets no statement of it.
                    boolean asks = expected != null && parts.storedFingerprint != null && !always && !"all".equals(parameters.get("replace_objects"));
                    if (asks && expected.equals(stored(connection, parts.storedFingerprint))) {
                        // A database that is started at the script answers like one that is finished at it; only the second is up to date.
                        listener.notice("start".equals(parameters.get("phase"))
                            ? "The phase start of this script has run on this database: " + expected + ". The phase finish is a run of its own."
                            : "The database is up to date: " + expected + ".");
                    } else {
                        for (Script.Statement statement : parts.main) {
                            sendStatement(connection, statement);
                        }
                    }
                } catch (MigrationFailedException e) {
                    first = e;
                }
                // The statements after "-- @migace finally" are sent in any case. An error among them never hides the first one.
                for (Script.Statement statement : parts.always) {
                    try {
                        sendStatement(connection, statement);
                    } catch (MigrationFailedException e) {
                        if (first == null) {
                            first = e;
                        } else {
                            first.addSuppressed(e);
                        }
                    }
                }
                if (first != null) {
                    throw first;
                }
            } finally {
                connection.setAutoCommit(autoCommit);
            }
        } catch (SQLException e) {
            throw new MigrationFailedException(e.getMessage(), e.getSQLState(), false, e);
        }
    }

    /**
     * The fingerprint of a fingerprint file. A file that cannot be read, that has another form, or that names another
     * script than the one given does not belong to this script: it is refused.
     */
    private static String fingerprintOf(String text, String script) {
        try {
            FingerprintFile file = FingerprintFile.read(text, "This runner");
            if (!script.equals(file.script)) {
                throw new FingerprintFile.Unreadable("belongs to the script " + file.script + ", not to " + script + ".");
            }
            return file.fingerprint;
        } catch (FingerprintFile.Unreadable e) {
            throw new MigrationFailedException("The fingerprint file next to the script " + e.getMessage(), null, true, null);
        }
    }

    /**
     * The fingerprint that the database holds, as the query of the script reads it. No row, several rows, no value,
     * and a query that the database refuses are all no fingerprint: then the script is sent, and it says what is wrong.
     */
    private Object stored(Connection connection, String query) {
        try {
            Object[] values = send(connection, query, null);
            return values.length == 1 ? values[0] : null;
        } catch (MigrationFailedException e) {
            return null;
        }
    }

    private void sendStatement(Connection connection, Script.Statement statement) {
        if (statement.veto) {
            askTheCaller(connection, statement);
        } else if (statement.guard == null || guardSays(send(connection, statement.guard, statement.label), statement)) {
            send(connection, statement.sql, statement.label);
        }
    }

    /**
     * A statement that takes back: without a caller to ask, neither it nor its guard is sent. The caller is asked when
     * the guard says that the run is at the point. When it refuses, the statement is sent and the run fails with the reason.
     */
    private void askTheCaller(Connection connection, Script.Statement statement) {
        if (veto == null || (statement.guard != null && !guardSays(send(connection, statement.guard, statement.label), statement))) {
            return;
        }
        String reason = veto.reason();
        if (reason != null) {
            send(connection, statement.sql, statement.label);
            throw new MigrationFailedException(reason, null, false, null);
        }
    }

    /**
     * Sends one statement. Returns the first values of its rows, up to two of them: enough to judge the answer of a guard.
     * The notices of the statement reach the listener, also when the statement fails.
     */
    private Object[] send(Connection connection, String sql, String label) {
        try (Statement statement = connection.createStatement()) {
            Notices notices = new Notices(statement, listener);
            try {
                boolean hasRows = statement.execute(sql);
                java.util.List<Object> values = new java.util.ArrayList<>();
                if (hasRows) {
                    try (ResultSet rows = statement.getResultSet()) {
                        while (values.size() < 2 && rows.next()) {
                            values.add(rows.getObject(1));
                        }
                    }
                }
                return values.toArray();
            } finally {
                notices.end();
            }
        } catch (SQLException e) {
            throw new MigrationFailedException(label == null ? e.getMessage() : label + ": " + e.getMessage(), e.getSQLState(), false, e);
        }
    }

    /** A guard answers with one row that holds true or false. Any other answer is an error: the runner does not guess. */
    private static boolean guardSays(Object[] values, Script.Statement statement) {
        if (values.length == 1 && values[0] instanceof Boolean) {
            return (Boolean) values[0];
        }
        String answer = values.length == 0 ? "no row" : values.length > 1 ? "more than one row" : "a row without true or false";
        throw new MigrationFailedException("The guard before the statement at line " + statement.line + " returned " + answer + ".", null, false, null);
    }

    /** The pause between two looks at the notices of a statement that runs, in milliseconds. */
    static long progressPause = 1000;

    /**
     * The notices of one statement, passed on while the statement runs. A part can run for an hour: it copies a
     * column in portions and says so after each. A driver hands the notices over as warnings of the statement, and
     * they can be read from another thread before the statement has ended. Each notice is passed on once.
     */
    private static final class Notices {
        /** One thread for every run of this program: it looks at the statement that runs, and does not keep the program alive. */
        private static final java.util.Timer WATCHER = new java.util.Timer("migace-notices", true);

        private final Statement statement;
        private final NoticeListener listener;
        private final java.util.TimerTask look;
        private int passedOn;

        Notices(Statement statement, NoticeListener listener) {
            this.statement = statement;
            this.listener = listener;
            this.look = new java.util.TimerTask() {
                @Override public void run() {
                    try {
                        passOn();
                    } catch (SQLException e) {
                        // The statement has ended or failed meanwhile: its end passes on what is left.
                    }
                }
            };
            WATCHER.schedule(look, progressPause, progressPause);
        }

        private synchronized void passOn() throws SQLException {
            int index = 0;
            for (SQLWarning warning = statement.getWarnings(); warning != null; warning = warning.getNextWarning()) {
                if (index++ >= passedOn) {
                    listener.notice(warning.getMessage());
                    passedOn = index;
                }
            }
        }

        /** The statement has ended: the watcher stops, and what it has not seen yet is passed on. */
        void end() throws SQLException {
            look.cancel();
            passOn();
        }
    }
}
