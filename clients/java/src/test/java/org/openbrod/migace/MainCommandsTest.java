package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

// M9.6: the runner as a command of a host
class MainCommandsTest {

    private static final String SECRET = "s3cret-of-the-test";
    private static final String NL = System.lineSeparator();

    @TempDir
    Path folder;

    private final MainTest.ScriptedDriver driver = new MainTest.ScriptedDriver();
    private final ByteArrayOutputStream out = new ByteArrayOutputStream();
    private final ByteArrayOutputStream err = new ByteArrayOutputStream();
    private final Map<String, String> environment = new HashMap<>();
    private final List<String> asked = new ArrayList<>();
    /** What the person answers at the keyboard; nothing for a run without one. */
    private Boolean answer;
    private Path here;

    @BeforeEach
    void aProjectOfAHost() throws SQLException, IOException {
        DriverManager.registerDriver(driver);
        here = Files.createDirectory(folder.resolve("here"));
        Files.write(here.resolve("migration-script-pg.sql"), "-- @migace script format=3\nselect 1\n;\n".getBytes(StandardCharsets.UTF_8));
        Files.write(folder.resolve("password"), (SECRET + "\n").getBytes(StandardCharsets.UTF_8));
        // Only its owner reads the file of the password, where the system knows such rights: Windows does not, and warns about none.
        if (Files.getFileAttributeView(folder.resolve("password"), java.nio.file.attribute.PosixFileAttributeView.class) != null) {
            Files.setPosixFilePermissions(folder.resolve("password"), java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"));
        }
        write("migace-runner.yaml",
            "connections:",
            "  production:",
            "    url: jdbc:scripted:shop",
            "    user: bookshop",
            "    schema: shop",
            "    password: { file: " + folder.resolve("password") + " }",
            "  staging:",
            "    url: jdbc:scripted:staging",
            "    user: tester");
    }

    @AfterEach
    void removeTheDriver() throws SQLException {
        DriverManager.deregisterDriver(driver);
    }

    private void write(String name, String... lines) throws IOException {
        Files.write(here.resolve(name), (String.join("\n", lines) + "\n").getBytes(StandardCharsets.UTF_8));
    }

    private int run(String... args) {
        Main.Host host = new Main.Host(environment, new PrintStream(out, true), new PrintStream(err, true));
        host.here = here;
        host.ofTheUser = folder.resolve("user");
        host.home = null;
        host.confirm = answer == null ? null : question -> {
            asked.add(question);
            return answer;
        };
        return Main.run(args, host);
    }

    private String printed() {
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    private String errors() {
        return new String(err.toByteArray(), StandardCharsets.UTF_8);
    }

    // M9.6-AC-09
    @Test
    void migrateRunsTheScriptOnTheConnectionOfTheFileWithThePasswordOfItsSource() {
        int code = run("migrate", "--connection", "production", "--yes");

        assertEquals(0, code, errors());
        assertEquals(Arrays.asList("select set_config('migace.schema', 'shop', false)", "select set_config('migace.parameters', 'schema', false)", "select 1"), driver.database.sent);
        assertEquals("bookshop", driver.properties.getProperty("user"));
        assertEquals(SECRET, driver.properties.getProperty("password"));
        assertFalse((printed() + errors()).contains(SECRET));
    }

    /** The connection of the tests goes through a pooler: the driver was told another process than the server names. */
    private void throughAPooler() {
        driver.database.told = 1234567;
        ScriptedDatabase.Answer served = new ScriptedDatabase.Answer();
        served.rows.add(Collections.<Object>singletonList(4711));
        driver.database.answersTo.put("select pg_backend_pid()", served);
    }

    // M7.30-AC-03, M7.32-AC-15
    @Test
    void migrateThroughAPoolerIsRefusedBeforeAnythingIsSentAndTheOptionForSessionModeLetsItGoOn() {
        throughAPooler();

        int code = run("migrate", "--connection", "production", "--yes");

        assertEquals(1, code, printed());
        assertTrue(errors().contains("This connection goes through a pooler: the server serves it with the process 4711, and the pooler named 1234567 when the connection began."), errors());
        assertEquals(Collections.singletonList("select pg_backend_pid()"), driver.database.sent);

        driver.database.sent.clear();
        assertEquals(0, run("migrate", "--connection", "production", "--yes", "--pooler-in-session-mode"), errors());
        assertEquals(Arrays.asList("select set_config('migace.schema', 'shop', false)", "select set_config('migace.parameters', 'schema', false)", "select 1"), driver.database.sent);
    }

    // M7.32-AC-15: a dry run sets the session read-only, and behind a pooler an application would get that session.
    @Test
    void aDryRunAndStatusThroughAPoolerAreRefusedLikeARun() {
        throughAPooler();

        assertEquals(1, run("migrate", "--connection", "production", "--dry-run"), printed());
        assertEquals(1, run("status", "--connection", "production"), printed());

        assertTrue(errors().contains("This connection goes through a pooler"), errors());
        assertFalse(String.join("\n", driver.database.sent).contains("set_config"), driver.database.sent.toString());
        assertFalse(driver.database.sent.contains("select 1"));
    }

    // M7.32-AC-15: the check of an application sets nothing, and goes through any pooler.
    @Test
    void checkGoesThroughAPooler() throws Exception {
        throughAPooler();
        String fingerprint = "s1:ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12";
        write("migration-script-pg.json", "{", "  \"fingerprint\": \"" + fingerprint + "\",", "  \"script\": \"migration-script-pg.sql\",", "  \"ledger-prefix\": \"mig_\",", "  \"format\": 3", "}");
        ScriptedDatabase.Answer meta = new ScriptedDatabase.Answer();
        meta.rows.add(Arrays.<Object>asList("fingerprint", fingerprint));
        meta.rows.add(Arrays.<Object>asList("run", "done"));
        driver.database.answers.add(meta);

        assertEquals(0, run("check", "--connection", "production"), errors() + printed());
        assertFalse(driver.database.sent.contains("select pg_backend_pid()"));
    }

    // M9.6-AC-09
    @Test
    void aCommandThatChangesSaysFirstWhichDatabaseOfWhichConnectionItWillChange() {
        run("migrate", "--connection", "production", "--yes");

        assertEquals("The full run of migration-script-pg.sql will change the database of the connection \"production\": jdbc:scripted:shop, the schema shop, as the user bookshop."
            + NL, printed());
    }

    @Test
    void theLineNamesWhatIsNotGivenInWords() {
        run("migrate", "--url", "jdbc:scripted:shop?password=" + SECRET, "--yes");

        assertEquals("The full run of migration-script-pg.sql will change the database jdbc:scripted:shop?password=***, the schema of the session, as the user that the driver takes."
            + NL, printed());
    }

    // M7.8-AC-03, M9.6-AC-09
    @Test
    void startAndFinishAreThePhasesOfTheRun() {
        assertEquals(0, run("start", "--connection", "staging", "--yes"), errors());
        assertEquals(Arrays.asList("select set_config('migace.phase', 'start', false)", "select set_config('migace.parameters', 'phase', false)", "select 1"), driver.database.sent);
        assertTrue(printed().startsWith("The phase start of migration-script-pg.sql will change the database of the connection \"staging\": jdbc:scripted:staging, "), printed());

        driver.database.sent.clear();
        assertEquals(0, run("finish", "--connection", "staging", "--yes"), errors());
        assertEquals("select set_config('migace.phase', 'finish', false)", driver.database.sent.get(0));
    }

    // M9.6-AC-09
    @Test
    void withAKeyboardTheCommandAsksBeforeItChangesAndANoChangesNothing() {
        answer = false;

        int code = run("migrate", "--connection", "production");

        assertEquals(1, code);
        assertEquals(Collections.singletonList("Go on?"), asked);
        assertTrue(driver.database.sent.isEmpty());
        assertNull(driver.properties);
        assertTrue(printed().endsWith("Nothing was changed." + NL), printed());
    }

    // M9.6-AC-09
    @Test
    void aYesAtTheKeyboardLetsItRunAndTheOptionYesAsksNobody() {
        answer = true;

        assertEquals(0, run("migrate", "--connection", "production"), errors());
        assertEquals(1, asked.size());
        assertEquals(3, driver.database.sent.size());

        assertEquals(0, run("migrate", "--connection", "production", "--yes"), errors());
        assertEquals(1, asked.size());
    }

    // M9.6-AC-09: a pipeline says yes itself
    @Test
    void withoutAKeyboardAndWithoutYesNothingRuns() {
        int code = run("migrate", "--connection", "production");

        assertEquals(2, code);
        assertTrue(driver.database.sent.isEmpty());
        assertEquals("This run has no keyboard to ask at. Give --yes to let it change the database without the question." + NL, errors());
    }

    // M9.6-AC-09
    @Test
    void aDryRunSendsTheScriptAsADryRunPrintsWhatItSaysAndAsksNobody() {
        answer = true;
        driver.database.answersTo.put(OF_THE_SCRIPT, said("start|a|p|to run"));

        int code = run("start", "--connection", "production", "--dry-run");

        assertEquals(0, code, errors());
        assertEquals(Collections.emptyList(), asked);
        // M7.21-AC-29: the script is sent as a dry run of that phase, and what it says is printed.
        assertEquals(Arrays.asList("select set_config('migace.schema', 'shop', false)", "select set_config('migace.phase', 'start', false)", "select set_config('migace.dry_run', 'yes', false)",
            "select set_config('migace.parameters', 'schema,phase,dry_run', false)", OF_THE_SCRIPT), driver.database.sent);
        assertEquals("The phase start of migration-script-pg.sql would change the database of the connection \"production\": jdbc:scripted:shop, the schema shop, as the user bookshop."
            + NL + "A dry run: it says what a run of this script would do here, and changes nothing." + NL + "a, part p: would run (phase start)" + NL
            + "Left alone, not installed by MIG-Ace: view v_of_an_administrator" + NL + "Dry run: nothing is left to run. Nothing was changed." + NL, printed());
    }

    // M7.21-AC-29: where the run would stop before its first part, its dry run stops with the same words and the same code.
    @Test
    void aDryRunThatStopsEndsWithAnErrorAsTheRunWould() {
        ScriptedDatabase.Answer stops = new ScriptedDatabase.Answer();
        stops.errorCode = "P0001";
        stops.errorMessage = "The phase finish of this script runs after its phase start, and start has not run here.";
        driver.database.answersTo.put(OF_THE_SCRIPT, stops);

        int code = run("finish", "--connection", "production", "--dry-run");

        assertEquals(1, code);
        assertEquals(stops.errorMessage + NL, errors());
        assertEquals(Collections.emptyList(), asked);
        assertTrue(printed().startsWith("The phase finish of migration-script-pg.sql would change the database "), printed());
    }

    // M9.6-AC-12
    @Test
    void outsideAClusterTheQuestionOfFinishSaysThatNobodyCheckedForOlderInstances() {
        answer = true;

        assertEquals(0, run("finish", "--connection", "staging"), errors());

        assertEquals(Collections.singletonList("Nobody checks whether older instances of the application still run: this run is not in a cluster. Go on?"), asked);
        // Said once: the question was the place.
        assertFalse(printed().contains("Nobody checks"), printed());
    }

    // M9.6-AC-12
    @Test
    void withYesTheRunOfFinishSaysItOnceAsEver() {
        assertEquals(0, run("finish", "--connection", "staging", "--yes"), errors());

        assertEquals(1, printed().split("Nobody checks whether older instances of the application still run: this run is not in a cluster\\.", -1).length - 1, printed());
    }

    @Test
    void theOptionsOfTheConnectionWorkWithACommandAndNeedNoFile() throws Exception {
        Files.delete(here.resolve("migace-runner.yaml"));
        environment.put("MIGACE_PASSWORD", SECRET);

        int code = run("migrate", "--url", "jdbc:scripted:other", "--user", "owner", "--schema", "s", "--yes", here.resolve("migration-script-pg.sql").toString());

        assertEquals(0, code, errors());
        assertEquals("owner", driver.properties.getProperty("user"));
        assertEquals(SECRET, driver.properties.getProperty("password"));
        assertEquals("select set_config('migace.schema', 's', false)", driver.database.sent.get(0));
    }

    @Test
    void aScriptIsNamedOrItIsTheOneOfTheFolderOfTheRun() throws Exception {
        Path other = Files.write(folder.resolve("other.sql"), "-- @migace script format=3\nselect 2\n;\n".getBytes(StandardCharsets.UTF_8));

        assertEquals(0, run("migrate", "--connection", "staging", "--yes", other.toString()), errors());
        assertEquals("select 2", driver.database.sent.get(driver.database.sent.size() - 1));
        assertTrue(printed().startsWith("The full run of other.sql will change "), printed());

        Files.delete(here.resolve("migration-script-pg.sql"));
        assertEquals(2, run("migrate", "--connection", "staging", "--yes"));
        assertEquals("There is no script: the folder of the run has no migration-script-pg.sql. Name the file after the options." + NL, errors());
    }

    // M9.6-AC-01, M9.6-AC-03
    @Test
    void aMistakeOfTheFileIsAWrongCallAndNothingIsTried() throws Exception {
        write("migace-runner.yaml", "connections:", "  production:", "    url: jdbc:scripted:shop", "    password: " + SECRET);

        int code = run("migrate", "--connection", "production", "--yes");

        assertEquals(2, code);
        assertNull(driver.properties);
        assertEquals("migace-runner.yaml:4: a password does not stand in this file. " + RunnerFile.FOUR_WAYS + " " + Settings.AS_A_WHOLE + NL, errors());
    }

    // Question 161 (c)
    @Test
    void aMistakeInOneConnectionStopsACommandForAnotherAndTheMessageSaysWhy() throws Exception {
        write("migace-runner.yaml", "connections:", "  production:", "    url: jdbc:scripted:shop", "  staging:", "    url: jdbc:scripted:staging", "    pasword: ask");

        int code = run("migrate", "--connection", "production", "--yes");

        assertEquals(2, code);
        assertNull(driver.properties);
        assertEquals("migace-runner.yaml:6: \"pasword\" is no key of a connection. The keys: url, user, schema, password. "
            + "The file is read as a whole: a mistake in one connection stops every command, also a command for another connection." + NL, errors());
    }

    // M7.19-AC-02
    @Test
    void aCommandThatRunsOrChecksTakesTheSecondsToWaitForARunOfAnotherProcess() {
        assertEquals(2, run("migrate", "--url", "jdbc:scripted:shop", "--wait-for-run", "soon", "--yes"));
        assertEquals("--wait-for-run takes a number of seconds, not \"soon\"." + NL, errors());

        for (String command : Arrays.asList("start", "finish", "migrate", "check")) {
            run(command, "--help");
            assertTrue(printed().contains("--wait-for-run <s>"), command + ": " + printed());
        }
        run("status", "--help");
        assertFalse(printed().substring(printed().lastIndexOf("migace-runner status")).contains("--wait-for-run"), printed());
    }

    // Question 161 (a)
    @Test
    void configNamesTheProgramOfAPasswordCommandAndNotItsArguments() throws Exception {
        write("migace-runner.yaml", "connections:", "  production:", "    url: jdbc:scripted:shop", "    password: { command: [vault, read, \"--token=" + SECRET + "\", secret/bookshop] }");

        assertEquals(0, run("config", "--connection", "production"));

        assertTrue(printed().contains("password    from the command vault, with 3 arguments  (migace-runner.yaml:4)"), printed());
        assertFalse((printed() + errors()).contains(SECRET), printed() + errors());
    }

    // Question 161 (b)
    @Test
    void aPasswordInsideTheAddressOfAnOptionIsTakenWithAWarning() {
        run("migrate", "--url", "jdbc:scripted:shop?password=" + SECRET, "--yes");

        assertEquals("The address of --url holds a password. An argument of a command can be read by other users of this computer while the command runs. "
            + "Take it out of the address and give it another way: a file of connections with password: { file: <path> }, password: { env: <variable> }, "
            + "password: { command: [<program>, <argument>] } or password: ask, or the environment variable MIGACE_PASSWORD." + NL, errors());
    }

    @Test
    void anAddressWithoutAPasswordAndAnAddressOfTheEnvironmentGiveNoSuchWarning() {
        run("migrate", "--url", "jdbc:scripted:shop", "--yes");
        assertEquals("", errors());

        environment.put("MIGACE_URL", "jdbc:scripted:shop?password=" + SECRET);
        run("migrate", "--yes");
        assertFalse(errors().contains("An argument of a command"), errors());
    }

    // M9.6-AC-04
    @Test
    void aPasswordThatCannotBeHadStopsTheRunBeforeAConnectionIsTried() throws Exception {
        Files.delete(folder.resolve("password"));

        int code = run("migrate", "--connection", "production", "--yes");

        assertEquals(1, code);
        assertNull(driver.properties);
        assertEquals("The file " + folder.resolve("password") + ", which holds the password, is not there." + NL, errors());
    }

    // M9.6-AC-05
    @Test
    void configSaysWhereEachValueComesFromAndOfThePasswordOnlyItsSource() throws Exception {
        environment.put("MIGACE_USER", "of_the_environment");
        // The password is not read: its file need not even be there.
        Files.delete(folder.resolve("password"));

        int code = run("config", "--connection", "production", "--schema", "other");

        assertEquals(0, code, errors());
        assertEquals(String.join(NL,
            "file        " + here.resolve("migace-runner.yaml"),
            "connection  production  (the option --connection)",
            "url         jdbc:scripted:shop  (migace-runner.yaml:3)",
            "user        of_the_environment  (the environment variable MIGACE_USER)",
            "schema      other  (the option --schema)",
            "password    from the file " + folder.resolve("password") + "  (migace-runner.yaml:6)",
            ""), printed());
        assertNull(driver.properties);
    }

    // M9.6-AC-05
    @Test
    void configNamesWhatIsNotSetAndWhatAPasswordWithoutASourceMeans() throws Exception {
        Files.delete(here.resolve("migace-runner.yaml"));

        assertEquals(0, run("config", "--url", "jdbc:scripted:shop"), errors());

        assertEquals(String.join(NL,
            "file        none",
            "connection  none",
            "url         jdbc:scripted:shop  (the option --url)",
            "user        not set: the driver takes the user of the system",
            "schema      not set: the schema of the session",
            "password    not set: asked for at the keyboard, where there is one",
            ""), printed());
    }

    // M9.6-AC-01
    @Test
    void initWritesAnExampleWithCommentsThatTheRunnerReads() throws Exception {
        Files.delete(here.resolve("migace-runner.yaml"));

        int code = run("init");

        assertEquals(0, code, errors());
        assertEquals("Wrote " + here.resolve("migace-runner.yaml") + ". Edit it, then try: migace-runner config --connection local" + NL, printed());
        String text = new String(Files.readAllBytes(here.resolve("migace-runner.yaml")), StandardCharsets.UTF_8);
        RunnerFile file = RunnerFile.read("migace-runner.yaml", text);
        assertEquals(Collections.singletonList("local"), file.names());
        assertEquals(SecretSource.Kind.ASK, file.connection("local").password.kind);
        assertTrue(text.startsWith("# The connections of the runner of MIG-Ace."), text);
        assertTrue(text.contains("No password stands in this file"), text);
    }

    // M9.6-AC-01: the examples in the comments are right too
    @Test
    void theExamplesThatInitWritesAsCommentsAreConnectionsThatTheRunnerReads() throws Exception {
        Files.delete(here.resolve("migace-runner.yaml"));
        run("init");
        String text = new String(Files.readAllBytes(here.resolve("migace-runner.yaml")), StandardCharsets.UTF_8);

        // A line of an example starts with "#" and two spaces or more: without the "#" it stands where it belongs. A line of explanation has one space.
        RunnerFile file = RunnerFile.read("migace-runner.yaml", text.replaceAll("(?m)^#(  +\\S)", "$1"));

        assertEquals(Arrays.asList("local", "production", "pipeline", "cloud"), file.names());
        assertEquals(SecretSource.Kind.FILE, file.connection("production").password.kind);
        assertEquals(SecretSource.Kind.ENV, file.connection("pipeline").password.kind);
        assertEquals(SecretSource.Kind.COMMAND, file.connection("cloud").password.kind);
        assertTrue(file.connection("production").url.contains("sslmode=verify-full"), file.connection("production").url);
    }

    // M9.6-AC-01
    @Test
    void initLeavesAFileThatIsThereAsItIs() throws Exception {
        String before = new String(Files.readAllBytes(here.resolve("migace-runner.yaml")), StandardCharsets.UTF_8);

        int code = run("init");

        assertEquals(1, code);
        assertEquals(here.resolve("migace-runner.yaml") + " is there already. Nothing was written." + NL, errors());
        assertEquals(before, new String(Files.readAllBytes(here.resolve("migace-runner.yaml")), StandardCharsets.UTF_8));
    }

    // M9.6-AC-11
    @Test
    void anUnknownCommandIsAWrongCallThatNamesTheCommands() {
        assertEquals(2, run("upgrade", "--connection", "production"));

        assertTrue(errors().startsWith("\"upgrade\" is no command of the runner. The commands: init, config, status, start, finish, migrate, check." + NL), errors());
    }

    // M9.6-AC-11
    @Test
    void helpOfTheRunnerNamesEveryCommandAndHelpOfACommandHasAnExample() {
        assertEquals(0, run("--help"));
        for (String command : Arrays.asList("init", "config", "status", "start", "finish", "migrate", "check")) {
            assertTrue(printed().contains(NL + "  " + command + " "), command + ":\n" + printed());
        }
        assertTrue(printed().contains("Exit code: 0 done, 1 refused or failed, 2 wrong use."), printed());

        out.reset();
        assertEquals(0, run("start", "--help"));
        assertTrue(printed().startsWith("migace-runner start [options] [<script file>]" + NL), printed());
        assertTrue(printed().contains("Example:" + NL + "  migace-runner start --connection production"), printed());
        assertTrue(printed().contains("  --yes "), printed());
        assertNull(driver.properties);
    }

    @Test
    void anOptionThatACommandDoesNotHaveIsAWrongCall() {
        assertEquals(2, run("config", "--yes"));
        assertTrue(errors().startsWith("config has no option --yes." + NL + "migace-runner config [options]"), errors());
    }
    @Test
    void aCallThatIsNotCompleteOrHasTooMuchIsAWrongCallWithTheHelpOfItsCommand() {
        assertEquals(2, run("migrate", "--connection"));
        assertTrue(errors().startsWith("The option --connection needs a value." + NL + "migace-runner migrate [options] [<script file>]"), errors());

        err.reset();
        assertEquals(2, run("migrate", "--connection", "staging", "a.sql", "b.sql"));
        assertTrue(errors().startsWith("migrate takes one script file: \"b.sql\" is one too many." + NL), errors());

        err.reset();
        assertEquals(2, run("config", "a.sql"));
        assertTrue(errors().startsWith("config takes no script file: \"a.sql\" is one too many." + NL + "migace-runner config [options]" + NL), errors());

        err.reset();
        assertEquals(2, run("migrate", "--connection", "staging", "--yes", "none.sql"));
        assertEquals("The script file none.sql is not there." + NL, errors());
        assertNull(driver.properties);
    }

    @Test
    void aRunWithoutADatabaseIsAWrongCallThatNamesTheThreeWays() throws Exception {
        Files.delete(here.resolve("migace-runner.yaml"));

        assertEquals(2, run("migrate", "--yes"));

        assertEquals("No database is named. Give --connection <name>, --url <jdbc url>, or the environment variable MIGACE_URL." + NL, errors());
    }

    // M7.28-AC-09
    @Test
    void decideAgainIsAnOptionOfTheCommandsThatRunTheScriptAndOfNoOther() {
        assertEquals(0, run("migrate", "--connection", "staging", "--yes", "--decide-again"), errors());

        assertEquals(Arrays.asList("select set_config('migace.decide_again', 'yes', false)", "select set_config('migace.parameters', 'decide_again', false)", "select 1"), driver.database.sent);
        for (String command : new String[] {"migrate", "start", "finish"}) {
            out.reset();
            assertEquals(0, run(command, "--help"), errors());
            assertTrue(printed().contains("--decide-again"), command + ": " + printed());
            assertTrue(printed().contains("asks the conditions of the parts that a run of this script left out once more"), command + ": " + printed());
        }
        for (String command : new String[] {"status", "check", "config"}) {
            out.reset();
            assertEquals(0, run(command, "--help"), errors());
            assertFalse(printed().contains("--decide-again"), command);
        }
    }

    // M7.28-AC-08
    @Test
    void statusNamesAPartThatARunOfThisScriptLeftOutWithTheDayOfTheDecisionAndCountsItAsDone() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("fingerprint|" + NEW, "run|done"));
        ScriptedDatabase.Answer decided = new ScriptedDatabase.Answer();
        decided.notices.addAll(Arrays.asList("A dry run: it says what a run of this script would do here, and changes nothing.",
            "20261201-0900-book-copies, part add-copies: already done",
            "20261201-0900-book-copies, part copy-old: left out by its condition, decided on 2026-12-30",
            "Dry run: nothing is left to run. Nothing was changed."));
        driver.database.answersTo.put(OF_THE_SCRIPT, decided);

        assertEquals(0, run("status", "--connection", "staging"), errors());

        assertTrue(printed().endsWith("The script migration-script-pg.sql is 1.5.0 (" + NEW + ")." + NL
            + "Nothing is left to run." + NL
            + "Left out by its condition, and not asked again by this script:" + NL
            + "  20261201-0900-book-copies, part copy-old, decided on 2026-12-30" + NL
            + "To ask again: migace-runner migrate --decide-again." + NL), printed());

        out.reset();
        assertEquals(0, run("status", "--connection", "staging", "--output", "json"), errors());
        assertEquals("[{\"phase\": \"all\", \"snippet\": \"20261201-0900-book-copies\", \"part\": \"add-copies\", \"state\": \"done\"}, "
            + "{\"phase\": \"all\", \"snippet\": \"20261201-0900-book-copies\", \"part\": \"copy-old\", \"state\": \"left out\", \"decided\": \"2026-12-30\"}]",
            Status.json(Json.at(Json.read(printed()), "parts")));
    }

    // M7.28-AC-08
    @Test
    void aPartThatWasLeftOutByADecisionIsReadFromTheDryRunWithItsPhaseAndItsDay() {
        List<String[]> parts = Status.partsOf(Arrays.asList(
            "20261201-0900-book-copies, part copy-old: left out by its condition, decided on 2026-12-30 (phase finish)",
            "20261201-0900-book-copies, part other: left out by its condition, decided on 2026-12-31"));

        assertEquals("finish|20261201-0900-book-copies|copy-old|left out|2026-12-30", String.join("|", parts.get(0)));
        assertEquals("all|20261201-0900-book-copies|other|left out|2026-12-31", String.join("|", parts.get(1)));
    }

    @Test
    void theParametersAndTheSwitchesOfARunArePassedOn() {
        assertEquals(0, run("migrate", "--connection", "staging", "--yes", "--install", "--param", "replace_objects=all", "--param", "note=a=b"), errors());

        assertEquals(Arrays.asList("select set_config('migace.replace_objects', 'all', false)", "select set_config('migace.note', 'a=b', false)", "select set_config('migace.install', 'yes', false)",
            "select set_config('migace.parameters', 'replace_objects,note,install', false)", "select 1"), driver.database.sent);
    }

    @Test
    void aParameterWithoutANameOrAValueIsAWrongCall() {
        assertEquals(2, run("migrate", "--connection", "staging", "--yes", "--param", "novalue"));
        assertEquals("--param takes <name>=<value>, not \"novalue\"." + NL, errors());
        assertNull(driver.properties);
    }

    // M7.6-AC-05: with --always the database is not asked first
    @Test
    void alwaysSendsTheScriptToADatabaseThatHoldsItsFingerprint() throws Exception {
        String fingerprint = "s1:ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12";
        Files.write(here.resolve("migration-script-pg.sql"), "-- @migace script format=3\n-- @migace stored-fingerprint select 'stored'\nselect 1\n;\n".getBytes(StandardCharsets.UTF_8));
        write("migration-script-pg.json", "{", "  \"fingerprint\": \"" + fingerprint + "\",", "  \"script\": \"migration-script-pg.sql\",", "  \"ledger-prefix\": \"mig_\",", "  \"format\": 3", "}");

        assertEquals(0, run("migrate", "--connection", "staging", "--yes", "--always"), errors());

        assertEquals(Collections.singletonList("select 1"), driver.database.sent);
    }

    // M9.6-AC-10
    @Test
    void checkIsTheCheckOfAnApplicationAtItsStartAndChangesNothing() throws Exception {
        String fingerprint = "s1:ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12";
        write("migration-script-pg.json", "{", "  \"fingerprint\": \"" + fingerprint + "\",", "  \"script\": \"migration-script-pg.sql\",", "  \"ledger-prefix\": \"mig_\",", "  \"format\": 3", "}");
        ScriptedDatabase.Answer meta = new ScriptedDatabase.Answer();
        meta.rows.add(Arrays.<Object>asList("fingerprint", fingerprint));
        meta.rows.add(Arrays.<Object>asList("run", "done"));
        driver.database.answers.add(meta);

        int code = run("check", "--connection", "production");

        assertEquals(0, code, errors() + printed());
        assertEquals(SECRET, driver.properties.getProperty("password"));
        assertTrue(printed().contains("is up to date: " + fingerprint), printed());
        // Nothing asks before a check, and nothing of the script is sent: the one statement is the question of the check.
        assertEquals(Collections.emptyList(), asked);
        assertEquals(Collections.singletonList("select key, value from \"shop\".\"mig_meta\" where key in ('fingerprint', 'run', 'phase', 'phase-run', 'release', 'migrated-at', 'releases')"), driver.database.sent);
    }

    // M9.6-AC-10
    @Test
    void checkWithoutAFingerprintFileSaysWhichFileItMisses() {
        assertEquals(1, run("check", "--connection", "staging"));

        assertEquals("The fingerprint file " + here.resolve("migration-script-pg.json") + " is not there. mig compile writes it next to the script." + NL, errors());
    }

    @Test
    void theLimitOfAWaitingCheckIsANumberOfSeconds() {
        assertEquals(2, run("check", "--connection", "staging", "--wait", "--wait-timeout", "soon"));

        assertEquals("--wait-timeout takes a number of seconds, not \"soon\"." + NL, errors());
    }

    // M9.6-AC-02: the keyboard is asked once, however often the run connects
    @Test
    void aPasswordFromTheKeyboardIsAskedForOnceAlsoWhereTheRunConnectsAgain() throws Exception {
        write("migace-runner.yaml", "connections:", "  typed:", "    url: jdbc:scripted:shop", "    password: ask", "  silent:", "    url: jdbc:scripted:shop");
        write("migration-script-pg.json", "{", "  \"fingerprint\": \"s1:ab\",", "  \"script\": \"migration-script-pg.sql\",", "  \"ledger-prefix\": \"mig_\",", "  \"format\": 3", "}");
        driver.refuse = true;
        int[] typed = new int[1];
        Main.pause = millis -> { };
        long[] now = new long[1];
        Main.clock = () -> now[0] += 2000;
        for (String connection : Arrays.asList("typed", "silent")) {
            typed[0] = 0;
            Main.Host host = new Main.Host(environment, new PrintStream(out, true), new PrintStream(err, true));
            host.here = here;
            host.ofTheUser = folder.resolve("user");
            host.prompt = () -> {
                typed[0]++;
                return SECRET;
            };

            int code = Main.run(new String[] {"check", "--connection", connection, "--wait", "--wait-timeout", "5"}, host);

            assertEquals(1, code);
            assertEquals(1, typed[0], connection);
            assertEquals(SECRET, driver.properties.getProperty("password"));
        }
        Main.pause = Thread::sleep;
        Main.clock = System::currentTimeMillis;
        // The driver of the test repeats the password in its message: the run prints stars in its place.
        assertFalse((printed() + errors()).contains(SECRET), printed() + errors());
        assertTrue(printed().contains("password=***"), printed());
    }

    @Test
    void theHelpOfACommandWithoutAScriptNamesNone() {
        assertEquals(0, run("init", "--help"));
        assertTrue(printed().startsWith("migace-runner init [options]" + NL), printed());
        assertFalse(printed().contains("script file"), printed());
        assertFalse(printed().contains("--connection"), printed());
        assertTrue(printed().contains("Example:" + NL + "  migace-runner init" + NL), printed());

        out.reset();
        assertEquals(0, run("config", "--help"));
        assertTrue(printed().contains("Example:" + NL + "  migace-runner config --connection production" + NL), printed());

        out.reset();
        assertEquals(0, run("check", "--help"));
        assertTrue(printed().contains("  --wait-timeout <s>"), printed());
        assertTrue(printed().contains("  Without a script file it is migration-script-pg.sql of this folder." + NL), printed());
    }

    @Test
    void configNamesThePasswordOfTheEnvironmentOnce() throws Exception {
        environment.put("MIGACE_PASSWORD", SECRET);

        assertEquals(0, run("config", "--connection", "staging"), errors());

        assertTrue(printed().endsWith("password    from the environment variable MIGACE_PASSWORD" + NL), printed());
        assertFalse(printed().contains(SECRET));
    }

    @Test
    void initSaysWhenItCannotWrite() throws Exception {
        Main.Host host = new Main.Host(environment, new PrintStream(out, true), new PrintStream(err, true));
        host.here = folder.resolve("no-such-folder");

        assertEquals(1, Main.run(new String[] {"init"}, host));

        assertTrue(errors().startsWith(folder.resolve("no-such-folder").resolve("migace-runner.yaml") + " cannot be written: "), errors());
    }

    @Test
    void aWordWithADotOrASlashIsAScriptOfTheCallAsItEverWas() {
        assertTrue(Commands.isOne("migrate"));
        assertTrue(Commands.isOne("upgrade"));
        assertTrue(Commands.isOne("--help"));
        assertFalse(Commands.isOne("--url"));
        assertFalse(Commands.isOne("script.sql"));
        assertFalse(Commands.isOne("build/script"));
        assertFalse(Commands.isOne("build\\script"));
    }

    // M9.6-AC-09
    @Test
    void onlyAYesAtTheKeyboardIsAYes() {
        for (String yes : Arrays.asList("y", "Y", "yes", "YES", " yes ")) {
            assertTrue(Main.saysYes(yes), yes);
        }
        for (String no : Arrays.asList("", "n", "no", "yess", "j", "ok")) {
            assertFalse(Main.saysYes(no), no);
        }
        // The end of the input, such as Ctrl-D, is no yes.
        assertFalse(Main.saysYes(null));
    }
    private static final String OLD = "s1:cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34";
    private static final String NEW = "s1:ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12";
    /** The one statement of the script of these tests. The database answers it with the lines of a dry run. */
    private static final String OF_THE_SCRIPT = "select 1";

    /** The file that a build writes next to a script: its fingerprint file, with the names of two releases. */
    private void builtFiles() throws IOException {
        write("migration-script-pg.json", "{", "  \"fingerprint\": \"" + NEW + "\",", "  \"release\": \"1.5.0\",", "  \"script\": \"migration-script-pg.sql\",", "  \"ledger-prefix\": \"mig_\",",
            "  \"compatible\": [", "    { \"release\": \"1.4.0\", \"fingerprint\": \"" + OLD + "\" }", "  ],", "  \"format\": 3", "}");
    }

    /**
     * What the script says in a dry run, for parts given as phase|snippet|part|state: one line each, as the script
     * writes it, with the phase behind it in a script with phases, and lines about other things around them.
     */
    private static ScriptedDatabase.Answer said(String... parts) {
        ScriptedDatabase.Answer answer = new ScriptedDatabase.Answer();
        answer.notices.add("A dry run: it says what a run of this script would do here, and changes nothing.");
        for (String each : parts) {
            String[] part = each.split("\\|");
            String what = part[3].equals("done") ? "already done" : part[3].equals("retired") ? "retired, never runs: no longer wanted"
                : part[3].equals("failed") ? "would run again: it failed at its last try" : part[3].equals("left out") ? "would be left out as the database is now, because this is not true: column book.old exists"
                : part[3].equals("tried") ? "would be tried: a part before it has not run, so its condition is asked when it runs" : "would run";
            answer.notices.add(part[1] + ", part " + part[2] + ": " + what + (part[0].equals("all") ? "" : " (phase " + part[0] + ")"));
        }
        // Lines that are about no part and no object that would change.
        answer.notices.add("Left alone, not installed by MIG-Ace: view v_of_an_administrator");
        answer.notices.add("Dry run: nothing is left to run. Nothing was changed.");
        return answer;
    }

    private static ScriptedDatabase.Answer rows(String... rows) {
        ScriptedDatabase.Answer answer = new ScriptedDatabase.Answer();
        for (String row : rows) {
            answer.rows.add(Arrays.<Object>asList((Object[]) row.split("\\|")));
        }
        return answer;
    }

    // M9.6-AC-08
    @Test
    void statusSaysWhatTheDatabaseIsAtAndWhatTheScriptWouldRunInEachPhase() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|done", "phase|finished " + OLD, "phase-run|done"));
        driver.database.answersTo.put(OF_THE_SCRIPT, said("start|20261101-0900-book-language|add-language|done", "start|20261201-0900-book-copies|add-copies|to run",
            "start|20261201-0900-book-copies|fill-copies|tried", "finish|20261201-0900-book-copies|drop-old|to run", "finish|20261201-0900-book-copies|not-now|left out"));

        int code = run("status", "--connection", "production");

        assertEquals(0, code, errors());
        assertEquals(String.join(NL,
            "The database of the connection \"production\": jdbc:scripted:shop, the schema shop.",
            "It is finished at 1.4.0 (" + OLD + ").",
            "The script migration-script-pg.sql is 1.5.0 (" + NEW + ").",
            "The phase start has 2 parts to run:",
            "  20261201-0900-book-copies, part add-copies",
            "  20261201-0900-book-copies, part fill-copies",
            "The phase finish has 1 part to run:",
            "  20261201-0900-book-copies, part drop-old",
            ""), printed());
        // M7.21-AC-29: nothing but the question of the check and the script as a dry run was sent, and nobody was asked.
        assertEquals(Arrays.asList("select key, value from \"shop\".\"mig_meta\" where key in ('fingerprint', 'run', 'phase', 'phase-run', 'release', 'migrated-at', 'releases')",
            "select set_config('migace.schema', 'shop', false)", "select set_config('migace.dry_run', 'yes', false)", "select set_config('migace.parameters', 'schema,dry_run', false)", OF_THE_SCRIPT),
            driver.database.sent);
        assertEquals(Collections.emptyList(), asked);
        assertEquals(SECRET, driver.properties.getProperty("password"));
        assertFalse((printed() + errors()).contains(SECRET));
    }

    // M9.6-AC-08
    @Test
    void statusOfADatabaseThatIsAtTheStateOfTheScriptSaysThatNothingIsLeft() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("fingerprint|" + NEW, "run|done", "phase|finished " + NEW, "phase-run|done"));
        driver.database.answersTo.put(OF_THE_SCRIPT, said("start|a|p|done", "finish|a|q|done", "start|b|r|retired"));

        assertEquals(0, run("status", "--connection", "staging"), errors());

        assertEquals(String.join(NL,
            "The database of the connection \"staging\": jdbc:scripted:staging, the schema of the session.",
            "It is finished at 1.5.0 (" + NEW + ").",
            "The script migration-script-pg.sql is 1.5.0 (" + NEW + ").",
            "Nothing is left to run.",
            ""), printed());
    }

    // M9.6-AC-08
    @Test
    void statusNamesAnUpgradeThatIsStartedOrFinishingAndARunThatFailedWithItsPart() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|done", "phase|started " + NEW, "phase-run|failed: 20261201-0900-book-copies, part fill-copies"));
        driver.database.answersTo.put(OF_THE_SCRIPT, said("start|20261201-0900-book-copies|add-copies|done", "start|20261201-0900-book-copies|fill-copies|failed", "finish|20261201-0900-book-copies|drop-old|to run"));

        assertEquals(0, run("status", "--connection", "staging"), errors());

        assertEquals(String.join(NL,
            "The database of the connection \"staging\": jdbc:scripted:staging, the schema of the session.",
            "An upgrade to 1.5.0 (" + NEW + ") is started and not finished.",
            "The last run of a phase failed: 20261201-0900-book-copies, part fill-copies.",
            "The script migration-script-pg.sql is 1.5.0 (" + NEW + ").",
            "The phase start has 1 part to run:",
            "  20261201-0900-book-copies, part fill-copies (failed at its last try)",
            "The phase finish has 1 part to run:",
            "  20261201-0900-book-copies, part drop-old",
            ""), printed());

        out.reset();
        driver.database.sent.clear();
        driver.database.answers.clear();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|running", "phase|finishing " + NEW, "phase-run|running"));
        driver.database.answersTo.put(OF_THE_SCRIPT, said("start|a|p|done", "finish|a|q|to run"));
        assertEquals(0, run("status", "--connection", "staging"), errors());
        assertTrue(printed().contains(NL + "An upgrade to 1.5.0 (" + NEW + ") is finishing: its phase finish has begun and not ended." + NL
            + "A run of a phase is going on now." + NL), printed());
        assertTrue(printed().contains(NL + "The phase start has nothing to run." + NL + "The phase finish has 1 part to run:" + NL), printed());

        // M7.19-AC-06: the lock says whether a run is going on. A mark without the lock is of a run that ended without a word.
        out.reset();
        driver.database.sent.clear();
        driver.database.lockAsked.clear();
        driver.database.answers.clear();
        driver.database.runsGoingOn.add(false);
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|running", "phase|finishing " + NEW, "phase-run|running: 20261201-0900-book-copies, part drop-old"));
        driver.database.answersTo.put(OF_THE_SCRIPT, said("start|a|p|done", "finish|a|q|to run"));
        assertEquals(0, run("status", "--connection", "staging"), errors());
        assertTrue(printed().contains(NL + "The last run of a phase ended without a word: 20261201-0900-book-copies, part drop-old. "
            + "Its session was lost, or its process was stopped. The next run goes on there." + NL), printed());

        // M7.19-AC-10
        out.reset();
        driver.database.sent.clear();
        driver.database.answers.clear();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|done", "phase|started " + NEW, "phase-run|no lock: 20261201-0900-book-copies, part fill-copies"));
        driver.database.answersTo.put(OF_THE_SCRIPT, said("start|a|p|to run"));
        assertEquals(0, run("status", "--connection", "staging"), errors());
        assertTrue(printed().contains(NL + "The last run of a phase gave up at a lock: 20261201-0900-book-copies, part fill-copies. "
            + "Nothing is wrong with the database: the next run goes on there." + NL), printed());

        // M7.22-AC-04
        out.reset();
        driver.database.sent.clear();
        driver.database.answers.clear();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|done", "phase|started " + NEW, "phase-run|no session: 20261201-0900-book-copies, part fill-copies"));
        driver.database.answersTo.put(OF_THE_SCRIPT, said("start|a|p|to run"));
        assertEquals(0, run("status", "--connection", "staging"), errors());
        assertTrue(printed().contains(NL + "The last run of a phase did not reach its own session on the primary: 20261201-0900-book-copies, part fill-copies. "
            + "Nothing is wrong with the database: the next run goes on there, on a connection to the server itself." + NL), printed());
    }

    // M9.6-AC-08
    @Test
    void statusOfAScriptWithoutPhasesNamesThePartsOfAFullRunAndTheStateOfTheLastRun() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|failed: 20261201-0900-book-copies, part fill-copies"));
        driver.database.answersTo.put(OF_THE_SCRIPT, said("all|20261201-0900-book-copies|add-copies|done", "all|20261201-0900-book-copies|fill-copies|failed"));

        assertEquals(0, run("status", "--connection", "staging"), errors());

        assertEquals(String.join(NL,
            "The database of the connection \"staging\": jdbc:scripted:staging, the schema of the session.",
            "It is at 1.4.0 (" + OLD + ").",
            "The last run failed: 20261201-0900-book-copies, part fill-copies.",
            "The script migration-script-pg.sql is 1.5.0 (" + NEW + ").",
            "A full run has 1 part to run:",
            "  20261201-0900-book-copies, part fill-copies (failed at its last try)",
            ""), printed());
    }

    // M9.6-AC-08
    @Test
    void statusOfADatabaseWithoutALedgerSaysSoAndStillNamesWhatWouldRun() throws Exception {
        builtFiles();
        driver.database.ledger = "empty";
        driver.database.answersTo.put(OF_THE_SCRIPT, said("all|a|p|to run", "all|a|q|to run"));

        assertEquals(0, run("status", "--connection", "staging"), errors());

        // An install builds the schema as the script has it and records every part as included: no part runs, so none is listed or asked for.
        assertEquals(String.join(NL,
            "The database of the connection \"staging\": jdbc:scripted:staging, the schema of the session.",
            "It is empty: it has no table and no ledger of MIG-Ace. A run installs the schema only when it is allowed to: migace-runner migrate --install.",
            "The script migration-script-pg.sql is 1.5.0 (" + NEW + ").",
            "An install builds the schema of this script. No part runs then: each is recorded as included.",
            ""), printed());
        assertEquals(Collections.emptyList(), driver.database.sent);

        out.reset();
        driver.database.ledger = "no ledger";
        assertEquals(0, run("status", "--connection", "staging"), errors());
        // Tables of somebody else: the script refuses such a schema and changes nothing there, so no part is one to run.
        assertTrue(printed().endsWith("It has no ledger of MIG-Ace: no script of MIG-Ace has run in this schema." + NL
            + "The script migration-script-pg.sql is 1.5.0 (" + NEW + ")." + NL
            + "It does not run here: a schema with objects and no ledger is not one of MIG-Ace, and a run changes nothing in it." + NL), printed());
        assertEquals(Collections.emptyList(), driver.database.sent);
    }

    // M9.6-AC-08
    @Test
    void statusOfADatabaseWhoseLedgerTheUserMayNotReadFails() throws Exception {
        builtFiles();
        driver.database.ledger = "no select";

        assertEquals(1, run("status", "--connection", "staging"));

        assertEquals("The state of the database cannot be read: the user of the connection has no select on the table mig_meta." + NL, errors());

        err.reset();
        driver.database.ledger = "no usage";
        assertEquals(1, run("status", "--connection", "staging"));
        assertEquals("The state of the database cannot be read: the user of the connection has no usage on the schema." + NL, errors());
    }

    // M7.21-AC-29
    @Test
    void statusOfADatabaseOnWhichARunOfTheScriptWouldStopSaysSoWithTheWordsOfTheScript() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|done"));
        ScriptedDatabase.Answer stops = new ScriptedDatabase.Answer();
        stops.errorCode = "P0001";
        stops.errorMessage = "The ledger of this database has the format 9. This script knows the format 4 and changes nothing. Use the script of a newer version.";
        driver.database.answersTo.put(OF_THE_SCRIPT, stops);

        // M7.40-AC-11: the command ends as the run would, with the code of a run that stopped, so that who looks before an upgrade,
        // a person or a script, learns it from the answer of the command too.
        assertEquals(1, run("status", "--connection", "staging"), errors());

        assertTrue(printed().endsWith("The script migration-script-pg.sql is 1.5.0 (" + NEW + ")." + NL
            + "A run of it would stop here, and so does its dry run: " + stops.errorMessage + NL), printed());

        out.reset();
        assertEquals(1, run("status", "--connection", "staging", "--output", "json"), errors());
        assertEquals(stops.errorMessage, Json.at(Json.read(printed()), "stops"));
        assertNull(Json.at(Json.read(printed()), "parts"));
    }

    /** What the script says in a dry run in which no part would run, with lines about the objects of schema/ before its last line. */
    private static ScriptedDatabase.Answer saidOfObjects(String... objects) {
        ScriptedDatabase.Answer answer = new ScriptedDatabase.Answer();
        answer.notices.add("A dry run: it says what a run of this script would do here, and changes nothing.");
        answer.notices.add("20261201-0900-book-copies, part add-copies: already done");
        answer.notices.addAll(Arrays.asList(objects));
        if (objects.length > 0) {
            answer.notices.add("Views, functions, procedures and triggers: 1 would be created, 0 replaced, 1 dropped, 4 left alone.");
        }
        answer.notices.add("Dry run: no part would run. Nothing was changed.");
        return answer;
    }

    // M7.28-AC-03: a runner that was killed behind the last part left the triggers of schema/ and the fingerprint undone.
    @Test
    void statusOfADatabaseOnWhichOnlyAnObjectIsLeftNamesItAndDoesNotSayThatNothingIsLeft() throws Exception {
        builtFiles();
        // The run was at the objects of schema/ when its process was stopped: its mark stands, and nobody holds its lock.
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|running: objects, part trigger trg_order_item_total on order_item"));
        driver.database.runsGoingOn.add(false);
        driver.database.answersTo.put(OF_THE_SCRIPT, saidOfObjects("trigger trg_order_item_total on order_item: would be created", "view v_old_stock: would be dropped"));

        assertEquals(0, run("status", "--connection", "staging"), errors());

        assertTrue(printed().endsWith("The script migration-script-pg.sql is 1.5.0 (" + NEW + ")." + NL
            + "No part is left to run. A run would still change 2 views, functions, procedures or triggers, and store the fingerprint of the script:" + NL
            + "  trigger trg_order_item_total on order_item: would be created" + NL
            + "  view v_old_stock: would be dropped" + NL), printed());

        out.reset();
        assertEquals(0, run("status", "--connection", "staging", "--output", "json"), errors());
        assertEquals("[{\"kind\": \"trigger\", \"name\": \"trg_order_item_total on order_item\", \"would\": \"be created\"}, {\"kind\": \"view\", \"name\": \"v_old_stock\", \"would\": \"be dropped\"}]",
            Status.json(Json.at(Json.read(printed()), "objects")));
        assertEquals(Boolean.TRUE, Json.at(Json.read(printed()), "fingerprint-to-store"));
    }

    // M7.28-AC-03
    @Test
    void statusOfADatabaseOnWhichOnlyTheFingerprintIsLeftSaysSoAndNothingIsLeftOnlyWhereTheDatabaseHoldsTheFingerprintOfTheScript() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|done"));
        driver.database.answersTo.put(OF_THE_SCRIPT, saidOfObjects());

        assertEquals(0, run("status", "--connection", "staging"), errors());

        assertTrue(printed().endsWith("The script migration-script-pg.sql is 1.5.0 (" + NEW + ")." + NL
            + "No part is left to run, and no view, function, procedure or trigger would change. A run would still store the fingerprint of the script: "
            + "until then the database is not at 1.5.0 (" + NEW + "), and an application of that release does not start." + NL), printed());

        out.reset();
        driver.database.sent.clear();
        driver.database.answers.clear();
        driver.database.answers.add(rows("fingerprint|" + NEW, "run|done"));
        assertEquals(0, run("status", "--connection", "staging"), errors());
        assertTrue(printed().endsWith("The script migration-script-pg.sql is 1.5.0 (" + NEW + ")." + NL + "Nothing is left to run." + NL), printed());

        // A database with phases holds the fingerprint of the new release from the mark of its phase finish on: it is at the release only when it is finished there.
        for (String[] state : new String[][] {{"finishing " + NEW, "true"}, {"finished " + NEW, "false"}}) {
            out.reset();
            driver.database.sent.clear();
            driver.database.answers.clear();
            driver.database.answers.add(rows("fingerprint|" + NEW, "run|done", "phase|" + state[0], "phase-run|done"));
            assertEquals(0, run("status", "--connection", "staging", "--output", "json"), errors());
            assertEquals(Boolean.valueOf(state[1]), Json.at(Json.read(printed()), "fingerprint-to-store"), state[0]);
        }
    }

    // M7.28-AC-03
    @Test
    void statusNamesTheObjectsThatWouldChangeBehindThePartsThatAreLeft() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|done"));
        ScriptedDatabase.Answer both = said("all|20261201-0900-book-copies|add-copies|to run");
        both.notices.add(both.notices.size() - 1, "view v_book_stock: would be replaced");
        driver.database.answersTo.put(OF_THE_SCRIPT, both);

        assertEquals(0, run("status", "--connection", "staging"), errors());

        assertTrue(printed().endsWith("A full run has 1 part to run:" + NL + "  20261201-0900-book-copies, part add-copies" + NL
            + "It would also change 1 view, function, procedure or trigger:" + NL + "  view v_book_stock: would be replaced" + NL), printed());
    }

    private static final String WOULD_NOT_COME_BACK = " It is not in schema/ and would not come back; a run keeps in the log what brings it back.";

    // M7.28-AC-04
    @Test
    void statusNamesWhatARunWouldTakeAwayAndNotBringBackWithThePartThatWouldDoIt() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|done"));
        ScriptedDatabase.Answer taken = said("all|20261201-0900-book-copies|add-copies|to run");
        taken.notices.addAll(taken.notices.size() - 1, Arrays.asList(
            "20261201-0900-book-copies, part add-copies: would take away the view v_report, which uses a column that this part changes." + WOULD_NOT_COME_BACK,
            "20261201-0900-book-copies, part add-copies: would take away the function report_total(), which uses a column that this part changes." + WOULD_NOT_COME_BACK,
            "view v_book_stock: would be replaced",
            "view v_book_stock: would take away the view v_stock_of_a_report, which is built on the view v_book_stock, which would change." + WOULD_NOT_COME_BACK,
            "Would be taken away, not of schema/: 3. This is as the database is now: a view that is made before the run is not in this list."));
        driver.database.answersTo.put(OF_THE_SCRIPT, taken);

        assertEquals(0, run("status", "--connection", "staging"), errors());

        assertTrue(printed().endsWith("It would also change 1 view, function, procedure or trigger:" + NL + "  view v_book_stock: would be replaced" + NL
            + "A run would take away 3 views, functions or procedures that are not of schema/, and would not bring them back:" + NL
            + "  view v_report (20261201-0900-book-copies, part add-copies: uses a column that this part changes)" + NL
            + "  function report_total() (20261201-0900-book-copies, part add-copies: uses a column that this part changes)" + NL
            + "  view v_stock_of_a_report (view v_book_stock: is built on the view v_book_stock, which would change)" + NL
            + "This is as the database is now. The run keeps in its log what brings each back." + NL), printed());

        out.reset();
        assertEquals(0, run("status", "--connection", "staging", "--output", "json"), errors());
        assertEquals("[{\"kind\": \"view\", \"name\": \"v_report\", \"by\": \"20261201-0900-book-copies, part add-copies\", \"because\": \"uses a column that this part changes\"}, "
            + "{\"kind\": \"function\", \"name\": \"report_total()\", \"by\": \"20261201-0900-book-copies, part add-copies\", \"because\": \"uses a column that this part changes\"}, "
            + "{\"kind\": \"view\", \"name\": \"v_stock_of_a_report\", \"by\": \"view v_book_stock\", \"because\": \"is built on the view v_book_stock, which would change\"}]",
            Status.json(Json.at(Json.read(printed()), "taken-away")));
        assertEquals("[]", Status.json(Json.at(Json.read(printed()), "would-stop")));
    }

    // M7.28-AC-04
    @Test
    void statusSaysWhereARunWouldStopAtAMaterializedViewAndNamesOneViewInTheSingular() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|done"));
        String stop = "20261201-0900-book-copies, part add-copies: would stop: the materialized view m_stock uses a table that this part drops. "
            + "It holds data and is not dropped by a run; change it with a snippet first.";
        ScriptedDatabase.Answer taken = said("all|20261201-0900-book-copies|add-copies|to run", "all|20261201-0900-book-copies|drop-old|to run");
        taken.notices.addAll(taken.notices.size() - 1, Arrays.asList(stop,
            "20261201-0900-book-copies, part drop-old: would take away the view v_report, which uses a table that this part drops." + WOULD_NOT_COME_BACK));
        driver.database.answersTo.put(OF_THE_SCRIPT, taken);

        assertEquals(0, run("status", "--connection", "staging"), errors());

        assertTrue(printed().endsWith("  20261201-0900-book-copies, part drop-old" + NL
            + "A run would stop: " + stop + NL
            + "A run would take away 1 view, function or procedure that is not of schema/, and would not bring it back:" + NL
            + "  view v_report (20261201-0900-book-copies, part drop-old: uses a table that this part drops)" + NL
            + "This is as the database is now. The run keeps in its log what brings each back." + NL), printed());

        out.reset();
        assertEquals(0, run("status", "--connection", "staging", "--output", "json"), errors());
        assertEquals("[\"" + stop + "\"]", Status.json(Json.at(Json.read(printed()), "would-stop")));
    }

    // M7.32-AC-18
    @Test
    void statusSaysWhatARenameWouldNotCarryOverToTheNewColumn() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|done"));
        String lost = "20261201-0900-book-copies, part add-copies: would lose the index ix_of_a_report, which names the column book.copies, and the description of the new column "
            + "does not name it: it would go with the old column in the phase finish, and stock would have none. Name it under new-column, or make it again for stock afterwards.";
        ScriptedDatabase.Answer taken = said("all|20261201-0900-book-copies|add-copies|to run");
        taken.notices.add(taken.notices.size() - 1, lost);
        driver.database.answersTo.put(OF_THE_SCRIPT, taken);

        assertEquals(0, run("status", "--connection", "staging"), errors());

        assertTrue(printed().endsWith("  20261201-0900-book-copies, part add-copies" + NL + "A run would not carry over: " + lost + NL), printed());

        out.reset();
        assertEquals(0, run("status", "--connection", "staging", "--output", "json"), errors());
        assertEquals("[\"" + lost + "\"]", Status.json(Json.at(Json.read(printed()), "would-lose")));
    }

    // M7.28-AC-04
    @Test
    void statusOfADatabaseOnWhichOnlyAViewIsLeftNamesWhatItsReplacementWouldTakeAway() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|done"));
        driver.database.answersTo.put(OF_THE_SCRIPT, saidOfObjects("view v_book_stock: would be replaced",
            "view v_book_stock: would take away the view v_stock_of_a_report, which is built on the view v_book_stock, which would change." + WOULD_NOT_COME_BACK));

        assertEquals(0, run("status", "--connection", "staging"), errors());

        assertTrue(printed().endsWith("  view v_book_stock: would be replaced" + NL
            + "A run would take away 1 view, function or procedure that is not of schema/, and would not bring it back:" + NL
            + "  view v_stock_of_a_report (view v_book_stock: is built on the view v_book_stock, which would change)" + NL
            + "This is as the database is now. The run keeps in its log what brings each back." + NL), printed());
    }

    // M7.31-AC-02
    @Test
    void statusOfADatabaseThatHasBeenFurtherThanTheScriptSaysSoInItsFirstLinesAndEndsWithoutTheParts() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|done"));
        ScriptedDatabase.Answer further = new ScriptedDatabase.Answer();
        further.errorCode = "MA005";
        further.errorMessage = "This database is at release 1.6.0 (" + OLD + "), migrated on 2026-12-30. This script is release 1.5.0 (" + NEW + "), which is older. "
            + "Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.";
        driver.database.answersTo.put(OF_THE_SCRIPT, further);

        assertEquals(0, run("status", "--connection", "staging"), errors());

        assertEquals("The database of the connection \"staging\": jdbc:scripted:staging, the schema of the session." + NL + further.errorMessage + NL, printed());

        out.reset();
        assertEquals(0, run("status", "--connection", "staging", "--output", "json"), errors());
        assertEquals(further.errorMessage, Json.at(Json.read(printed()), "stops"));
        assertEquals(Boolean.TRUE, Json.at(Json.read(printed()), "further"));
        assertNull(Json.at(Json.read(printed()), "parts"));
    }

    // M7.21-AC-29
    @Test
    void theLinesOfADryRunAreReadAsThePartsOfTheScriptWithTheirPhaseAndWhatWouldHappenToEach() {
        List<String[]> parts = Status.partsOf(Arrays.asList(
            "A dry run: it says what a run of this script would do here, and changes nothing.",
            "20261101-0900-book-language, part add-language: already done (phase start)",
            "20261201-0900-book-copies, part add-copies: already done, in another version than this script has (ran v1:a, now v1:b), and not run again. Changed: a (phase start) (phase start)",
            "20261201-0900-book-copies, part fill-copies: would run again: it failed at its last try (phase start)",
            "20261201-0900-book-copies, part trim: would be tried: a part before it has not run, so its condition is asked when it runs (phase start)",
            "20261201-0900-book-copies, part old: would be left out as the database is now, because this is not true: column book.old exists (phase finish)",
            "20261201-0900-book-copies, part drop-old: would run (phase finish)",
            "20261201-0900-book-copies, part gone: retired, never runs: Not wanted, part of: an old plan (phase finish)",
            "20261301-0900-plain, part p: would run",
            "20261301-0900-plain, part q: already done",
            "view v_book_stock: would be replaced",
            "Dry run: the phase start has 2 parts to run, the phase finish 1. Nothing was changed."));

        List<String> read = new ArrayList<>();
        parts.forEach(part -> read.add(String.join("|", part)));
        assertEquals(Arrays.asList(
            "start|20261101-0900-book-language|add-language|done", "start|20261201-0900-book-copies|add-copies|done", "start|20261201-0900-book-copies|fill-copies|failed",
            "start|20261201-0900-book-copies|trim|to run", "finish|20261201-0900-book-copies|old|left out", "finish|20261201-0900-book-copies|drop-old|to run",
            "finish|20261201-0900-book-copies|gone|retired", "all|20261301-0900-plain|p|to run", "all|20261301-0900-plain|q|done"), read);
    }

    // M9.6-AC-08
    @Test
    void statusNeedsTheFingerprintFileAndADatabaseThatAnswers() throws Exception {
        assertEquals(1, run("status", "--connection", "staging"));
        assertEquals("The fingerprint file " + here.resolve("migration-script-pg.json") + " is not there. mig compile writes it next to the script." + NL, errors());

        err.reset();
        builtFiles();
        driver.refuse = true;
        assertEquals(1, run("status", "--connection", "production"));
        assertTrue(errors().startsWith("No connection to the database: Cannot connect to jdbc:scripted:shop with password=***"), errors());
        assertFalse(errors().contains(SECRET));

        err.reset();
        write("migration-script-pg.json", "{ \"format\": 99 }");
        assertEquals(1, run("status", "--connection", "staging"));
        assertEquals("The fingerprint file " + here.resolve("migration-script-pg.json") + " has the format 99. This runner reads the format 3." + NL, errors());
    }

    // M9.6-AC-11
    @Test
    void statusAsJsonIsOneObjectWithTheSameFacts() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|done", "phase|finished " + OLD, "phase-run|done"));
        driver.database.answersTo.put(OF_THE_SCRIPT, said("start|a \"quoted\"|p|done", "finish|a|q|to run"));

        assertEquals(0, run("status", "--connection", "production", "--output", "json"), errors());

        Object read = Json.read(printed());
        assertEquals("production", Json.at(read, "connection"));
        assertEquals("jdbc:scripted:shop", Json.at(read, "url"));
        assertEquals("shop", Json.at(read, "schema"));
        assertEquals("there", Json.at(read, "database", "ledger"));
        assertEquals(OLD, Json.at(read, "database", "fingerprint"));
        assertEquals("1.4.0", Json.at(read, "database", "release"));
        assertEquals("finished " + OLD, Json.at(read, "database", "phase"));
        assertEquals("done", Json.at(read, "database", "run"));
        assertEquals(NEW, Json.at(read, "script", "fingerprint"));
        assertEquals("1.5.0", Json.at(read, "script", "release"));
        assertEquals("migration-script-pg.sql", Json.at(read, "script", "file"));
        java.util.List<?> parts = (java.util.List<?>) Json.at(read, "parts");
        assertEquals(2, parts.size());
        assertEquals("a \"quoted\"", Json.at(parts.get(0), "snippet"));
        assertEquals("to run", Json.at(parts.get(1), "state"));
        assertEquals("finish", Json.at(parts.get(1), "phase"));
        assertEquals(1, printed().trim().split("\n").length);
    }

    // M9.6-AC-11
    @Test
    void anotherOutputThanJsonIsAWrongCall() throws Exception {
        builtFiles();

        assertEquals(2, run("status", "--connection", "staging", "--output", "xml"));

        assertEquals("--output takes json, not \"xml\"." + NL, errors());
        assertNull(driver.properties);
    }
    // M9.6-AC-11
    @Test
    void checkAsJsonIsOneObjectThatSaysWhetherTheDatabaseSuitsTheScript() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("fingerprint|" + NEW, "run|done"));

        assertEquals(0, run("check", "--connection", "staging", "--output", "json"), errors());

        Object suits = Json.read(printed());
        assertEquals(true, Json.at(suits, "suits"));
        assertFalse(driver.database.sent.contains("select 1"), "a check sends nothing of the script");
        assertEquals("The schema of the connection is up to date: " + NEW + ".", Json.at(suits, "message"));

        out.reset();
        driver.database.sent.clear();
        driver.database.answers.clear();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|done"));
        assertEquals(1, run("check", "--connection", "staging", "--output", "json"));
        Object behind = Json.read(printed());
        assertEquals(false, Json.at(behind, "suits"));
        assertTrue(String.valueOf(Json.at(behind, "message")).contains(OLD), printed());
        // Everything is in the object: a program that reads the output finds nothing beside it.
        assertEquals("", errors());
        assertEquals(1, printed().trim().split("\n").length);
    }

    @Test
    void aValueAsJsonKeepsItsSignsAndIsReadBackAsItWas() throws Exception {
        java.util.Map<String, Object> value = new java.util.LinkedHashMap<>();
        value.put("text", "a \"b\" \\ c\nd\te\rf\u0001");
        value.put("none", null);
        value.put("yes", true);
        value.put("list", Arrays.asList("x", null, Collections.emptyList()));

        Object read = Json.read(Status.json(value));

        assertEquals("a \"b\" \\ c\nd\te\rf\u0001", Json.at(read, "text"));
        assertNull(Json.at(read, "none"));
        assertEquals(true, Json.at(read, "yes"));
        assertEquals(Arrays.asList("x", null, Collections.emptyList()), Json.at(read, "list"));
    }

    @Test
    void theStatusFileOfAScriptIsNamedAfterIt() {
    }

    // M9.6-AC-08
    @Test
    void statusOfADatabaseWithoutAFingerprintAndWithARunThatIsGoingOnSaysSo() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("run|running"));
        driver.database.answersTo.put(OF_THE_SCRIPT, said("all|a|p|to run"));

        assertEquals(0, run("status", "--connection", "staging"), errors());

        assertTrue(printed().contains(NL + "It holds no fingerprint: no run has ended there without a failure." + NL + "A run is going on now." + NL), printed());
    }

    // M9.6-AC-08
    @Test
    void statusAsJsonOfADatabaseWithoutALedgerHasNoParts() throws Exception {
        builtFiles();
        driver.database.ledger = "empty";

        assertEquals(0, run("status", "--url", "jdbc:scripted:shop", "--output", "json"), errors());

        Object read = Json.read(printed());
        assertNull(Json.at(read, "connection"));
        assertNull(Json.at(read, "schema"));
        assertEquals("empty", Json.at(read, "database", "ledger"));
        assertNull(Json.at(read, "database", "release"));
        assertNull(Json.at(read, "parts"));
    }

    // M9.6-AC-02
    @Test
    void statusStopsBeforeAConnectionWhenThePasswordCannotBeHad() throws Exception {
        builtFiles();
        Files.delete(folder.resolve("password"));

        assertEquals(1, run("status", "--connection", "production"));

        assertNull(driver.properties);
        assertEquals("The file " + folder.resolve("password") + ", which holds the password, is not there." + NL, errors());
    }
    // M9.6-AC-07
    @Test
    void aCommandOnADatabaseSaysOnceThatItsConnectionMayGoWithoutEncryption() {
        // The tests have no driver for such an address: the command says its note, and then that it found no connection.
        assertEquals(1, run("migrate", "--url", "jdbc:postgresql://db.example.org/bookshop", "--dry-run"));

        assertTrue(errors().startsWith("note: the connection to db.example.org is not sure to be encrypted (no sslmode). Add sslmode=verify-full to the address, "
            + "and the certificate of the server is checked too." + NL + "No connection to the database: "), errors());
        assertEquals(1, errors().split("note: ", -1).length - 1);

        err.reset();
        assertEquals(1, run("migrate", "--url", "jdbc:postgresql://db.example.org/bookshop?sslmode=verify-full", "--dry-run"));
        assertTrue(errors().startsWith("No connection to the database: "), errors());
    }
    // M9.6-AC-13: the developers put the script into the folder of the download
    @Test
    void withoutAScriptInTheFolderOfTheRunTheOneOfTheFolderOfTheDownloadIsTaken() throws Exception {
        Path download = Files.createDirectory(folder.resolve("download"));
        Files.move(here.resolve("migration-script-pg.sql"), download.resolve("migration-script-pg.sql"));
        Main.Host host = new Main.Host(environment, new PrintStream(out, true), new PrintStream(err, true));
        host.here = here;
        host.ofTheUser = folder.resolve("user");
        host.home = download;

        assertEquals(0, Main.run(new String[] {"migrate", "--connection", "staging", "--yes"}, host), errors());

        assertEquals("select 1", driver.database.sent.get(driver.database.sent.size() - 1));

        // The script of the folder of the run comes first.
        Files.write(here.resolve("migration-script-pg.sql"), "-- @migace script format=3\nselect 2\n;\n".getBytes(StandardCharsets.UTF_8));
        assertEquals(0, Main.run(new String[] {"migrate", "--connection", "staging", "--yes"}, host), errors());
        assertEquals("select 2", driver.database.sent.get(driver.database.sent.size() - 1));
    }

    @Test
    void whereNeitherFolderHasAScriptTheMessageNamesBoth() throws Exception {
        Files.delete(here.resolve("migration-script-pg.sql"));
        Main.Host host = new Main.Host(environment, new PrintStream(out, true), new PrintStream(err, true));
        host.here = here;
        host.ofTheUser = folder.resolve("user");
        host.home = folder.resolve("download");

        assertEquals(2, Main.run(new String[] {"status", "--connection", "staging"}, host));

        assertEquals("There is no script: neither the folder of the run nor " + folder.resolve("download") + " has a migration-script-pg.sql. Name the file after the options." + NL, errors());
    }
    // M9.6-AC-08: found with the download on a real server
    @Test
    void statusOfAnUpgradeThatIsStartedSaysThatThePhaseFinishHasToRunAlsoWhereNoPartIsLeft() throws Exception {
        builtFiles();
        driver.database.answers.add(rows("fingerprint|" + OLD, "run|done", "phase|started " + NEW, "phase-run|done"));
        driver.database.answersTo.put(OF_THE_SCRIPT, said("start|a|p|done"));

        assertEquals(0, run("status", "--connection", "staging"), errors());

        assertTrue(printed().endsWith("An upgrade to 1.5.0 (" + NEW + ") is started and not finished." + NL
            + "The script migration-script-pg.sql is 1.5.0 (" + NEW + ")." + NL
            + "No part is left to run. The phase finish has not run yet: it marks the database as finished at this release." + NL), printed());
    }
}
