package shop;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import org.hibernate.boot.Metadata;
import org.hibernate.boot.MetadataSources;
import org.hibernate.boot.registry.StandardServiceRegistry;
import org.hibernate.boot.registry.StandardServiceRegistryBuilder;
import org.hibernate.tool.schema.spi.SchemaManagementToolCoordinator;

/**
 * Writes the DDL that Hibernate expects for the entities of the bookshop into a file. No database is needed.
 * The file is the desired schema of the MIG-Ace project: src/main/migace/schema/101-generated.sql.
 */
public final class GenerateSchema {

    private GenerateSchema() {
    }

    public static void main(String[] args) throws IOException {
        write(Path.of(args[0]));
    }

    /** Writes the statements that create the schema of the entities, for PostgreSQL. */
    public static void write(Path file) throws IOException {
        Files.createDirectories(file.toAbsolutePath().getParent());
        Files.deleteIfExists(file);
        StandardServiceRegistry registry = new StandardServiceRegistryBuilder()
            .applySetting("hibernate.dialect", "org.hibernate.dialect.PostgreSQLDialect")
            // The file is written from the classes alone.
            .applySetting("hibernate.boot.allow_jdbc_metadata_access", "false")
            .build();
        try {
            Metadata metadata = new MetadataSources(registry)
                .addAnnotatedClass(Customer.class)
                .addAnnotatedClass(Book.class)
                .addAnnotatedClass(OrderStatus.class)
                .addAnnotatedClass(Order.class)
                .addAnnotatedClass(OrderItem.class)
                .addAnnotatedClass(Review.class)
                .buildMetadata();
            // The settings of JPA for a script of the schema: the statements that create it, into the file, and nothing to a database.
            Map<String, Object> script = Map.of(
                "jakarta.persistence.schema-generation.scripts.action", "create",
                "jakarta.persistence.schema-generation.scripts.create-target", file.toString(),
                "hibernate.format_sql", "true",
                "hibernate.hbm2ddl.delimiter", ";");
            SchemaManagementToolCoordinator.process(metadata, registry, script, action -> { });
        } finally {
            StandardServiceRegistryBuilder.destroy(registry);
        }
    }
}
