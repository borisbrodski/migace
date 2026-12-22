package shop;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * The schema file of the MIG-Ace project is what Hibernate writes for the entities now. After a change of an entity
 * this test fails until "./gradlew generateSchema" has written the file again.
 */
class SchemaIsWhatHibernateWritesTest {

    @TempDir
    Path folder;

    @Test
    void theCommittedSchemaFileIsTheDdlOfTheEntities() throws IOException {
        Path written = folder.resolve("101-generated.sql");

        GenerateSchema.write(written);

        assertEquals(text(Path.of(System.getProperty("bookshop.schema"))), text(written),
            "An entity changed. Run ./gradlew generateSchema, then ./gradlew migMake for the snippet.");
    }

    private static String text(Path file) throws IOException {
        return Files.readString(file).replace("\r\n", "\n");
    }
}
