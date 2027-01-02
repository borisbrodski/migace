package org.openbrod.migace;

import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Proxy;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.SQLWarning;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;

/** A database that answers as a test says. It records what is sent and how the connection was used. */
final class ScriptedDatabase {

    /** What the database answers to one statement. */
    static final class Answer {
        List<List<Object>> rows = new ArrayList<>();
        /** The names of the columns of the rows. A column without one is named column0, column1 and so on. */
        List<String> columns = new ArrayList<>();
        List<String> notices = new java.util.concurrent.CopyOnWriteArrayList<>();
        /** What happens while the statement runs: a long statement gives notices before it ends. */
        Runnable during;
        String errorCode;
        String errorMessage;
        /** The message of the server alone, which the driver of PostgreSQL gives beside its own text; a driver without one has none. */
        String serverMessage;
    }

    /** What the server said, as the driver of PostgreSQL hands it over. */
    public static final class ServerMessage {
        private final String message;

        ServerMessage(String message) {
            this.message = message;
        }

        public String getMessage() {
            return message;
        }
    }

    /** An error as the driver of PostgreSQL throws it: its text has more than the message of the server, which it gives apart. */
    public static final class ErrorOfTheDriver extends SQLException {
        private static final long serialVersionUID = 1L;
        private final transient ServerMessage server;

        ErrorOfTheDriver(String text, String code, String serverMessage) {
            super(text, code);
            this.server = new ServerMessage(serverMessage);
        }

        public ServerMessage getServerErrorMessage() {
            return server;
        }
    }

    final List<String> sent = new ArrayList<>();
    final List<Answer> answers = new ArrayList<>();
    /** What the database answers to a statement with exactly this text, wherever it comes. It takes none of the answers by position. */
    final java.util.Map<String, Answer> answersTo = new java.util.HashMap<>();

    /** What a runner sends before the last statements of a script when it sent none of the others: it tells the script so. */
    static final String NOTHING_SENT = "select set_config('migace.nothing_sent', 'yes', false)";
    /** How often the runner said so. It is a statement of the runner and no statement of a script: it is not among those sent and takes none of the answers. */
    int saidThatNothingWasSent;
    /** Set by a test of the client contract, whose cases name every statement that a runner sends, this one too, each with its answer. */
    boolean countsWhatTheRunnerSays;
    final List<String> log = new ArrayList<>();
    boolean autoCommit;
    boolean closed;
    /**
     * The questions to the catalog that were sent, each also in the log. The start check asks one before it reads the
     * meta table; it is answered from {@link #ledger} and takes none of the answers.
     */
    final List<String> asked = new ArrayList<>();
    /** What the catalog says about the meta table of the ledger. */
    String ledger = "there";
    /** Whether the server only reads: a replica, which may be behind its primary. */
    boolean replica;
    /**
     * The questions for the lock of a run that were sent, each also in the log. They take none of the answers: each is
     * answered from {@link #runsGoingOn}, one after the other, and the last answer stays. Without one, a run holds the lock
     * when the meta table says so.
     */
    final List<String> lockAsked = new ArrayList<>();
    /** The questions about the session that holds the lock of a run, what the database says of it, and the error of a database that does not answer them. */
    final List<String> holderAsked = new ArrayList<>();
    String holder = "";
    String holderError;
    final List<Boolean> runsGoingOn = new ArrayList<>();
    /** What the meta table holds from the given question for the lock on: for a run that ends while somebody waits. */
    final java.util.Map<Integer, Answer> metaFrom = new java.util.HashMap<>();
    private Answer lastMeta;
    /** The error of the question to the catalog, for a database that cannot answer it. */
    String catalogError;

    /** What a data source of this database says in place of a connection, for a test of a server that cannot be reached. */
    String refusesToConnect;

    /** A data source that gives the connection of this database, or refuses. */
    javax.sql.DataSource dataSource() {
        return (javax.sql.DataSource) Proxy.newProxyInstance(ScriptedDatabase.class.getClassLoader(), new Class<?>[] {javax.sql.DataSource.class}, (proxy, method, args) -> {
            if (!method.getName().equals("getConnection")) {
                throw new UnsupportedOperationException(method.getName());
            }
            if (refusesToConnect != null) {
                throw new SQLException(refusesToConnect, "08001");
            }
            return connection();
        });
    }

    /** What the driver of PostgreSQL says besides JDBC: the number of the process that it was told when the connection began. */
    public interface TellsItsProcess {
        int getBackendPID();
    }

    /** The process number that the driver was told. Without one the connection is that of a driver which does not say. */
    Integer told;

    Connection connection() {
        Class<?>[] speaks = told == null ? new Class<?>[] {Connection.class} : new Class<?>[] {Connection.class, TellsItsProcess.class};
        return (Connection) Proxy.newProxyInstance(getClass().getClassLoader(), speaks, (proxy, method, args) -> {
            switch (method.getName()) {
                case "getBackendPID": return told;
                case "getAutoCommit": return autoCommit;
                case "setAutoCommit": autoCommit = (Boolean) args[0]; log.add("autocommit " + autoCommit); return null;
                case "createStatement": return statement();
                case "close": closed = true; log.add("close"); return null;
                case "isClosed": return closed;
                // A connection inside a transaction that something else manages takes no savepoint. MIG-Ace sets none.
                case "setSavepoint":
                case "releaseSavepoint":
                    throw new SQLException("A savepoint is not allowed in a transaction of the container.", "25000");
                case "rollback":
                    if (args != null) {
                        throw new SQLException("A savepoint is not allowed in a transaction of the container.", "25000");
                    }
                    log.add("rollback"); return null;
                default: throw new UnsupportedOperationException(method.getName());
            }
        });
    }

    private Statement statement() {
        Answer[] current = new Answer[1];
        String[] lastSql = new String[] {""};
        InvocationHandler handler = (proxy, method, args) -> {
            switch (method.getName()) {
                case "execute": {
                    String sql = (String) args[0];
                    if (sql.contains("has_table_privilege")) {
                        asked.add(sql);
                        log.add("ask in autocommit " + autoCommit);
                        if (catalogError != null) {
                            throw new SQLException(catalogError, "08006");
                        }
                        current[0] = new Answer();
                        current[0].rows.add(java.util.Arrays.<Object>asList(ledger, replica));
                        return true;
                    }
                    if (sql.equals(NOTHING_SENT) && !countsWhatTheRunnerSays) {
                        saidThatNothingWasSent++;
                        log.add("say that nothing was sent");
                        current[0] = new Answer();
                        current[0].rows.add(java.util.Arrays.<Object>asList("yes"));
                        return true;
                    }
                    if (sql.contains("pg_stat_activity")) {
                        holderAsked.add(sql);
                        if (holderError != null) {
                            throw new SQLException(holderError, "42501");
                        }
                        current[0] = new Answer();
                        current[0].rows.add(java.util.Arrays.<Object>asList(holder));
                        return true;
                    }
                    if (sql.contains("pg_try_advisory_lock_shared")) {
                        lockAsked.add(sql);
                        log.add("ask for the lock in autocommit " + autoCommit);
                        // Without a word of the test the lock is held when the meta table, as it was read last, says that a run is going on.
                        boolean goingOn = runsGoingOn.isEmpty() ? lastMeta != null && lastMeta.rows.stream().anyMatch(row -> String.valueOf(row.get(1)).startsWith("running"))
                            : runsGoingOn.get(Math.min(lockAsked.size(), runsGoingOn.size()) - 1);
                        current[0] = new Answer();
                        current[0].rows.add(java.util.Arrays.<Object>asList(goingOn));
                        return true;
                    }
                    boolean meta = sql.startsWith("select key, value from");
                    // Somebody who waits reads the meta table again: it holds what it held, until the test says otherwise.
                    current[0] = answersTo.containsKey(sql) ? answersTo.get(sql)
                        : sent.size() < answers.size() ? answers.get(sent.size()) : meta && lastMeta != null ? lastMeta : new Answer();
                    lastSql[0] = sql;
                    if (meta) {
                        for (int asks = 1; asks <= lockAsked.size(); asks++) {
                            current[0] = metaFrom.getOrDefault(asks, current[0]);
                        }
                        lastMeta = current[0];
                    }
                    sent.add(sql);
                    log.add("send in autocommit " + autoCommit);
                    if (current[0].during != null) {
                        current[0].during.run();
                    }
                    if (current[0].errorMessage != null) {
                        throw current[0].serverMessage == null ? new SQLException(current[0].errorMessage, current[0].errorCode)
                            : new ErrorOfTheDriver(current[0].errorMessage, current[0].errorCode, current[0].serverMessage);
                    }
                    return !current[0].rows.isEmpty();
                }
                case "getResultSet": return resultSet(current[0].rows.iterator(), current[0].columns, current[0].rows.isEmpty() ? 0 : current[0].rows.get(0).size(), lastSql[0]);
                case "getWarnings": {
                    SQLWarning first = null;
                    for (String notice : current[0] == null ? new ArrayList<String>() : current[0].notices) {
                        SQLWarning warning = new SQLWarning(notice);
                        if (first == null) {
                            first = warning;
                        } else {
                            first.setNextWarning(warning);
                        }
                    }
                    return first;
                }
                case "close": return null;
                default: throw new UnsupportedOperationException(method.getName());
            }
        };
        return (Statement) Proxy.newProxyInstance(getClass().getClassLoader(), new Class<?>[] {Statement.class}, handler);
    }

    private ResultSet resultSet(Iterator<List<Object>> rows, List<String> columns, int width, String sql) {
        // As in a database, the last column has the name that the statement gives it with "as".
        java.util.regex.Matcher named = java.util.regex.Pattern.compile("\\bas (\\w+)\\s*$").matcher(sql);
        String last = named.find() ? named.group(1) : "column" + (width - 1);
        List<Object>[] row = new List[1];
        java.sql.ResultSetMetaData described = (java.sql.ResultSetMetaData) Proxy.newProxyInstance(getClass().getClassLoader(), new Class<?>[] {java.sql.ResultSetMetaData.class}, (proxy, method, args) -> {
            switch (method.getName()) {
                case "getColumnCount": return width;
                case "getColumnLabel": return (Integer) args[0] <= columns.size() ? columns.get((Integer) args[0] - 1) : (Integer) args[0] == width ? last : "column" + ((Integer) args[0] - 1);
                default: throw new UnsupportedOperationException(method.getName());
            }
        });
        return (ResultSet) Proxy.newProxyInstance(getClass().getClassLoader(), new Class<?>[] {ResultSet.class}, (proxy, method, args) -> {
            switch (method.getName()) {
                case "getMetaData": return described;
                case "next": {
                    if (!rows.hasNext()) {
                        return false;
                    }
                    row[0] = rows.next();
                    return true;
                }
                case "getObject": return row[0].get((Integer) args[0] - 1);
                case "getBoolean": return row[0].get((Integer) args[0] - 1);
                case "getString": {
                    Object value = row[0].get((Integer) args[0] - 1);
                    return value == null ? null : value.toString();
                }
                case "close": return null;
                default: throw new UnsupportedOperationException(method.getName());
            }
        });
    }
}
