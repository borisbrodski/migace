package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.Driver;
import java.sql.DriverManager;
import java.sql.DriverPropertyInfo;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.logging.Logger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class MainTest {

    /** A JDBC driver for addresses that start with jdbc:scripted: . It answers from a scripted database, or refuses the connection. */
    static final class ScriptedDriver implements Driver {
        ScriptedDatabase database = new ScriptedDatabase();
        Properties properties;
        boolean refuse;

        @Override public Connection connect(String url, Properties info) throws SQLException {
            if (!acceptsURL(url)) {
                return null;
            }
            properties = info;
            if (refuse) {
                // A real driver may repeat the address and the properties in its message.
                throw new SQLException("Cannot connect to " + url + " with password=" + info.getProperty("password"), "08001");
            }
            return database.connection();
        }
        @Override public boolean acceptsURL(String url) { return url.startsWith("jdbc:scripted:"); }
        @Override public DriverPropertyInfo[] getPropertyInfo(String url, Properties info) { return new DriverPropertyInfo[0]; }
        @Override public int getMajorVersion() { return 1; }
        @Override public int getMinorVersion() { return 0; }
        @Override public boolean jdbcCompliant() { return false; }
        @Override public Logger getParentLogger() { return Logger.getGlobal(); }
    }

    @TempDir
    Path folder;

    private final ScriptedDriver driver = new ScriptedDriver();
    private final ByteArrayOutputStream out = new ByteArrayOutputStream();
    private final ByteArrayOutputStream err = new ByteArrayOutputStream();
    private Path script;

    @BeforeEach
    void registerTheDriver() throws SQLException, IOException {
        DriverManager.registerDriver(driver);
        script = folder.resolve("migration-script-pg.sql");
        Files.write(script, "-- @migace script format=3\nselect 1\n;\n".getBytes(StandardCharsets.UTF_8));
    }

    @AfterEach
    void removeTheDriver() throws SQLException {
        DriverManager.deregisterDriver(driver);
        Main.pause = Thread::sleep;
        Main.clock = System::currentTimeMillis;
    }

    private int run(Map<String, String> environment, String... args) {
        return Main.run(args, environment, new PrintStream(out, true), new PrintStream(err, true), null);
    }

    private String output() {
        return new String(out.toByteArray(), StandardCharsets.UTF_8) + new String(err.toByteArray(), StandardCharsets.UTF_8);
    }

    // M4.3-AC-12
    @Test
    void itRunsTheScriptAndEndsWithTheCodeZero() {
        ScriptedDatabase.Answer first = new ScriptedDatabase.Answer();
        driver.database.answers.add(new ScriptedDatabase.Answer());
        first.notices.add("20260302-0900-a, part p: done");
        driver.database.answers.add(first);

        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", "--schema", "shop", script.toString());

        assertEquals(0, code);
        assertEquals(Arrays.asList("select set_config('migace.schema', 'shop', false)", "select set_config('migace.parameters', 'schema', false)", "select 1"),
            driver.database.sent);
        assertEquals("owner", driver.properties.getProperty("user"));
        assertTrue(output().contains("20260302-0900-a, part p: done"));
    }

    private void checkedScript(String fingerprintFile) throws IOException {
        Files.write(script, "-- @migace script format=3\n-- @migace stored-fingerprint select 'stored'\nselect 1\n;\n".getBytes(StandardCharsets.UTF_8));
        if (fingerprintFile != null) {
            Files.write(folder.resolve("migration-script-pg.json"), fingerprintFile.getBytes(StandardCharsets.UTF_8));
        }
        ScriptedDatabase.Answer stored = new ScriptedDatabase.Answer();
        stored.rows.add(Arrays.<Object>asList(FINGERPRINT));
        driver.database.answers.add(stored);
    }

    private static final String FINGERPRINT = "s1:ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12";
    private static final String OTHER = "s1:cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34";
    private static final String FILE = "{\n  \"fingerprint\": \"" + FINGERPRINT + "\",\n  \"script\": \"migration-script-pg.sql\",\n  \"ledger-prefix\": \"mig_\",\n  \"format\": 3\n}\n";

    // M7.6-AC-05
    @Test
    void withTheFingerprintFileNextToTheScriptADatabaseThatIsUpToDateGetsNoStatementAndTheProgramSaysSo() throws IOException {
        checkedScript(FILE);

        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", script.toString());

        assertEquals(0, code);
        assertEquals(Arrays.asList("select 'stored'"), driver.database.sent);
        assertTrue(output().contains("The database is up to date: " + FINGERPRINT + "."));
        // Found by the workflow on 2 January 2027: the last statements of the script learn that none of the others was sent.
        assertEquals(1, driver.database.saidThatNothingWasSent);
    }

    // M7.6-AC-06
    @Test
    void withoutTheFingerprintFileTheScriptIsSent() throws IOException {
        checkedScript(null);

        assertEquals(0, run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", script.toString()));
        assertEquals(Arrays.asList("select 1"), driver.database.sent);
    }

    // M7.6-AC-06
    @Test
    void aFingerprintFileThatCannotBeReadEndsWithTheCodeOneAndNothingIsSent() throws IOException {
        checkedScript("no json");

        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", script.toString());

        assertEquals(1, code);
        assertEquals(Collections.emptyList(), driver.database.sent);
        assertTrue(output().contains("The fingerprint file next to the script cannot be read"));
    }

    // M7.6-AC-07
    @Test
    void theOptionAlwaysSendsTheScriptAlsoToADatabaseThatIsUpToDate() throws IOException {
        checkedScript(FILE);

        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", "--always", script.toString());

        assertEquals(0, code);
        assertEquals(Arrays.asList("select 1"), driver.database.sent);
    }

    // M7.6-AC-07
    @Test
    void theUsageNamesTheOptionAlways() {
        run(Collections.emptyMap());

        assertTrue(output().contains("  --always                sends the script also when the database holds its fingerprint already"));
    }

    @Test
    void otherParametersOfTheRunAreOptions() {
        run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", "--param", "lock_timeout=2s", "--param", "lock_attempts=5", script.toString());

        assertEquals(Arrays.asList("select set_config('migace.lock_timeout', '2s', false)", "select set_config('migace.lock_attempts', '5', false)",
            "select set_config('migace.parameters', 'lock_timeout,lock_attempts', false)", "select 1"),
            driver.database.sent);
    }

    @Test
    void aFailureOfTheMigrationEndsWithAnotherCodeAndItsMessage() {
        ScriptedDatabase.Answer failing = new ScriptedDatabase.Answer();
        failing.errorMessage = "20260302-0900-a, part p: division by zero";
        failing.errorCode = "P0001";
        driver.database.answers.add(failing);

        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", script.toString());

        assertEquals(1, code);
        assertTrue(output().contains("20260302-0900-a, part p: division by zero"));
    }

    private static ScriptedDatabase.Answer meta(String fingerprint, String run) {
        ScriptedDatabase.Answer answer = new ScriptedDatabase.Answer();
        answer.rows.add(Arrays.<Object>asList("fingerprint", fingerprint));
        answer.rows.add(Arrays.<Object>asList("run", run));
        return answer;
    }

    // M9.2-AC-01, M9.2-AC-03
    @Test
    void theOptionCheckSendsNothingButTheSelectOfTheStartCheckAndSaysThatTheSchemaIsUpToDate() throws IOException {
        Files.write(folder.resolve("migration-script-pg.json"), FILE.getBytes(StandardCharsets.UTF_8));
        driver.database.answers.add(meta(FINGERPRINT, "done"));

        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "reader", "--schema", "shop", "--check", script.toString());

        assertEquals(0, code);
        assertEquals(Arrays.asList("select key, value from \"shop\".\"mig_meta\" where key in ('fingerprint', 'run', 'phase', 'phase-run', 'release', 'migrated-at', 'releases')"), driver.database.sent);
        assertEquals("The schema \"shop\" is up to date: " + FINGERPRINT + "." + System.lineSeparator(), output());
    }

    // M9.2-AC-01, M9.2-AC-02
    @Test
    void theOptionCheckEndsWithTheCodeOneAndTheMessageOfTheCheckWhenTheSchemaIsNotAtTheStateOfTheScript() throws IOException {
        Files.write(folder.resolve("migration-script-pg.json"), FILE.getBytes(StandardCharsets.UTF_8));
        driver.database.answers.add(meta(FINGERPRINT, "failed: 20260302-0900-a, part p"));

        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "reader", "--check", script.toString());

        assertEquals(1, code);
        assertEquals("The last run of the migration script on the schema of the connection failed: 20260302-0900-a, part p. "
            + "Repair what that run reported, then run the migration script of this build." + System.lineSeparator(), output());
        assertEquals(1, driver.database.sent.size());
    }

    // M7.14-AC-02
    @Test
    void theOptionWaitRunsTheCheckAgainAndAgainUntilItPassesAndPrintsOneLineWhenItStartsToWaitAndOneForEachChange() throws IOException {
        Files.write(folder.resolve("migration-script-pg.json"), FILE.getBytes(StandardCharsets.UTF_8));
        // Another release, twice; then the phase start of this release runs and fails; then it has run.
        driver.database.answers.add(meta(OTHER, "done"));
        driver.database.answers.add(meta(OTHER, "done"));
        driver.database.answers.add(meta(OTHER, "failed: 20260302-0900-a, part p"));
        driver.database.answers.add(meta(FINGERPRINT, "done"));
        List<Long> pauses = new ArrayList<>();
        Main.pause = pauses::add;

        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "reader", "--wait", script.toString());

        assertEquals(0, code, output());
        assertEquals(String.join(System.lineSeparator(),
            "Waiting until the database suits this release. Now: The schema of the connection is not at the state of this application: the database holds the fingerprint "
                + OTHER + ", and this build has " + FINGERPRINT + ". " + MigAceCheckTest.EITHER,
            "Still waiting. Now: The last run of the migration script on the schema of the connection failed: 20260302-0900-a, part p. "
                + "Repair what that run reported, then run the migration script of this build.",
            "The schema of the connection is up to date: " + FINGERPRINT + ".", ""), output());
        assertEquals(Arrays.asList(2000L, 2000L, 2000L), pauses);
        // Nothing but the select of the check, four times: a waiting pod needs no right to change anything.
        assertEquals(4, driver.database.sent.size());
        assertTrue(driver.database.sent.stream().allMatch(sql -> sql.startsWith("select key, value from")), driver.database.sent.toString());
    }

    // M7.14-AC-02
    @Test
    void theOptionWaitAlsoWaitsForADatabaseThatCannotBeReachedYetAndHidesThePassword() throws IOException {
        Files.write(folder.resolve("migration-script-pg.json"), FILE.getBytes(StandardCharsets.UTF_8));
        driver.refuse = true;
        driver.database.answers.add(meta(FINGERPRINT, "done"));
        Main.pause = millis -> driver.refuse = false;

        int code = run(Collections.singletonMap("MIGACE_PASSWORD", "s3cret"), "--url", "jdbc:scripted:shop", "--user", "reader", "--wait", script.toString());

        assertEquals(0, code, output());
        assertTrue(output().startsWith("Waiting until the database suits this release. Now: No connection to the database: Cannot connect to jdbc:scripted:shop with password=***"), output());
    }

    // M7.14-AC-02
    @Test
    void theOptionWaitTimeoutEndsTheWaitWithTheCodeOneAndTheLastStateAndWithoutItTheWaitHasNoLimit() throws IOException {
        Files.write(folder.resolve("migration-script-pg.json"), FILE.getBytes(StandardCharsets.UTF_8));
        for (int index = 0; index < 10; index++) {
            driver.database.answers.add(meta(OTHER, "done"));
        }
        long[] now = {0};
        Main.clock = () -> now[0];
        Main.pause = millis -> now[0] += millis;

        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "reader", "--wait", "--wait-timeout", "5", script.toString());

        assertEquals(1, code, output());
        assertTrue(output().endsWith("Waited 6 s, and the database does not suit this release: The schema of the connection is not at the state of this application: the database holds the fingerprint "
            + OTHER + ", and this build has " + FINGERPRINT + ". " + MigAceCheckTest.EITHER + System.lineSeparator()), output());
        assertEquals(4, driver.database.sent.size());
    }

    // M7.19-AC-02
    @Test
    void theOptionWaitForRunLetsTheCheckWaitForARunOfAnotherProcessForThatManySeconds() throws IOException {
        Files.write(folder.resolve("migration-script-pg.json"), FILE.getBytes(StandardCharsets.UTF_8));
        driver.database.answers.add(meta(OTHER, "running: 20260302-0900-a, part p"));
        driver.database.autoCommit = true;
        long[] now = {0};
        Main.clock = () -> now[0];
        Main.pause = millis -> now[0] += millis;

        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "reader", "--check", "--wait-for-run", "2", script.toString());

        assertEquals(1, code, output());
        assertEquals("Waiting for the end of a run of the migration script on the schema of the connection: 20260302-0900-a, part p." + System.lineSeparator()
            + "A run of the migration script on the schema of the connection has not ended after 2 seconds of waiting: 20260302-0900-a, part p. "
            + "Start the application again when the migration has finished." + System.lineSeparator(), output());
        assertEquals(2000L, now[0]);
    }

    // M7.19-AC-02
    @Test
    void aRunOfAScriptWaitsFirstForARunOfAnotherProcessThatHoldsTheLockAndSaysSo() throws IOException {
        Files.write(folder.resolve("migration-script-pg.json"), FILE.getBytes(StandardCharsets.UTF_8));
        driver.database.autoCommit = true;
        driver.database.runsGoingOn.addAll(Arrays.asList(true, false));
        long[] now = {0};
        Main.clock = () -> now[0];
        Main.pause = millis -> now[0] += millis;

        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", script.toString());

        assertEquals(0, code, output());
        assertTrue(output().startsWith("Waiting for the end of a run of the migration script on the schema of the connection." + System.lineSeparator()), output());
        assertEquals(100L, now[0]);
    }

    // M7.19-AC-02
    @Test
    void theOptionWaitForRunTakesANumberOfSeconds() {
        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "reader", "--check", "--wait-for-run", "soon", script.toString());

        assertEquals(2, code);
        assertTrue(output().startsWith("--wait-for-run takes a number of seconds, not \"soon\"." + System.lineSeparator()), output());
    }

    // M7.14-AC-02
    @Test
    void aLimitOfTheWaitWithoutAWaitIsAMistakeOfTheCall() {
        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "reader", "--wait-timeout", "5", script.toString());

        assertEquals(2, code);
        assertTrue(output().startsWith("Usage: java"), output());
        assertTrue(driver.database.sent.isEmpty(), "nothing is sent");
    }

    // M7.14-AC-02
    @Test
    void theOptionWaitTimeoutTakesANumberOfSecondsAndTheHelpNamesBothOptions() {
        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "reader", "--wait", "--wait-timeout", "soon", script.toString());

        assertEquals(2, code);
        assertTrue(output().startsWith("--wait-timeout takes a number of seconds, not \"soon\"." + System.lineSeparator() + "Usage: java"), output());
        assertTrue(output().contains("  --wait                  sends nothing: runs the check of --check again and again until the database suits the script, and ends then"), output());
        assertTrue(output().contains("  --wait-timeout <s>      with --wait: gives up after this many seconds, with the exit code 1; without it the wait has no limit"), output());
    }

    // M9.2-AC-02
    @Test
    void theOptionCheckNeedsTheFingerprintFileNextToTheScript() {
        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "reader", "--check", script.toString());

        assertEquals(1, code);
        assertEquals("The fingerprint file " + folder.resolve("migration-script-pg.json") + " is not there. mig compile writes it next to the script."
            + System.lineSeparator(), output());
        assertTrue(driver.database.sent.isEmpty());
    }

    // M9.2-AC-07: the script and its fingerprint file of this test are in src/test/resources/META-INF/migace/.
    @Test
    void theOptionPackedTakesTheScriptOfTheClassPathAsAnApplicationDoesAtItsStart() {
        ScriptedDatabase.Answer stored = new ScriptedDatabase.Answer();
        stored.rows.add(Arrays.<Object>asList("s1:0000000000000000000000000000000000000000000000000000000000000000"));
        ScriptedDatabase.Answer none = new ScriptedDatabase.Answer();
        driver.database.answers.addAll(Arrays.asList(none, none, none, stored, none, none, none, meta(FINGERPRINT, "done")));

        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", "--schema", "shop", "--param", "lock_timeout=2s", "--packed");

        assertEquals(0, code, output());
        assertEquals(Arrays.asList(
            "select set_config('migace.schema', 'shop', false)",
            "select set_config('migace.lock_timeout', '2s', false)",
            "select set_config('migace.parameters', 'schema,lock_timeout', false)",
            "select 'stored'",
            "select 1",
            "select 2",
            "select 'cleaned up'",
            "select key, value from \"shop\".\"mig_meta\" where key in ('fingerprint', 'run', 'phase', 'phase-run', 'release', 'migrated-at', 'releases')"), driver.database.sent);
        assertEquals("The schema \"shop\" is up to date: " + FINGERPRINT + "." + System.lineSeparator(), output());
    }

    // M9.2-AC-07
    @Test
    void theOptionPackedWithCheckOnlyChecksWithTheFingerprintFileOfTheClassPath() {
        driver.database.answers.add(meta("s1:0000000000000000000000000000000000000000000000000000000000000000", "done"));

        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "reader", "--packed", "--check");

        assertEquals(1, code);
        assertEquals(1, driver.database.sent.size());
        assertTrue(output().startsWith("The schema of the connection is not at the state of this application: the database holds the fingerprint s1:0000"), output());
    }

    // M9.2-AC-07
    @Test
    void theOptionPackedGoesWithoutAScriptFileAndWithoutAlways() {
        String[][] calls = {
            {"--url", "jdbc:scripted:shop", "--user", "owner", "--packed", script.toString()},
            {"--url", "jdbc:scripted:shop", "--user", "owner", "--packed", "--always"},
            {"--url", "jdbc:scripted:shop", "--user", "owner", "--check", "--always", script.toString()},
        };
        for (String[] call : calls) {
            err.reset();

            assertEquals(2, run(Collections.emptyMap(), call));

            assertTrue(output().contains("Usage: java -cp migace-runner.jar"), output());
            assertTrue(driver.database.sent.isEmpty());
        }
    }

    // M7.14-AC-10
    @Test
    void theOptionInstallIsTheParameterThatAllowsAnInstallIntoAnEmptyDatabase() {
        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", "--install", script.toString());

        assertEquals(0, code, output());
        assertEquals(Arrays.asList("select set_config('migace.install', 'yes', false)", "select set_config('migace.parameters', 'install', false)", "select 1"), driver.database.sent);
        run(Collections.emptyMap());
        assertTrue(output().contains("  --install               allows the run to install the schema into an empty database; without it a run on an empty database stops"), output());
    }

    // M7.28-AC-09
    @Test
    void theOptionDecideAgainIsTheParameterThatAsksTheConditionsOfThePartsThatWereLeftOutOnceMore() {
        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", "--decide-again", script.toString());

        assertEquals(0, code, output());
        assertEquals(Arrays.asList("select set_config('migace.decide_again', 'yes', false)", "select set_config('migace.parameters', 'decide_again', false)", "select 1"), driver.database.sent);
        run(Collections.emptyMap());
        assertTrue(output().contains("  --decide-again          asks the conditions of the parts that a run of this script left out once more, and runs those that have become true;"), output());
    }

    // M7.8-AC-03
    @Test
    void theOptionPhaseIsTheParameterPhaseOfTheRun() {
        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", "--phase", "start", script.toString());

        assertEquals(0, code, output());
        assertEquals(Arrays.asList("select set_config('migace.phase', 'start', false)", "select set_config('migace.parameters', 'phase', false)", "select 1"), driver.database.sent);
    }

    // M7.8-AC-03
    @Test
    void anotherPhaseThanStartFinishAndAllIsAWrongCall() {
        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", "--phase", "later", script.toString());

        assertEquals(2, code);
        assertTrue(output().startsWith("--phase takes start, finish or all, not \"later\"." + System.lineSeparator() + "Usage: java"), output());
        assertTrue(driver.database.sent.isEmpty());
    }

    // M7.8-AC-03
    @Test
    void theOptionPhaseWithPackedIsTheCallOfThatPhase() {
        ScriptedDatabase.Answer none = new ScriptedDatabase.Answer();
        ScriptedDatabase.Answer stored = new ScriptedDatabase.Answer();
        stored.rows.add(Arrays.<Object>asList(FINGERPRINT));
        driver.database.answers.addAll(Arrays.asList(none, none, stored, none, meta(FINGERPRINT, "done")));

        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", "--phase", "finish", "--packed");

        assertEquals(0, code, output());
        assertEquals(Arrays.asList("select set_config('migace.phase', 'finish', false)", "select set_config('migace.parameters', 'phase', false)"), driver.database.sent.subList(0, 2));
    }

    @Test
    void theUsageNamesTheOptionsCheckAndPacked() {
        run(Collections.emptyMap());

        assertTrue(output().contains("  --check                 sends nothing: compares the fingerprint file of the script with the fingerprint that the database holds"), output());
        assertTrue(output().contains("  --phase <phase>         start or finish, for an upgrade while older instances of the application run; without it the run does everything"), output());
        assertTrue(output().contains("  --packed                takes the script and its fingerprint file from the class path, at META-INF/migace/, as an application does at its start"), output());
    }

    @Test
    void aCallWithoutTheAddressTheUserOrTheScriptEndsWithTheCodeTwoAndSaysHowToCallIt() {
        String[][] calls = {
            {"--user", "owner", script.toString()},
            {"--url", "jdbc:scripted:shop", script.toString()},
            {"--url", "jdbc:scripted:shop", "--user", "owner"},
        };
        for (String[] call : calls) {
            err.reset();

            assertEquals(2, run(Collections.emptyMap(), call));

            assertTrue(output().startsWith("Usage: java -cp migace-runner.jar"), output());
            assertTrue(driver.database.sent.isEmpty());
        }
    }

    @Test
    void anUnknownOptionIsNamed() {
        assertEquals(2, run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", "--fast", script.toString()));

        assertTrue(output().startsWith("Unknown or incomplete option: --fast" + System.lineSeparator() + "Usage: java"), output());
    }

    @Test
    void anOptionWithoutItsValueIsNamed() {
        assertEquals(2, run(Collections.emptyMap(), script.toString(), "--user", "owner", "--url"));

        assertTrue(output().startsWith("Unknown or incomplete option: --url"), output());
    }

    @Test
    void aSecondScriptFileIsRefused() {
        assertEquals(2, run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", script.toString(), "other.sql"));

        assertTrue(output().startsWith("Unknown or incomplete option: a second script file"), output());
        assertTrue(driver.database.sent.isEmpty());
    }

    @Test
    void aScriptFileThatCannotBeReadIsNamed() {
        Path missing = folder.resolve("missing.sql");

        assertEquals(2, run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", missing.toString()));

        assertTrue(output().startsWith("The script file \"" + missing + "\" cannot be read: "), output());
    }

    // M4.3-AC-13
    @Test
    void thePasswordComesFromTheEnvironmentVariable() {
        Map<String, String> environment = new HashMap<>();
        environment.put("MIGACE_PASSWORD", "s3cret");

        run(environment, "--url", "jdbc:scripted:shop", "--user", "owner", script.toString());

        assertEquals("s3cret", driver.properties.getProperty("password"));
    }

    @Test
    void withoutTheVariableThePasswordIsAskedFor() {
        int code = Main.run(new String[] {"--url", "jdbc:scripted:shop", "--user", "owner", script.toString()},
            Collections.emptyMap(), new PrintStream(out, true), new PrintStream(err, true), () -> "typed");

        assertEquals(0, code);
        assertEquals("typed", driver.properties.getProperty("password"));
    }

    @Test
    void thereIsNoOptionForThePassword() {
        int code = run(Collections.emptyMap(), "--url", "jdbc:scripted:shop", "--user", "owner", "--password", "s3cret", script.toString());

        assertEquals(2, code);
        assertFalse(output().contains("s3cret"));
    }

    // M4.3-AC-14
    @Test
    void noSecretAppearsInAnyOutput() {
        driver.refuse = true;
        Map<String, String> environment = new HashMap<>();
        environment.put("MIGACE_PASSWORD", "s3cret-from-env");

        int code = run(environment, "--url", "jdbc:scripted://owner:in-the-address@db.example/shop?password=also-in-the-address&ssl=true", "--user", "owner", script.toString());

        assertEquals(1, code);
        String output = output();
        assertTrue(output.contains("No connection to the database"), output);
        assertFalse(output.contains("s3cret-from-env"), output);
        assertFalse(output.contains("in-the-address"), output);
        assertFalse(output.contains("also-in-the-address"), output);
        assertTrue(output.contains("db.example/shop"), output);
    }

    @Test
    void aFailureOfTheMigrationThatRepeatsThePasswordIsPrintedWithoutIt() {
        ScriptedDatabase.Answer failing = new ScriptedDatabase.Answer();
        failing.errorMessage = "20260302-0900-a, part p: could not log in with s3cret";
        failing.errorCode = "P0001";
        driver.database.answers.add(failing);
        Map<String, String> environment = new HashMap<>();
        environment.put("MIGACE_PASSWORD", "s3cret");

        run(environment, "--url", "jdbc:scripted:shop", "--user", "owner", script.toString());

        assertFalse(output().contains("s3cret"));
        assertTrue(output().contains("could not log in with ***"));
    }
}
