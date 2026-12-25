package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.Arrays;
import org.junit.jupiter.api.Test;

// M9.6-AC-01, M9.6-AC-03: the file of connections of the runner
class RunnerFileTest {

    private static final String FOUR_WAYS = "Say where it comes from: password: { file: <path> }, password: { env: <variable> }, "
        + "password: { command: [<program>, <argument>] } or password: ask.";

    private static String lines(String... lines) {
        return String.join("\n", lines) + "\n";
    }

    private static RunnerFile read(String... lines) throws RunnerFile.Refused {
        return RunnerFile.read("migace-runner.yaml", lines(lines));
    }

    private static String refusal(String... lines) {
        return assertThrows(RunnerFile.Refused.class, () -> read(lines)).getMessage();
    }

    private static final String[] THREE = {
        "# The connections of the bookshop.",
        "connections:",
        "  production:",
        "    url: jdbc:postgresql://db.example.org:5432/bookshop?sslmode=verify-full",
        "    user: bookshop_migration",
        "    schema: shop",
        "    password: { file: /run/secrets/bookshop-db }",
        "  staging:",
        "    url: jdbc:postgresql://staging.example.org/bookshop",
        "    user: bookshop",
        "    password:",
        "      command: [aws, rds, generate-db-auth-token, --hostname, staging.example.org, --port, \"5432\"]",
        "  local:",
        "    url: jdbc:postgresql://localhost/bookshop",
    };

    @Test
    void aFileNamesItsConnectionsEachWithItsAddressUserSchemaAndTheSourceOfItsPassword() throws Exception {
        RunnerFile file = read(THREE);

        assertEquals(Arrays.asList("production", "staging", "local"), file.names());
        RunnerFile.NamedConnection production = file.connection("production");
        assertEquals("jdbc:postgresql://db.example.org:5432/bookshop?sslmode=verify-full", production.url);
        assertEquals("bookshop_migration", production.user);
        assertEquals("shop", production.schema);
        assertEquals(SecretSource.Kind.FILE, production.password.kind);
        assertEquals("/run/secrets/bookshop-db", production.password.name);
        RunnerFile.NamedConnection staging = file.connection("staging");
        assertNull(staging.schema);
        assertEquals(SecretSource.Kind.COMMAND, staging.password.kind);
        assertEquals(Arrays.asList("aws", "rds", "generate-db-auth-token", "--hostname", "staging.example.org", "--port", "5432"), staging.password.command);
        RunnerFile.NamedConnection local = file.connection("local");
        assertNull(local.user);
        assertNull(local.password);
    }

    @Test
    void aPasswordComesFromAnEnvironmentVariableOrFromTheKeyboardToo() throws Exception {
        RunnerFile file = read("connections:", "  a:", "    url: jdbc:postgresql://a/b", "    password: { env: BOOKSHOP_PASSWORD }", "  b:", "    url: jdbc:postgresql://a/b", "    password: ask");

        assertEquals(SecretSource.Kind.ENV, file.connection("a").password.kind);
        assertEquals("BOOKSHOP_PASSWORD", file.connection("a").password.name);
        assertEquals(SecretSource.Kind.ASK, file.connection("b").password.kind);
    }

    @Test
    void everyValueKnowsWhereItStands() throws Exception {
        RunnerFile file = read(THREE);

        assertEquals("migace-runner.yaml:4", file.connection("production").from("url"));
        assertEquals("migace-runner.yaml:7", file.connection("production").from("password"));
        assertEquals("migace-runner.yaml:11", file.connection("staging").from("password"));
    }

    @Test
    void aConnectionThatIsNotThereIsNamedWithTheOnesThatAre() throws Exception {
        RunnerFile file = read(THREE);

        assertEquals("migace-runner.yaml has no connection \"prod\". Its connections: production, staging, local.",
            assertThrows(RunnerFile.Refused.class, () -> file.connection("prod")).getMessage());
        assertEquals("migace-runner.yaml has no connection \"a\". It has no connection at all.",
            assertThrows(RunnerFile.Refused.class, () -> read("connections:").connection("a")).getMessage());
    }

    @Test
    void aPasswordInTheFileIsRefusedWithTheFourWays() {
        assertEquals("migace-runner.yaml:4: a password does not stand in this file. " + FOUR_WAYS,
            refusal("connections:", "  a:", "    url: jdbc:postgresql://a/b", "    password: s3cret"));
        // A text in quotes is a text: also the word that means the keyboard.
        assertEquals("migace-runner.yaml:4: a password does not stand in this file. " + FOUR_WAYS,
            refusal("connections:", "  a:", "    url: jdbc:postgresql://a/b", "    password: \"ask\""));
        assertEquals("migace-runner.yaml:3: the address holds a password. A password does not stand in this file. " + FOUR_WAYS,
            refusal("connections:", "  a:", "    url: jdbc:postgresql://a/b?user=x&password=s3cret"));
        assertEquals("migace-runner.yaml:3: the address holds a password. A password does not stand in this file. " + FOUR_WAYS,
            refusal("connections:", "  a:", "    url: jdbc:postgresql://shop:s3cret@a/b"));
    }

    @Test
    void theMessageOfARefusedPasswordDoesNotRepeatIt() {
        String message = refusal("connections:", "  a:", "    url: jdbc:postgresql://shop:s3cret-in-the-address@a/b", "    password: s3cret-as-a-value");

        assertEquals(false, message.contains("s3cret"));
    }

    @Test
    void anUnknownKeyIsNamedWithItsLineAndTheKeysThatAreKnown() {
        assertEquals("migace-runner.yaml:4: \"pasword\" is no key of a connection. The keys: url, user, schema, password.",
            refusal("connections:", "  a:", "    url: jdbc:postgresql://a/b", "    pasword: ask"));
        assertEquals("migace-runner.yaml:1: \"connection\" is no key of this file. The keys: connections.", refusal("connection:", "  a:"));
        assertEquals("migace-runner.yaml:4: \"path\" says no source of a password. " + FOUR_WAYS,
            refusal("connections:", "  a:", "    url: jdbc:postgresql://a/b", "    password: { path: /run/secrets/db }"));
        assertEquals("migace-runner.yaml:4: a password has one source, and this one names 2. " + FOUR_WAYS,
            refusal("connections:", "  a:", "    url: jdbc:postgresql://a/b", "    password: { file: /run/secrets/db, env: PASSWORD }"));
        assertEquals("migace-runner.yaml:4: a password has one source, and this one names 0. " + FOUR_WAYS,
            refusal("connections:", "  a:", "    url: jdbc:postgresql://a/b", "    password: {}"));
    }

    @Test
    void aValueOfTheWrongFormIsNamedWithItsLine() {
        assertEquals("migace-runner.yaml:1: \"connections\" is a mapping of names to connections.", refusal("connections: production"));
        assertEquals("migace-runner.yaml:2: the connection \"a\" is a mapping with the keys url, user, schema, password.", refusal("connections:", "  a: jdbc:postgresql://a/b"));
        assertEquals("migace-runner.yaml:2: the connection \"a\" has no url: the address of its database, such as jdbc:postgresql://db.example.org:5432/bookshop.",
            refusal("connections:", "  a:", "    user: bookshop"));
        assertEquals("migace-runner.yaml:3: \"url\" is a text.", refusal("connections:", "  a:", "    url: [a, b]"));
        assertEquals("migace-runner.yaml:4: \"user\" is a text.", refusal("connections:", "  a:", "    url: jdbc:postgresql://a/b", "    user: { name: x }"));
        assertEquals("migace-runner.yaml:4: \"file\" is a text: the path of a file that holds the password and nothing else.",
            refusal("connections:", "  a:", "    url: jdbc:postgresql://a/b", "    password: { file: [a] }"));
        assertEquals("migace-runner.yaml:4: \"env\" is a text: the name of an environment variable.",
            refusal("connections:", "  a:", "    url: jdbc:postgresql://a/b", "    password: { env: [a] }"));
    }

    @Test
    void aCommandIsAListOfAProgramAndItsArgumentsAndNoLineOfAShell() {
        String list = "A command is a list of a program and its arguments, and no shell reads it: command: [vault, kv, get, -field=password, secret/bookshop].";

        assertEquals("migace-runner.yaml:4: \"command\" is a text. " + list,
            refusal("connections:", "  a:", "    url: jdbc:postgresql://a/b", "    password: { command: vault kv get secret/bookshop }"));
        assertEquals("migace-runner.yaml:4: \"command\" is empty. " + list,
            refusal("connections:", "  a:", "    url: jdbc:postgresql://a/b", "    password: { command: [] }"));
    }

    @Test
    void aFileThatIsNoYamlOfThisKindIsRefusedWithTheLineOfTheReader() {
        assertEquals("migace-runner.yaml:2: a tab stands at the start of the line. Indent with spaces.", refusal("connections:", "\ta:"));
    }

    @Test
    void anEmptyFileHasNoConnection() throws Exception {
        assertEquals(Arrays.asList(), read("# nothing yet").names());
    }

    @Test
    void aValueThatIsEmptyIsOneThatIsNotThere() throws Exception {
        RunnerFile file = read("connections:", "  a:", "    url: jdbc:postgresql://a/b", "    user:", "    schema:   # none", "    password:");

        assertNull(file.connection("a").user);
        assertNull(file.connection("a").schema);
        assertNull(file.connection("a").password);
        assertEquals("migace-runner.yaml:2: the connection \"a\" has no url: the address of its database, such as jdbc:postgresql://db.example.org:5432/bookshop.",
            refusal("connections:", "  a:", "    url:"));
    }

    @Test
    void anEmptyTextInQuotesIsAValueOfTheWrongForm() {
        assertEquals("migace-runner.yaml:1: \"connections\" is a mapping of names to connections.", refusal("connections: \"\""));
        assertEquals("migace-runner.yaml:1: \"connections\" is a mapping of names to connections.", refusal("connections: [a]"));
        assertEquals("migace-runner.yaml:4: a password does not stand in this file. " + FOUR_WAYS, refusal("connections:", "  a:", "    url: jdbc:postgresql://a/b", "    password: \"\""));
        assertEquals("migace-runner.yaml:4: a password does not stand in this file. " + FOUR_WAYS, refusal("connections:", "  a:", "    url: jdbc:postgresql://a/b", "    password: [a]"));
        assertEquals("migace-runner.yaml:4: \"file\" is a text: the path of a file that holds the password and nothing else.",
            refusal("connections:", "  a:", "    url: jdbc:postgresql://a/b", "    password: { file: \"\" }"));
    }
}
