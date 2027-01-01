import java.nio.file.Path;
import java.sql.DriverManager;
import liquibase.Contexts;
import liquibase.LabelExpression;
import liquibase.Liquibase;
import liquibase.database.DatabaseFactory;
import liquibase.database.jvm.JdbcConnection;
import liquibase.resource.DirectoryResourceAccessor;

/** Runs a changelog of Liquibase on a database: java -cp ... States.java folder-of-resources url user contexts; the password is in PGPASSWORD. */
class States {
    public static void main(String[] args) throws Exception {
        try (var connection = DriverManager.getConnection(args[1], args[2], System.getenv("PGPASSWORD"))) {
            var database = DatabaseFactory.getInstance().findCorrectDatabaseImplementation(new JdbcConnection(connection));
            new Liquibase("config/liquibase/master.xml", new DirectoryResourceAccessor(Path.of(args[0])), database).update(new Contexts(args[3]), new LabelExpression());
        }
    }
}
