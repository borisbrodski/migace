package shop;

import javax.sql.DataSource;
import org.openbrod.migace.MigAce;
import org.openbrod.migace.MigAceCheck;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * Brings the database to the state of this build before anything of the application uses it.
 *
 * <p>The data source is the first bean that reaches the database, and Hibernate needs it. So the migration runs when
 * the data source is ready: Hibernate, which validates the schema at its start, already finds the new one.
 */
@Component
public class DatabaseAtStart implements BeanPostProcessor {

    private final Environment environment;

    public DatabaseAtStart(Environment environment) {
        this.environment = environment;
    }

    @Override
    public Object postProcessAfterInitialization(Object bean, String beanName) {
        if (bean instanceof DataSource dataSource) {
            if ("check".equals(environment.getProperty("bookshop.database", "migrate"))) {
                // An application that something else migrates, such as a step of the deployment: it only refuses a wrong schema.
                MigAceCheck.forSchema(dataSource).verify();
            } else {
                MigAce.forSchema(dataSource).migrateIfRequired();
            }
        }
        return bean;
    }
}
