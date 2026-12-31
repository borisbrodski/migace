import jakarta.persistence.*; import java.nio.file.*; import java.util.*; import org.hibernate.Session; import org.hibernate.cfg.Configuration; import org.openbrod.migace.*;

/**
 * The example of the page "Running migrations" for an EntityManager, called while the caller has an open transaction.
 *
 *   javac and java with the jars of the runner and of Hibernate:  Shop <address> <script>
 *
 * The table own_work (i int primary key) has to be there. After it, own_work must be empty: the caller rolled back.
 */
public class Shop {
    @Entity(name = "OwnWork") @Table(name = "own_work") public static class OwnWork { @Id public int i; }
    public static void main(String[] a) throws Exception {
        var c = new Configuration().addAnnotatedClass(OwnWork.class).setProperty("hibernate.connection.url", a[0]).setProperty("hibernate.connection.username", "postgres").setProperty("hibernate.connection.password", System.getenv("MIGACE_PASSWORD"));
        try (EntityManagerFactory f = c.buildSessionFactory(); EntityManager entityManager = f.createEntityManager()) {
            entityManager.getTransaction().begin();
            var work = new OwnWork(); work.i = 7; entityManager.persist(work); entityManager.flush();
            String script = Files.readString(Path.of(a[1])), print = Files.readString(Path.of(a[1].replace(".sql", ".json")));
            // As the page "Running migrations" shows it.
            Session session = entityManager.unwrap(Session.class);
            session.doWork(connection -> MigAce.forSchema(connection, "public").script(script, "migration-script-pg.sql", print).migrateIfRequired());
            entityManager.getTransaction().rollback(); System.out.println("the caller rolled back");
        }
    }
}
