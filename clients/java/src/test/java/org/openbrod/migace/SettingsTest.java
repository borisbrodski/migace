package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

// M9.6-AC-05: an argument wins over the environment, the environment over the file
class SettingsTest {

    @TempDir
    Path folder;

    private Path here;
    private Path ofTheUser;
    private final Map<String, String> options = new HashMap<>();
    private final Map<String, String> environment = new HashMap<>();

    private static final String[] FILE = {
        "connections:",
        "  production:",
        "    url: jdbc:postgresql://db.example.org/bookshop",
        "    user: of_the_file",
        "    schema: shop",
        "    password: { file: /run/secrets/db }",
        "  staging:",
        "    url: jdbc:postgresql://staging.example.org/bookshop",
    };

    @BeforeEach
    void folders() throws Exception {
        here = Files.createDirectory(folder.resolve("here"));
        ofTheUser = folder.resolve("user").resolve("migace");
    }

    private static void write(Path file, String... lines) throws Exception {
        Files.createDirectories(file.getParent());
        Files.write(file, (String.join("\n", lines) + "\n").getBytes(StandardCharsets.UTF_8));
    }

    private Settings settings() throws Exception {
        return Settings.of(options, environment, here, ofTheUser);
    }

    private String refusal() {
        return assertThrows(RunnerFile.Refused.class, this::settings).getMessage();
    }

    @Test
    void withoutAFileTheValuesComeFromTheOptionsAndTheEnvironmentAndAnOptionWins() throws Exception {
        options.put("url", "jdbc:postgresql://option/db");
        environment.put("MIGACE_URL", "jdbc:postgresql://environment/db");
        environment.put("MIGACE_USER", "of_the_environment");

        Settings settings = settings();

        assertEquals("jdbc:postgresql://option/db", settings.url.value);
        assertEquals("the option --url", settings.url.from);
        assertEquals("of_the_environment", settings.user.value);
        assertEquals("the environment variable MIGACE_USER", settings.user.from);
        assertNull(settings.schema);
        assertNull(settings.connection);
        assertNull(settings.file);
        // As ever: without a source the password is the variable, and the keyboard where the variable is not set.
        assertNull(settings.password);
    }

    @Test
    void theFileOfTheFolderOfTheRunIsFoundAndAConnectionIsPickedByTheOption() throws Exception {
        write(here.resolve("migace-runner.yaml"), FILE);
        options.put("connection", "production");

        Settings settings = settings();

        assertEquals(here.resolve("migace-runner.yaml").toString(), settings.file);
        assertEquals("production", settings.connection.value);
        assertEquals("the option --connection", settings.connection.from);
        assertEquals("jdbc:postgresql://db.example.org/bookshop", settings.url.value);
        assertEquals("migace-runner.yaml:3", settings.url.from);
        assertEquals("of_the_file", settings.user.value);
        assertEquals("shop", settings.schema.value);
        assertEquals("migace-runner.yaml:5", settings.schema.from);
        assertEquals(SecretSource.Kind.FILE, settings.password.value.kind);
        assertEquals("migace-runner.yaml:6", settings.password.from);
    }

    @Test
    void theEnvironmentWinsOverTheFileForEveryValue() throws Exception {
        write(here.resolve("migace-runner.yaml"), FILE);
        environment.put("MIGACE_CONNECTION", "production");
        environment.put("MIGACE_URL", "jdbc:postgresql://environment/db");
        environment.put("MIGACE_USER", "of_the_environment");
        environment.put("MIGACE_SCHEMA", "of_the_environment");
        environment.put("MIGACE_PASSWORD", "s3cret");

        Settings settings = settings();

        assertEquals("the environment variable MIGACE_CONNECTION", settings.connection.from);
        assertEquals(Arrays.asList("jdbc:postgresql://environment/db", "of_the_environment", "of_the_environment"), Arrays.asList(settings.url.value, settings.user.value, settings.schema.value));
        assertEquals(Arrays.asList("the environment variable MIGACE_URL", "the environment variable MIGACE_USER", "the environment variable MIGACE_SCHEMA"),
            Arrays.asList(settings.url.from, settings.user.from, settings.schema.from));
        // The password of the environment is a source like any other: the variable, by its name.
        assertEquals(SecretSource.Kind.ENV, settings.password.value.kind);
        assertEquals("MIGACE_PASSWORD", settings.password.value.name);
        assertEquals("the environment variable MIGACE_PASSWORD", settings.password.from);
    }

    @Test
    void anOptionWinsOverTheEnvironmentAndTheFileForEveryValue() throws Exception {
        write(here.resolve("migace-runner.yaml"), FILE);
        environment.put("MIGACE_CONNECTION", "staging");
        environment.put("MIGACE_URL", "jdbc:postgresql://environment/db");
        environment.put("MIGACE_USER", "of_the_environment");
        environment.put("MIGACE_SCHEMA", "of_the_environment");
        options.put("connection", "production");
        options.put("url", "jdbc:postgresql://option/db");
        options.put("user", "of_the_option");
        options.put("schema", "of_the_option");

        Settings settings = settings();

        assertEquals("production", settings.connection.value);
        assertEquals(Arrays.asList("jdbc:postgresql://option/db", "of_the_option", "of_the_option"), Arrays.asList(settings.url.value, settings.user.value, settings.schema.value));
        assertEquals(Arrays.asList("the option --url", "the option --user", "the option --schema"), Arrays.asList(settings.url.from, settings.user.from, settings.schema.from));
        // No option holds a password, so its source is still the one of the file.
        assertEquals("migace-runner.yaml:6", settings.password.from);
    }

    @Test
    void theFileOfTheUserIsTakenWhereTheFolderOfTheRunHasNoneAndTheOptionNamesAnother() throws Exception {
        write(ofTheUser.resolve("migace-runner.yaml"), FILE);
        options.put("connection", "staging");

        assertEquals(ofTheUser.resolve("migace-runner.yaml").toString(), settings().file);

        write(here.resolve("migace-runner.yaml"), "connections:", "  staging:", "    url: jdbc:postgresql://here/db");
        assertEquals("jdbc:postgresql://here/db", settings().url.value);

        write(folder.resolve("other.yaml"), "connections:", "  staging:", "    url: jdbc:postgresql://other/db");
        options.put("config", folder.resolve("other.yaml").toString());
        assertEquals("jdbc:postgresql://other/db", settings().url.value);
        assertEquals(folder.resolve("other.yaml").toString() + ":3", settings().url.from);
    }

    @Test
    void aFileOfTheOptionIsNamedRelativeToTheFolderOfTheRun() throws Exception {
        write(here.resolve("conf").resolve("db.yaml"), "connections:", "  only:", "    url: jdbc:postgresql://relative/db");
        options.put("config", Paths.get("conf", "db.yaml").toString());

        assertEquals("jdbc:postgresql://relative/db", settings().url.value);
    }

    @Test
    void aFileWithOneConnectionNeedsNoNameAndAFileWithSeveralDoes() throws Exception {
        write(here.resolve("migace-runner.yaml"), "connections:", "  only:", "    url: jdbc:postgresql://only/db");

        Settings one = settings();
        assertEquals("only", one.connection.value);
        assertEquals("the only connection of migace-runner.yaml", one.connection.from);

        write(here.resolve("migace-runner.yaml"), FILE);
        assertEquals("migace-runner.yaml has 2 connections: production, staging. Name one: --connection <name>, or the environment variable MIGACE_CONNECTION.", refusal());
    }

    @Test
    void anAddressFromAnOptionOrTheEnvironmentNeedsNoConnectionOfTheFile() throws Exception {
        write(here.resolve("migace-runner.yaml"), FILE);
        options.put("url", "jdbc:postgresql://option/db");

        Settings settings = settings();

        // The file is not asked: a run that names its database itself takes nothing of another one.
        assertNull(settings.connection);
        assertNull(settings.user);
        assertNull(settings.password);
    }

    @Test
    void whatCannotBeFoundIsSaidWithTheFile() throws Exception {
        options.put("connection", "production");
        assertEquals("--connection production needs a file of connections, and there is none: neither " + here.resolve("migace-runner.yaml") + " nor "
            + ofTheUser.resolve("migace-runner.yaml") + ". \"migace-runner init\" writes one.", refusal());

        options.put("config", folder.resolve("none.yaml").toString());
        assertEquals("The file " + folder.resolve("none.yaml") + " cannot be read: it is not there.", refusal());

        write(here.resolve("migace-runner.yaml"), FILE);
        options.remove("config");
        options.put("connection", "prod");
        assertEquals("migace-runner.yaml has no connection \"prod\". Its connections: production, staging.", refusal());
    }

    @Test
    void aMistakeInAFileThatAnOptionNamesIsSaidWithThePathOfTheOption() throws Exception {
        write(folder.resolve("other.yaml"), "connections:", "  a:", "    url: jdbc:postgresql://a/b", "    password: s3cret");
        options.put("config", folder.resolve("other.yaml").toString());

        assertEquals(true, refusal().startsWith(folder.resolve("other.yaml") + ":4: a password does not stand in this file."));
    }

    @Test
    void theFolderOfTheUserFollowsTheSystem() {
        assertEquals(Paths.get("/home/host/.config/migace"), Settings.folderOfTheUser(Collections.emptyMap(), "Linux", "/home/host"));
        assertEquals(Paths.get("/data/config/migace"), Settings.folderOfTheUser(Collections.singletonMap("XDG_CONFIG_HOME", "/data/config"), "Linux", "/home/host"));
        assertEquals(Paths.get("/Users/host/.config/migace"), Settings.folderOfTheUser(Collections.emptyMap(), "Mac OS X", "/Users/host"));
        assertEquals(Paths.get("C:\\Users\\host\\AppData\\Roaming", "migace"), Settings.folderOfTheUser(Collections.singletonMap("APPDATA", "C:\\Users\\host\\AppData\\Roaming"), "Windows 11", "C:\\Users\\host"));
        // A Windows without the variable is a strange one: the folder of the user is still a place.
        assertEquals(Paths.get("C:\\Users\\host", ".config", "migace"), Settings.folderOfTheUser(Collections.emptyMap(), "Windows 11", "C:\\Users\\host"));
    }

    @Test
    void aValueOfTheEnvironmentThatIsEmptyIsOneThatIsNotSet() throws Exception {
        write(here.resolve("migace-runner.yaml"), FILE);
        options.put("connection", "production");
        for (String variable : Arrays.asList("MIGACE_URL", "MIGACE_USER", "MIGACE_SCHEMA", "MIGACE_PASSWORD", "XDG_CONFIG_HOME", "APPDATA")) {
            environment.put(variable, "");
        }

        Settings settings = settings();

        assertEquals("migace-runner.yaml:3", settings.url.from);
        assertEquals("migace-runner.yaml:4", settings.user.from);
        assertEquals("migace-runner.yaml:6", settings.password.from);
        assertEquals(Paths.get("/home/host/.config/migace"), Settings.folderOfTheUser(environment, "Linux", "/home/host"));
        assertEquals(Paths.get("C:\\Users\\host", ".config", "migace"), Settings.folderOfTheUser(environment, "Windows 11", "C:\\Users\\host"));
    }

    @Test
    void aFileWithoutAnyConnectionSaysHowToAddOne() throws Exception {
        write(here.resolve("migace-runner.yaml"), "# nothing yet", "connections:");

        assertEquals("migace-runner.yaml has no connection yet. Add one under \"connections:\"; \"migace-runner init\" writes an example into an empty folder.", refusal());
    }

    @Test
    void withoutAFileAndWithoutAnAddressTheRunHasNoDatabaseAndSaysNothingYet() throws Exception {
        environment.put("MIGACE_USER", "of_the_environment");

        Settings settings = settings();

        assertNull(settings.url);
        assertNull(settings.file);
        assertEquals("of_the_environment", settings.user.value);
    }

    @Test
    void aFileThatCannotBeReadSaysWhy() throws Exception {
        // A folder in the place of the file.
        Files.createDirectories(here.resolve("migace-runner.yaml"));
        options.put("connection", "production");

        assertEquals(true, refusal().startsWith("The file " + here.resolve("migace-runner.yaml") + " cannot be read: "));
    }

    @Test
    void anAddressOfAnOptionWithANamedConnectionTakesTheRestOfThatConnection() throws Exception {
        write(here.resolve("migace-runner.yaml"), FILE);
        options.put("connection", "production");
        options.put("url", "jdbc:postgresql://replica.example.org/bookshop");

        Settings settings = settings();

        assertEquals("jdbc:postgresql://replica.example.org/bookshop", settings.url.value);
        assertEquals("of_the_file", settings.user.value);
        assertEquals("migace-runner.yaml:6", settings.password.from);
    }
}
