import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Proxy;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import org.openbrod.migace.MigAceCheck;
import org.openbrod.migace.SchemaCheckException;

/**
 * Runs the start check as an application server does: on a connection inside an open transaction that takes no
 * savepoint. The program writes a row before the check and one after it, and commits. A check that had failed a
 * statement would have ended the transaction, and the second row could not be written.
 *
 * Arguments: the address of the database, the user, the schema, the fingerprint file. It is started as a source
 * file, with the JAR of the runner and the driver on the class path.
 */
public class CheckInATransaction {

    public static void main(String[] args) throws Exception {
        String fingerprintFile = new String(Files.readAllBytes(Paths.get(args[3])), StandardCharsets.UTF_8);
        try (Connection real = DriverManager.getConnection(args[0], args[1], "")) {
            real.setAutoCommit(false);
            try (Statement statement = real.createStatement()) {
                statement.execute("create temp table written (moment text) on commit preserve rows");
                statement.execute("insert into written values ('before the check')");
            }
            try {
                MigAceCheck.forSchema(withoutSavepoints(real), args[2]).fingerprintFile(fingerprintFile).verify();
                System.out.println("check: up to date");
            } catch (SchemaCheckException e) {
                System.out.println("check: " + e.getClass().getSimpleName() + ": " + e.getMessage());
            }
            try (Statement statement = real.createStatement()) {
                statement.execute("insert into written values ('after the check')");
            }
            real.commit();
            try (Statement statement = real.createStatement(); ResultSet rows = statement.executeQuery("select string_agg(moment, ', ' order by moment desc) from written")) {
                rows.next();
                System.out.println("committed: " + rows.getString(1));
            }
        }
    }

    /** The connection as a transaction of a container gives it: every call that has to do with a savepoint throws. */
    private static Connection withoutSavepoints(Connection real) {
        return (Connection) Proxy.newProxyInstance(CheckInATransaction.class.getClassLoader(), new Class<?>[] {Connection.class}, (proxy, method, arguments) -> {
            boolean savepoint = method.getName().toLowerCase().contains("savepoint")
                || (method.getName().equals("rollback") && arguments != null);
            if (savepoint) {
                throw new SQLException("A savepoint is not allowed in a transaction of the container.", "25000");
            }
            try {
                return method.invoke(real, arguments);
            } catch (InvocationTargetException e) {
                throw e.getCause();
            }
        });
    }
}
