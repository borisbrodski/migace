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
import java.util.List;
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
    private boolean poolerInSessionMode;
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

    /**
     * The word of the caller that the pooler of this connection is in session mode: it keeps a client in one session
     * of the server for as long as it is connected, which is safe. Without it a connection through a pooler is refused.
     */
    public MigAce poolerInSessionMode() {
        this.poolerInSessionMode = true;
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
                Map<String, String> variables = new java.util.HashMap<>();
                // Before the first parameter: behind a pooler in transaction mode even that would stay in a session of the pool.
                if (!poolerInSessionMode) {
                    DirectConnection.refuseAPooler(connection);
                }
                try {
                    for (Map.Entry<String, String> parameter : parameters.entrySet()) {
                        send(connection, "select set_config('migace." + parameter.getKey() + "', '" + parameter.getValue().replace("'", "''") + "', false)", null);
                    }
                    // The script cannot see which settings exist. It learns the names from this list and refuses one it does not know.
                    if (!parameters.isEmpty()) {
                        send(connection, "select set_config('migace.parameters', '" + String.join(",", parameters.keySet()) + "', false)", null);
                    }
                    // The first check: a database that holds the fingerprint of this script has run it, and gets no statement of it.
                    // With decide_again a person wants the conditions of the parts that were left out asked once more: that is work for a script that has run.
                    boolean asks = expected != null && parts.storedFingerprint != null && !always && !"all".equals(parameters.get("replace_objects"))
                        && !"yes".equals(parameters.get("decide_again"));
                    if (asks && expected.equals(stored(connection, parts.storedFingerprint))) {
                        // A database that is started at the script answers like one that is finished at it; only the second is up to date.
                        listener.notice("start".equals(parameters.get("phase"))
                            ? "The phase start of this script has run on this database: " + expected + ". The phase finish is a run of its own."
                            : "The database is up to date: " + expected + ".");
                        // The last statements of the script are sent all the same, for the parameters. They learn that nothing of the
                        // script ran in this session, so that they take no run of somebody else for a session that this run left behind.
                        send(connection, "select set_config('migace.nothing_sent', 'yes', false)", null);
                    } else {
                        act(connection, parts.main, variables, false);
                    }
                } catch (MigrationFailedException e) {
                    first = e;
                }
                tellTheError(connection, first, !parts.always.isEmpty());
                // The statements after "-- @migace finally" are sent in any case. An error among them never hides the first one.
                MigrationFailedException later = act(connection, parts.always, variables, true);
                if (first == null) {
                    first = later;
                } else if (later != null) {
                    first.addSuppressed(later);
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
     * Before the statements behind "-- @migace finally", the script learns what failed: the code of the database and
     * its message, without the label. A statement outside a transaction fails where the script can record nothing,
     * and its last statements record it then. An error that the runner made itself has no code and is not told. The
     * statement may fail too, as on a session that is lost: the statements behind it say what is left to say.
     */
    private void tellTheError(Connection connection, MigrationFailedException error, boolean hasLastStatements) {
        if (error == null || error.getSqlState() == null || !hasLastStatements) {
            return;
        }
        String message = error.getCause() instanceof SQLException ? messageOfTheServer((SQLException) error.getCause()) : error.getMessage();
        try {
            send(connection, "select set_config('migace.error_code', " + text(error.getSqlState()) + ", false), set_config('migace.error_message', " + text(message) + ", false)", null);
        } catch (MigrationFailedException nothingMoreCanBeTold) {
            // The statements behind this one meet the same session.
        }
    }

    private static String text(String value) {
        return "'" + value.replace("'", "''") + "'";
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
            Answer answer = send(connection, query, null);
            return answer.rows.size() == 1 ? answer.rows.get(0)[0] : null;
        } catch (MigrationFailedException e) {
            return null;
        }
    }

    /** An "\if" that is open while a script runs. */
    private static final class Branch {
        /** The statements of the branch that is read now are sent. */
        boolean now;
        /** A branch of this "\if" was taken, or the "\if" stands inside a branch that is not: no later branch is. */
        boolean taken;
        /** The caller refused to go on at this "\if", with this reason. */
        String refused;

        Branch(boolean now, boolean taken) {
            this.now = now;
            this.taken = taken;
        }
    }

    /**
     * Acts on the lines of a script in order, as psql would, and asks the caller at the line of the veto. After an error
     * it stops and throws, unless it is to go on: then it gives back the first error, or null.
     */
    private MigrationFailedException act(Connection connection, List<Script.Item> items, Map<String, String> variables, boolean goOnAfterAnError) {
        java.util.ArrayList<Branch> open = new java.util.ArrayList<>();
        MigrationFailedException first = null;
        for (Script.Item item : items) {
            try {
                act(connection, item, open, variables);
            } catch (MigrationFailedException e) {
                if (!goOnAfterAnError) {
                    throw e;
                }
                if (first == null) {
                    first = e;
                } else {
                    first.addSuppressed(e);
                }
            }
        }
        return first;
    }

    private void act(Connection connection, Script.Item item, java.util.ArrayList<Branch> open, Map<String, String> variables) {
        boolean sending = true;
        for (Branch branch : open) {
            sending &= branch.now;
        }
        Branch top = open.isEmpty() ? null : open.get(open.size() - 1);
        switch (item.kind) {
            case IF: {
                Branch branch = new Branch(false, !sending);
                open.add(branch);
                if (!sending) {
                    return;
                }
                // The lines of the veto: without a caller the script's own value stands, and that is false.
                if (item.word.equals(Script.VETO) && veto != null) {
                    branch.refused = veto.reason();
                    branch.now = branch.refused != null;
                } else {
                    branch.now = truth(item, variables);
                }
                branch.taken = branch.now;
                return;
            }
            case ELIF: {
                boolean asked = !top.taken;
                top.now = false;
                top.now = asked && truth(item, variables);
                top.taken |= top.now;
                return;
            }
            case ELSE:
                top.now = !top.taken;
                top.taken = true;
                return;
            case ENDIF:
                open.remove(open.size() - 1);
                if (top.refused != null) {
                    throw new MigrationFailedException(top.refused, null, false, null);
                }
                return;
            case SET:
                if (sending) {
                    variables.put(item.name, item.word);
                }
                return;
            case STATEMENT:
                if (sending) {
                    send(connection, item.sql, item.label);
                }
                return;
            default:
                if (sending) {
                    setVariables(send(connection, item.sql, item.label), item.line, variables);
                }
        }
    }

    /** The value of the word of an "\if": a variable, written ":name", or the word itself. A variable without a value is an error: psql would go on as if it were false. */
    private static boolean truth(Script.Item item, Map<String, String> variables) {
        String value = item.word.startsWith(":") ? variables.get(item.word.substring(1)) : item.word;
        if (value == null) {
            throw new MigrationFailedException("Line " + item.line + ": \\if " + item.word + " has no value.", null, false, null);
        }
        Boolean read = Script.psqlBoolean(value);
        if (read == null) {
            throw new MigrationFailedException("Line " + item.line + ": the word of this \\if is \"" + value + "\", which is neither true nor false.", null, false, null);
        }
        return read;
    }

    /** What "\gset" does: the one row of the answer becomes variables, one for each column. A column without a value takes the value of its variable away. */
    private static void setVariables(Answer answer, int line, Map<String, String> variables) {
        if (answer.rows.size() != 1) {
            throw new MigrationFailedException("Line " + line + ": the query before \\gset returned " + (answer.rows.isEmpty() ? "no row" : "more than one row") + ".", null, false, null);
        }
        for (int index = 0; index < answer.columns.length; index++) {
            String column = answer.columns[index];
            Object value = answer.rows.get(0)[index];
            if (!column.matches("\\w+")) {
                throw new MigrationFailedException("Line " + line + ": the column \"" + column + "\" of the query before \\gset is no name of a variable.", null, false, null);
            }
            if (value == null) {
                variables.remove(column);
            } else {
                variables.put(column, value.toString());
            }
        }
    }

    /** What a statement answered: the names of its columns, and its rows, of which a runner needs two at most. */
    private static final class Answer {
        String[] columns = new String[0];
        final List<Object[]> rows = new java.util.ArrayList<>();
    }

    /**
     * Sends one statement. Returns its first two rows: enough for a query that must return exactly one.
     * The notices of the statement reach the listener, also when the statement fails.
     */
    private Answer send(Connection connection, String sql, String label) {
        try (Statement statement = connection.createStatement()) {
            Notices notices = new Notices(statement, listener);
            try {
                Answer answer = new Answer();
                if (statement.execute(sql)) {
                    try (ResultSet rows = statement.getResultSet()) {
                        java.sql.ResultSetMetaData described = rows.getMetaData();
                        answer.columns = new String[described.getColumnCount()];
                        for (int index = 0; index < answer.columns.length; index++) {
                            answer.columns[index] = described.getColumnLabel(index + 1);
                        }
                        while (answer.rows.size() < 2 && rows.next()) {
                            Object[] row = new Object[answer.columns.length];
                            for (int index = 0; index < row.length; index++) {
                                row[index] = rows.getObject(index + 1);
                            }
                            answer.rows.add(row);
                        }
                    }
                }
                return answer;
            } finally {
                notices.end();
            }
        } catch (SQLException e) {
            // The refusal of a database that has been further is the message of a run, and it is said in the words of the script alone.
            if (MigrationFailedException.FURTHER.equals(e.getSQLState())) {
                throw new MigrationFailedException(messageOfTheServer(e), e.getSQLState(), false, e);
            }
            throw new MigrationFailedException(label == null ? e.getMessage() : label + ": " + e.getMessage(), e.getSQLState(), false, e);
        }
    }

    /**
     * What the server said, without what a driver puts around it. The driver of PostgreSQL writes the severity before
     * the message, in the language of the server, and the place in the script behind it, and gives the message of the
     * server apart. This library has no dependency on a driver, so it asks for that by name; a driver that has no
     * such thing gives its own text.
     */
    private static String messageOfTheServer(SQLException e) {
        try {
            Object server = e.getClass().getMethod("getServerErrorMessage").invoke(e);
            Object message = server == null ? null : server.getClass().getMethod("getMessage").invoke(server);
            return message == null ? e.getMessage() : message.toString();
        } catch (ReflectiveOperationException | RuntimeException noSuchThing) {
            return e.getMessage();
        }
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
