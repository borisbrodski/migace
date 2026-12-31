import java.sql.DriverManager;
import org.openbrod.migace.MigAceCheck;
import org.postgresql.ds.PGSimpleDataSource;

/** An application at its start: Starts <url> <user>. The script of its release lies in META-INF/migace/ of the class path. */
public class Starts {
    public static void main(String[] args) throws Exception {
        var source = new PGSimpleDataSource();
        source.setURL(args[0]);
        source.setUser(args[1]);
        source.setPassword(System.getenv("MIGACE_PASSWORD"));
        try {
            MigAceCheck.forSchema(source, "public").verify();
            System.out.println("starts");
        } catch (RuntimeException refused) {
            System.out.println("does not start: " + refused.getMessage());
            System.exit(1);
        }
    }
}
