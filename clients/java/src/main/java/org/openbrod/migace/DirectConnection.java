package org.openbrod.migace;

import java.lang.reflect.Method;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;

/**
 * The sign of a pooler. When a connection begins, the server tells the client the number of the process that serves
 * it. A pooler that speaks the protocol of PostgreSQL answers this itself, with a number of its own making, and the
 * driver keeps what it was told. The server says who really serves the session. With a real session the two are the
 * same, always; behind PgBouncer, PgCat and Odyssey they are not. Pgpool-II passes the number of the server on, and
 * keeps a client in one session: it counts as direct.
 */
final class DirectConnection {

    /** The code of the error with which a command ends on a connection through a pooler. */
    static final String THROUGH_A_POOLER = "MA006";

    private static final String QUESTION = "select pg_backend_pid()";

    private DirectConnection() {
    }

    /**
     * Ends with an error where the connection goes through a pooler, before anything is sent that could stay in a
     * session of the pool. A driver that does not say which process it was told gives no sign, and nothing is asked.
     */
    static void refuseAPooler(Connection connection) throws SQLException {
        Integer told = told(connection);
        if (told == null) {
            return;
        }
        int served;
        try (Statement statement = connection.createStatement()) {
            statement.execute(QUESTION);
            try (ResultSet answer = statement.getResultSet()) {
                answer.next();
                served = ((Number) answer.getObject(1)).intValue();
            }
        }
        if (served != told) {
            throw new MigrationFailedException("This connection goes through a pooler: the server serves it with the process " + served + ", and the pooler named " + told
                + " when the connection began. A command of MIG-Ace takes a direct connection to PostgreSQL, because a pooler can give each of its statements another session"
                + " of the server, and the settings of a run would stay in a session that an application gets. Nothing was sent. Take the address of the server itself;"
                + " in Kubernetes that is the init container with the address of the database. Where the data source of the application leads through a pooler, give the"
                + " migration a connection of its own with migrateThrough(direct). A pooler in session mode keeps a client in one session and is safe: say so with"
                + " --pooler-in-session-mode, or poolerInSessionMode().", THROUGH_A_POOLER, false, null);
        }
    }

    /** The process number that the driver was told when the connection began; null for a driver that does not say. */
    private static Integer told(Connection connection) {
        Object driver = connection;
        try {
            // A connection of a pool of the application wraps the one of the driver.
            Class<?> ofTheDriver = Class.forName("org.postgresql.PGConnection", false, connection.getClass().getClassLoader());
            if (connection.isWrapperFor(ofTheDriver)) {
                driver = connection.unwrap(ofTheDriver);
            }
        } catch (ClassNotFoundException | LinkageError | SQLException | RuntimeException e) {
            // Not the driver of PostgreSQL, or a wrapper that does not unwrap: the connection itself is asked.
        }
        try {
            Method method = driver.getClass().getMethod("getBackendPID");
            return ((Number) method.invoke(driver)).intValue();
        } catch (ReflectiveOperationException | RuntimeException e) {
            return null;
        }
    }
}
