package shop;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import org.openbrod.migace.MigAceCheck;
import org.openbrod.migace.SchemaOutOfDateException;

/**
 * The book stall without a framework: it checks at its start that the database is at the state of the migration
 * script it was delivered with, and then counts the books.
 *
 * <p>Usage: java -cp … shop.Main &lt;jdbc url&gt; &lt;user&gt; &lt;fingerprint file of the script&gt;
 */
public final class Main {

    private Main() {
    }

    public static void main(String[] args) throws Exception {
        String fingerprintFile = new String(Files.readAllBytes(Path.of(args[2])), StandardCharsets.UTF_8);
        try (Connection connection = DriverManager.getConnection(args[0], args[1], System.getenv("BOOKSTALL_DB_PASSWORD"))) {
            try {
                // One select on the meta table of the ledger. The application needs no right on the other tables of the ledger.
                MigAceCheck.forSchema(connection).fingerprintFile(fingerprintFile).verify();
            } catch (SchemaOutOfDateException e) {
                // The check has written its message to the log of the platform, as one line of the level of an error.
                System.exit(1);
            }
            try (Statement statement = connection.createStatement(); ResultSet books = statement.executeQuery("select count(*) from book")) {
                books.next();
                System.out.println("The book stall has " + books.getLong(1) + " books.");
            }
        }
    }
}
