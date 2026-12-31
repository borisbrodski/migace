package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * Migrating at the start of an application: the script of the build is sent when the database does not hold its
 * fingerprint, and then the schema is verified. The script and its fingerprint file are in
 * src/test/resources/META-INF/migace/, where the build of an application puts them.
 */
class StartMigrationTest {

    private static final String BUILT = MigAceCheckTest.BUILT;
    private static final String SELECT = "select key, value from \"shop\".\"mig_meta\" where key in ('fingerprint', 'run', 'phase', 'phase-run', 'release', 'migrated-at', 'releases')";

    private static ScriptedDatabase.Answer rows(Object... values) {
        ScriptedDatabase.Answer answer = new ScriptedDatabase.Answer();
        for (int index = 0; index + 1 < values.length; index += 2) {
            answer.rows.add(Arrays.asList(values[index], values[index + 1]));
        }
        return answer;
    }

    private static ScriptedDatabase.Answer row(Object value) {
        ScriptedDatabase.Answer answer = new ScriptedDatabase.Answer();
        answer.rows.add(Arrays.asList(value));
        return answer;
    }

    private static ScriptedDatabase answering(ScriptedDatabase.Answer... answers) {
        ScriptedDatabase database = new ScriptedDatabase();
        database.answers.addAll(Arrays.asList(answers));
        return database;
    }

    private static final ScriptedDatabase.Answer ANY = new ScriptedDatabase.Answer();

    /** A connection through a pooler: the driver was told another process than the server names. */
    private static ScriptedDatabase throughAPooler(ScriptedDatabase database) {
        database.told = 1234567;
        ScriptedDatabase.Answer served = new ScriptedDatabase.Answer();
        served.rows.add(java.util.Collections.<Object>singletonList(4711));
        database.answersTo.put("select pg_backend_pid()", served);
        database.autoCommit = true;
        return database;
    }

    // M7.30-AC-03, M7.32-AC-15
    @Test
    void theStartOfAnApplicationDoesNotMigrateThroughAPoolerAndSetsNothingInItsSessions() {
        ScriptedDatabase database = throughAPooler(answering());

        MigrationFailedException failure = org.junit.jupiter.api.Assertions.assertThrows(MigrationFailedException.class,
            () -> MigAce.forSchema(database.connection(), "shop").migrateIfRequired());

        org.junit.jupiter.api.Assertions.assertTrue(failure.throughAPooler(), failure.getMessage());
        org.junit.jupiter.api.Assertions.assertFalse(String.join("\n", database.sent).contains("set_config"), database.sent.toString());
    }

    // M7.30-AC-03
    @Test
    void withTheWordThatThePoolerIsInSessionModeTheStartMigratesThroughIt() {
        ScriptedDatabase database = throughAPooler(answering(ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "done")));

        MigAce.forSchema(database.connection(), "shop").poolerInSessionMode().migrateIfRequired();

        org.junit.jupiter.api.Assertions.assertFalse(database.sent.contains("select pg_backend_pid()"));
        org.junit.jupiter.api.Assertions.assertTrue(String.join("\n", database.sent).contains("set_config('migace.schema', 'shop', false)"), database.sent.toString());
    }

    // Found by the workflow on 24 December 2026: two applications start at the same time. The one that migrated checks the
    // schema in the moment in which the run of the other one, which has nothing to do, is marked as running, and failed its start.
    @Test
    void aRunOfAnotherProcessThatHasNotEndedIsWaitedForAndTheCheckIsMadeAgain() {
        ScriptedDatabase database = answering(ANY, ANY, row(BUILT), ANY,
            rows("fingerprint", BUILT, "run", "running"), rows("fingerprint", BUILT, "run", "running: 20260302-0900-a, part p"), rows("fingerprint", BUILT, "run", "done"));
        // The connection of an application: every statement is a transaction of its own.
        database.autoCommit = true;
        List<Long> pauses = new ArrayList<>();
        long[] now = {0};

        MigAce.forSchema(database.connection(), "shop").waiting(() -> now[0], millis -> { pauses.add(millis); now[0] += millis; }).migrateIfRequired();

        assertEquals(Arrays.asList(100L, 100L), pauses);
        assertEquals(Arrays.asList(SELECT, SELECT, SELECT), database.sent.subList(4, database.sent.size()));
    }

    // M7.19-AC-02
    @Test
    void withALimitTheWaitForARunOfAnotherProcessHasAnEndAndThenTheStartSaysToStartAgainWhenTheMigrationHasFinished() {
        ScriptedDatabase.Answer running = rows("fingerprint", BUILT, "run", "running: 20260302-0900-a, part p");
        ScriptedDatabase database = answering(ANY, ANY, row(BUILT), ANY, running);
        // The connection of an application: every statement is a transaction of its own.
        database.autoCommit = true;
        long[] now = {0};

        SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class,
            () -> MigAce.forSchema(database.connection(), "shop").waitForRun(java.time.Duration.ofSeconds(2)).waiting(() -> now[0], millis -> now[0] += millis).migrateIfRequired());

        assertEquals("A run of the migration script on the schema \"shop\" has not ended after 2 seconds of waiting: 20260302-0900-a, part p. "
            + "Start the application again when the migration has finished.", failure.getMessage());
        // Before the script the lock was free. Then, at 0, 100, … and 1900 ms the run was still there and the start waited; at 2000 ms the time was over.
        assertEquals(1 + 21, database.lockAsked.size());
    }

    // M7.22-AC-07: the data source of the application leads through a pooler, and the migration needs a session of its own.
    @Test
    void withAConnectionOfItsOwnTheMigrationGoesThroughItAndTheCheckThroughTheConnectionOfTheApplication() {
        ScriptedDatabase direct = answering(ANY, ANY, row(BUILT), ANY);
        direct.autoCommit = true;
        ScriptedDatabase application = answering(rows("fingerprint", BUILT, "run", "done"));

        MigAce.forSchema(application.connection(), "shop").migrateThrough(direct.connection()).migrateIfRequired();

        // The lock of a run and everything of the script are asked on the connection of the migration, the check of the schema on the other one.
        assertEquals(1, direct.lockAsked.size());
        assertEquals(4, direct.sent.size());
        assertEquals(0, application.lockAsked.size());
        assertEquals(Arrays.asList(SELECT), application.sent);
        // A connection that the caller gave stays open: it is the caller's.
        assertFalse(direct.closed);
    }

    // M7.22-AC-07
    @Test
    void aDataSourceForTheMigrationGivesAConnectionThatIsClosedAfterTheRun() {
        ScriptedDatabase direct = answering(ANY, ANY, row(BUILT), ANY);
        direct.autoCommit = true;
        ScriptedDatabase application = answering(rows("fingerprint", BUILT, "run", "done"));

        MigAce.forSchema(application.connection(), "shop").migrateThrough(direct.dataSource()).migrateIfRequired();

        assertEquals(4, direct.sent.size());
        assertEquals(Arrays.asList(SELECT), application.sent);
        assertTrue(direct.closed);
    }

    // M7.22-AC-07
    @Test
    void aConnectionForTheMigrationThatCannotBeOpenedIsAFailureOfTheMigrationThatNamesIt() {
        ScriptedDatabase direct = new ScriptedDatabase();
        direct.refusesToConnect = "Connection to db-rw:5432 refused";
        ScriptedDatabase application = answering(rows("fingerprint", BUILT, "run", "done"));

        MigrationFailedException failure = assertThrows(MigrationFailedException.class,
            () -> MigAce.forSchema(application.connection(), "shop").migrateThrough(direct.dataSource()).migrateIfRequired());

        assertEquals("The connection for the migration, which is not the one of the application, cannot be opened: Connection to db-rw:5432 refused", failure.getMessage());
        assertTrue(application.sent.isEmpty());
    }

    // M7.22-AC-05
    @Test
    void theLineOfEveryMinuteSaysWhatTheDatabaseSeesOfTheSessionThatHoldsTheLockAndTheWaitGoesOn() {
        ScriptedDatabase database = answering(ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "running: 20260302-0900-a, part p"));
        database.autoCommit = true;
        database.metaFrom.put(1 + 1300, rows("fingerprint", BUILT, "run", "done"));
        database.holder = " The session that holds the lock (process 4711) has been idle for 5 minutes: the run may be over, and its lock left behind in a pooler, "
            + "which keeps a session open when its client has gone. This wait goes on. Look at that session, and end it if no run belongs to it.";
        long[] now = {0};
        List<String> notices = new ArrayList<>();

        MigAce.forSchema(database.connection(), "shop").onNotice(notices::add).waiting(() -> now[0], millis -> now[0] += millis).migrateIfRequired();

        assertEquals(Arrays.asList(
            "Waiting for the end of a run of the migration script on the schema \"shop\": 20260302-0900-a, part p.",
            "Still waiting for the end of a run of the migration script on the schema \"shop\", for 1 minute: 20260302-0900-a, part p." + database.holder,
            "Still waiting for the end of a run of the migration script on the schema \"shop\", for 2 minutes: 20260302-0900-a, part p." + database.holder),
            notices.subList(notices.size() - 3, notices.size()));
        // Asked once for each of those lines, with the words that the script itself uses when it waits.
        assertEquals(2, database.holderAsked.size());
        assertTrue(database.holderAsked.get(0).contains("from pg_locks l left join pg_stat_activity a on a.pid = l.pid"), database.holderAsked.get(0));
        assertTrue(database.holderAsked.get(0).contains("s.nspname = 'shop'"), database.holderAsked.get(0));
    }

    // M7.22-AC-05: a user who may not read the sessions of others, or a database that does not answer: the line is the one of before.
    @Test
    void whereTheDatabaseDoesNotSayWhoHoldsTheLockTheLineSaysNothingAboutIt() {
        ScriptedDatabase database = answering(ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "running: 20260302-0900-a, part p"));
        database.autoCommit = true;
        database.metaFrom.put(1 + 700, rows("fingerprint", BUILT, "run", "done"));
        database.holderError = "permission denied for view pg_stat_activity";
        long[] now = {0};
        List<String> notices = new ArrayList<>();

        MigAce.forSchema(database.connection(), "shop").onNotice(notices::add).waiting(() -> now[0], millis -> now[0] += millis).migrateIfRequired();

        assertEquals("Still waiting for the end of a run of the migration script on the schema \"shop\", for 1 minute: 20260302-0900-a, part p.", notices.get(notices.size() - 1));
    }

    // M7.19-AC-02: by default a start waits for a run of another instance for as long as it takes.
    @Test
    void withoutALimitAStartWaitsForARunOfAnotherProcessForAsLongAsItTakesAndSaysSoOnceAMinute() {
        ScriptedDatabase database = answering(ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "running: 20260302-0900-a, part p"));
        // The connection of an application: every statement is a transaction of its own.
        database.autoCommit = true;
        database.metaFrom.put(1 + 2500, rows("fingerprint", BUILT, "run", "done"));
        long[] now = {0};
        List<String> notices = new ArrayList<>();

        MigAce.forSchema(database.connection(), "shop").onNotice(notices::add).waiting(() -> now[0], millis -> now[0] += millis).migrateIfRequired();

        // Two and a half thousand questions, a tenth of a second apart: more than four minutes, and a run that held the lock all that time.
        assertEquals(1 + 2500, database.lockAsked.size());
        assertEquals(Arrays.asList(
            "Waiting for the end of a run of the migration script on the schema \"shop\": 20260302-0900-a, part p.",
            "Still waiting for the end of a run of the migration script on the schema \"shop\", for 1 minute: 20260302-0900-a, part p.",
            "Still waiting for the end of a run of the migration script on the schema \"shop\", for 2 minutes: 20260302-0900-a, part p.",
            "Still waiting for the end of a run of the migration script on the schema \"shop\", for 3 minutes: 20260302-0900-a, part p.",
            "Still waiting for the end of a run of the migration script on the schema \"shop\", for 4 minutes: 20260302-0900-a, part p."),
            notices.subList(notices.size() - 5, notices.size()));
    }

    // M7.19-AC-02: a run of another instance holds the lock before it has marked anything. The start waits for it by the
    // lock, with its lines, before it sends the script.
    @Test
    void beforeItSendsTheScriptAStartWaitsForARunThatHoldsTheLockAndNamesWhereThatRunIs() {
        ScriptedDatabase database = answering(ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "done"));
        database.autoCommit = true;
        // The lock is asked for, and where the run is: twice a run holds the lock, the second time between two of its parts.
        database.runsGoingOn.addAll(Arrays.asList(true, true, true, false));
        database.metaFrom.put(1, rows("fingerprint", "s1:" + "0".repeat(64), "run", "running: 20260302-0900-a, part p"));
        database.metaFrom.put(3, rows("fingerprint", BUILT, "run", "done"));
        List<Long> pauses = new ArrayList<>();
        List<String> notices = new ArrayList<>();
        long[] now = {0};

        MigAce.forSchema(database.connection(), "shop").onNotice(notices::add).waiting(() -> now[0], millis -> { pauses.add(millis); now[0] += millis; }).migrateIfRequired();

        assertEquals(Arrays.asList(100L, 100L), pauses);
        assertEquals("Waiting for the end of a run of the migration script on the schema \"shop\": 20260302-0900-a, part p.", notices.get(0));
        // The runner begins its work on the connection after the lock was free: all four questions stand before it.
        List<String> before = database.log.subList(0, database.log.indexOf("autocommit true"));
        assertEquals(4, before.stream().filter("ask for the lock in autocommit true"::equals).count(), database.log.toString());
    }

    // M7.19-AC-02
    @Test
    void theWaitBeforeTheScriptHasTheLimitOfTheCallerToo() {
        ScriptedDatabase database = answering(ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "done"));
        database.autoCommit = true;
        database.runsGoingOn.add(true);
        long[] now = {0};

        SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class,
            () -> MigAce.forSchema(database.connection(), "shop").waitForRun(java.time.Duration.ofSeconds(1)).waiting(() -> now[0], millis -> now[0] += millis).migrateIfRequired());

        assertEquals("A run of the migration script on the schema \"shop\" has not ended after 1 second of waiting. Start the application again when the migration has finished.", failure.getMessage());
        assertEquals(Arrays.asList(), database.sent.stream().filter(sql -> !sql.startsWith("select key, value from")).collect(java.util.stream.Collectors.toList()));
    }

    // M7.19-AC-03: a wait inside a transaction of the caller would hold up the run that is waited for.
    @Test
    void insideATransactionOfTheCallerAStartDoesNotWaitBeforeItSendsTheScript() {
        ScriptedDatabase database = answering(ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "done"));
        database.autoCommit = false;
        database.runsGoingOn.add(true);
        List<Long> pauses = new ArrayList<>();
        long[] now = {0};

        MigAce.forSchema(database.connection(), "shop").waitForRun(java.time.Duration.ofSeconds(1)).waiting(() -> now[0], millis -> { pauses.add(millis); now[0] += millis; }).migrateIfRequired();

        assertEquals(Arrays.asList(), pauses);
        assertEquals(Arrays.asList(), database.lockAsked);
    }

    // M7.19-AC-06
    @Test
    void aMarkOfARunThatDiedIsNotWaitedFor() {
        ScriptedDatabase database = answering(ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "running: 20260302-0900-a, part p"));
        database.runsGoingOn.add(false);
        List<Long> pauses = new ArrayList<>();

        SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class,
            () -> MigAce.forSchema(database.connection(), "shop").waiting(() -> 0, pauses::add).migrateIfRequired());

        assertTrue(failure.getMessage().startsWith("The last run of the migration script on the schema \"shop\" ended without a word: 20260302-0900-a, part p."), failure.getMessage());
        assertEquals(Arrays.asList(), pauses);
    }

    @Test
    void aSchemaThatIsOutOfDateForAnotherReasonIsNotWaitedFor() {
        ScriptedDatabase database = answering(ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "failed: 20260302-0900-a, part p"));
        List<Long> pauses = new ArrayList<>();

        assertThrows(SchemaOutOfDateException.class, () -> MigAce.forSchema(database.connection(), "shop").waiting(() -> 0, pauses::add).migrateIfRequired());

        assertEquals(Arrays.asList(), pauses);
    }

    // M9.2-AC-07
    @Test
    void aDatabaseThatHoldsTheFingerprintOfTheBuildGetsNoStatementOfTheScriptAndIsVerified() {
        ScriptedDatabase database = answering(ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "done"));
        List<String> notices = new ArrayList<>();

        MigAce.forSchema(database.connection(), "shop").onNotice(notices::add).migrateIfRequired();

        assertEquals(Arrays.asList(
            "select set_config('migace.schema', 'shop', false)",
            "select set_config('migace.parameters', 'schema', false)",
            "select 'stored'",
            "select 'cleaned up'",
            SELECT), database.sent);
        assertEquals(Arrays.asList("The database is up to date: " + BUILT + "."), notices);
    }

    // M9.2-AC-07
    @Test
    void aDatabaseWithAnotherFingerprintGetsTheScriptAndIsVerifiedAfterIt() {
        ScriptedDatabase database = answering(ANY, ANY, row(MigAceCheckTest.OTHER), ANY, ANY, ANY, rows("fingerprint", BUILT, "run", "done"));

        MigAce.forSchema(database.connection(), "shop").migrateIfRequired();

        assertEquals(Arrays.asList(
            "select set_config('migace.schema', 'shop', false)",
            "select set_config('migace.parameters', 'schema', false)",
            "select 'stored'",
            "select 1",
            "select 2",
            "select 'cleaned up'",
            SELECT), database.sent);
    }

    // M9.2-AC-07
    @Test
    void aPartThatFailsIsThrownAsTheRunnerThrowsItAndNothingIsVerified() {
        ScriptedDatabase.Answer failing = new ScriptedDatabase.Answer();
        failing.errorCode = "MA001";
        failing.errorMessage = "20260615-0900-order-total-bigint, part widen-total: division by zero";
        ScriptedDatabase database = answering(ANY, ANY, row(null), failing);

        MigrationFailedException failure = assertThrows(MigrationFailedException.class, () -> MigAce.forSchema(database.connection(), "shop").migrateIfRequired());

        assertEquals("20260615-0900-order-total-bigint, part widen-total: division by zero", failure.getMessage());
        assertEquals("select 'cleaned up'", database.sent.get(database.sent.size() - 1));
    }

    private static final String FURTHER = "This database is at release 1.5.0 (" + MigAceCheckTest.OTHER + "), migrated on 2026-12-30. This script is release 1.4.0 (" + BUILT
        + "), which is older. Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.";

    /** A script that ends at once on a database that has been further than it, with the code of that refusal. */
    private static ScriptedDatabase.Answer further() {
        ScriptedDatabase.Answer refusing = new ScriptedDatabase.Answer();
        refusing.errorCode = "MA005";
        refusing.errorMessage = FURTHER;
        return refusing;
    }

    // M7.31-AC-03
    @Test
    void anOlderBuildOnADatabaseThatHasBeenFurtherThrowsWithTheMessageOfItsScriptAndTheApplicationDoesNotStart() {
        // Behind the refusal: the statement that tells the script the error, the last statement of the script, and the check.
        ScriptedDatabase database = answering(ANY, ANY, row(MigAceCheckTest.OTHER), further(), ANY, ANY, rows("fingerprint", MigAceCheckTest.OTHER, "run", "done"));

        MigrationFailedException failure = assertThrows(MigrationFailedException.class, () -> MigAce.forSchema(database.connection(), "shop").migrateIfRequired());

        assertEquals(FURTHER, failure.getMessage());
        assertTrue(failure.databaseHasBeenFurther());
        assertEquals(Arrays.asList("select 1", "select 'cleaned up'", SELECT), Arrays.asList(database.sent.get(3), database.sent.get(5), database.sent.get(6)));
    }

    // M7.31-AC-03, M7.31-AC-04: a rolling upgrade before finish, in which the older version is meant to run
    @Test
    void whereTheDatabaseHasBeenFurtherAndThisBuildStillWorksOnItTheStartChecksAndDoesNotMigrateAndSaysSo() {
        ScriptedDatabase database = answering(ANY, ANY, row(MigAceCheckTest.OTHER), further(), ANY, ANY, rows("fingerprint", BUILT, "phase", "started " + MigAceCheckTest.OTHER));
        List<String> said = new ArrayList<>();

        MigAce.forSchema(database.connection(), "shop").onNotice(said::add).migrateIfRequired();

        assertEquals(Arrays.asList("The migration script of this build did not run, and the schema suits this build as it is. " + FURTHER), said);
        assertEquals(SELECT, database.sent.get(database.sent.size() - 1));
    }

    @Test
    void aFailureOfAnotherKindIsNoDatabaseThatHasBeenFurther() {
        assertFalse(new MigrationFailedException("a part failed", "MA001", false, null).databaseHasBeenFurther());
        assertFalse(new MigrationFailedException("no script", null, true, null).databaseHasBeenFurther());
    }

    // M9.2-AC-07
    @Test
    void aSchemaThatIsNotAtTheStateOfTheBuildAfterTheScriptIsOutOfDate() {
        ScriptedDatabase database = answering(ANY, ANY, row(null), ANY, ANY, ANY, rows("fingerprint", MigAceCheckTest.OTHER, "run", "done"));

        assertThrows(SchemaOutOfDateException.class, () -> MigAce.forSchema(database.connection(), "shop").migrateIfRequired());
    }

    // M9.2-AC-07, M9.2-AC-08
    @Test
    void withoutASchemaTheScriptAndTheCheckUseTheSchemaOfTheConnection() {
        ScriptedDatabase database = answering(row(BUILT), ANY, rows("fingerprint", BUILT, "run", "done"));

        MigAce.forSchema(database.connection()).migrateIfRequired();

        assertEquals(Arrays.asList("select 'stored'", "select 'cleaned up'", "select key, value from \"mig_meta\" where key in ('fingerprint', 'run', 'phase', 'phase-run', 'release', 'migrated-at', 'releases')"), database.sent);
    }

    // M9.2-AC-08
    @Test
    void aConnectionOfADataSourceDoesBothAndIsClosedAlsoAfterAFailure() {
        ScriptedDatabase passing = answering(row(BUILT), ANY, rows("fingerprint", BUILT, "run", "done"));
        MigAce.forSchema(MigAceTest.dataSourceOf(passing)).migrateIfRequired();
        assertTrue(passing.closed);
        assertEquals(3, passing.sent.size());

        ScriptedDatabase failing = answering(ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "failed"));
        assertThrows(SchemaOutOfDateException.class, () -> MigAce.forSchema(MigAceTest.dataSourceOf(failing), "shop").migrateIfRequired());
        assertTrue(failing.closed);
    }

    // M9.2-AC-08
    @Test
    void aConnectionThatIsGivenStaysOpenAndGetsItsAutocommitBack() {
        ScriptedDatabase database = answering(row(BUILT), ANY, rows("fingerprint", BUILT, "run", "done"));
        database.autoCommit = false;

        MigAce.forSchema(database.connection()).migrateIfRequired();

        assertFalse(database.closed);
        assertFalse(database.autoCommit);
    }

    // M9.2-AC-07
    @Test
    void aParameterOfTheRunReachesTheScript() {
        ScriptedDatabase database = answering(ANY, ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "done"));

        MigAce.forSchema(database.connection(), "shop").parameter("lock_timeout", "2s").migrateIfRequired();

        assertEquals(Arrays.asList(
            "select set_config('migace.schema', 'shop', false)",
            "select set_config('migace.lock_timeout', '2s', false)",
            "select set_config('migace.parameters', 'schema,lock_timeout', false)"), database.sent.subList(0, 3));
    }

    // M7.14-AC-11
    @Test
    void anInstallIntoAnEmptyDatabaseIsAllowedByTheCallerAndNotOtherwise() {
        ScriptedDatabase allowed = answering(ANY, ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "done"));
        MigAce.forSchema(allowed.connection(), "shop").installIfEmpty().migrateIfRequired();
        assertEquals(Arrays.asList(
            "select set_config('migace.schema', 'shop', false)",
            "select set_config('migace.install', 'yes', false)",
            "select set_config('migace.parameters', 'schema,install', false)"), allowed.sent.subList(0, 3));

        ScriptedDatabase plain = answering(ANY, ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "done"));
        MigAce.forSchema(plain.connection(), "shop").migrateStart();
        assertEquals(Arrays.asList(
            "select set_config('migace.schema', 'shop', false)",
            "select set_config('migace.phase', 'start', false)",
            "select set_config('migace.parameters', 'schema,phase', false)"), plain.sent.subList(0, 3));
    }

    // M7.28-AC-09: the word of a person. An application at its start never asks a condition again.
    @Test
    void migrateDecidingAgainSendsTheScriptWithTheParameterAlsoToADatabaseThatHoldsItsFingerprintAndMigrateIfRequiredNeverDoes() {
        ScriptedDatabase again = new ScriptedDatabase();
        again.answersTo.put(SELECT, rows("fingerprint", BUILT, "run", "done"));
        MigAce.forSchema(again.connection(), "shop").migrateDecidingAgain();
        assertEquals(Arrays.asList(
            "select set_config('migace.schema', 'shop', false)",
            "select set_config('migace.decide_again', 'yes', false)",
            "select set_config('migace.parameters', 'schema,decide_again', false)"), again.sent.subList(0, 3));
        // Nothing was asked first: the next statement is the script.
        assertFalse(again.sent.get(3).contains("fingerprint"), again.sent.toString());

        ScriptedDatabase plain = answering(ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "done"));
        MigAce.forSchema(plain.connection(), "shop").migrateIfRequired();
        assertFalse(plain.sent.toString().contains("decide_again"), plain.sent.toString());

        // The word holds for one call: the same object migrates plainly afterwards.
        ScriptedDatabase both = new ScriptedDatabase();
        both.answersTo.put(SELECT, rows("fingerprint", BUILT, "run", "done"));
        StartMigration migration = MigAce.forSchema(both.connection(), "shop");
        migration.migrateDecidingAgain();
        int sentByTheFirst = both.sent.size();
        migration.migrateIfRequired();
        assertFalse(both.sent.subList(sentByTheFirst, both.sent.size()).toString().contains("decide_again"), both.sent.toString());
    }

    // M7.8-AC-03
    @Test
    void migrateStartAndMigrateFinishSendTheScriptWithItsPhase() {
        ScriptedDatabase start = answering(ANY, ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "done"));
        MigAce.forSchema(start.connection(), "shop").migrateStart();
        assertEquals(Arrays.asList(
            "select set_config('migace.schema', 'shop', false)",
            "select set_config('migace.phase', 'start', false)",
            "select set_config('migace.parameters', 'schema,phase', false)"), start.sent.subList(0, 3));

        ScriptedDatabase finish = answering(ANY, ANY, row(BUILT), ANY, rows("fingerprint", BUILT, "run", "done"));
        MigAce.forSchema(finish.connection()).migrateFinish();
        assertEquals(Arrays.asList(
            "select set_config('migace.phase', 'finish', false)",
            "select set_config('migace.parameters', 'phase', false)"), finish.sent.subList(0, 2));
    }

    // M7.8-AC-12
    @Test
    void migrateFinishAsksTheVetoBehindTheMarkAndFailsWithItsReasonWhenItRefuses() {
        String script = "-- @migace script format=3\nselect 'the mark'\n;\nselect 'marked now' as migace_guard\n\\gset\n\\if :migace_guard\n\\set migace_veto false\n\\if :migace_veto\nselect 'take the mark back'\n;\n\\endif\n\\endif\n"
            + "select 1\n;\n-- @migace finally\nselect 'cleaned up'\n;\n";
        ScriptedDatabase database = answering(ANY, ANY, ANY, row(Boolean.TRUE));

        MigrationFailedException refused = assertThrows(MigrationFailedException.class, () -> MigAce.forSchema(database.connection())
            .script(script, "migration-script-pg.sql", MigAceCheckTest.FILE).veto(() -> "An older instance is still running.").migrateFinish());

        assertEquals("An older instance is still running.", refused.getMessage());
        assertEquals(Arrays.asList("select set_config('migace.phase', 'finish', false)", "select set_config('migace.parameters', 'phase', false)",
            "select 'the mark'", "select 'marked now' as migace_guard", "select 'take the mark back'", "select 'cleaned up'"), database.sent);
    }

    // M7.8-AC-10: after the phase start the application of this build may start; the check says so.
    @Test
    void migrateStartEndsWithTheCheckWhichPassesOnADatabaseThatIsStartedAtTheFingerprintOfTheBuild() {
        ScriptedDatabase database = answering(ANY, ANY, row(MigAceCheckTest.OTHER), ANY, ANY, ANY,
            rows("fingerprint", MigAceCheckTest.OTHER, "run", "done", "phase", "started " + BUILT, "phase-run", "done"));

        MigAce.forSchema(database.connection()).migrateStart();

        assertEquals("select key, value from \"mig_meta\" where key in ('fingerprint', 'run', 'phase', 'phase-run', 'release', 'migrated-at', 'releases')", database.sent.get(database.sent.size() - 1));
    }

    // M9.2-AC-07
    @Test
    void anotherPlaceOfTheScriptCanBeNamedAndItsFingerprintFileStandsNextToIt() {
        ScriptedDatabase database = answering(row(BUILT), rows("fingerprint", BUILT, "run", "done"));

        MigAce.forSchema(database.connection()).resource(StartMigrationTest.class.getClassLoader(), "migace/checked-script.sql").migrateIfRequired();

        assertEquals(Arrays.asList("select 'stored'", "select key, value from \"mig_meta\" where key in ('fingerprint', 'run', 'phase', 'phase-run', 'release', 'migrated-at', 'releases')"), database.sent);
    }

    // M9.2-AC-07
    @Test
    void aScriptOrAFingerprintFileThatIsNotOnTheClassPathIsNamedAndNothingIsSent() {
        ScriptedDatabase database = new ScriptedDatabase();

        MigrationFailedException noScript = assertThrows(MigrationFailedException.class,
            () -> MigAce.forSchema(database.connection()).resource(StartMigrationTest.class.getClassLoader(), "migace/no-such-script.sql").migrateIfRequired());
        SchemaCheckException noFile = assertThrows(SchemaCheckException.class,
            () -> MigAce.forSchema(database.connection()).resource(StartMigrationTest.class.getClassLoader(), "migace/test-script.sql").migrateIfRequired());

        assertEquals("The migration script migace/no-such-script.sql is not on the class path. The build of the application puts it there, with its fingerprint file.", noScript.getMessage());
        assertEquals("The fingerprint file migace/test-script.json is not on the class path. The build of the application puts it there, next to the migration script.", noFile.getMessage());
        assertEquals(new ArrayList<String>(), database.sent);
    }

    // M7.10-AC-01, found on the first run in a cluster: the Job of the chart migrated, and then failed for marks that a Job does not carry.
    @Test
    void anApplicationInAPodThatMigratesAtItsStartProvesItsMarksAndTheRunnerOfAJobWhichIsNoInstanceOfTheApplicationDoesNot() {
        String script = "-- @migace script format=3\nselect 1\n;\n";
        java.util.Map<String, String> pod = MigAceCheckTest.pod(null, null);

        ScriptedDatabase ofTheApplication = answering(ANY, ANY, rows("fingerprint", BUILT, "run", "done"));
        SchemaCheckException refused = assertThrows(SchemaCheckException.class, () -> MigAce.forSchema(ofTheApplication.connection())
            .script(script, "migration-script-pg.sql", MigAceCheckTest.ROLLING).environment(pod::get).migrateStart());
        assertTrue(refused.getMessage().startsWith("The variable MIGACE_SETUP is not set"), refused.getMessage());

        ScriptedDatabase ofTheJob = answering(ANY, ANY, ANY, rows("fingerprint", BUILT, "run", "done"));
        MigAce.forSchema(ofTheJob.connection()).script(script, "migration-script-pg.sql", MigAceCheckTest.ROLLING).environment(pod::get).asAJob().migrateStart();
        assertEquals(1, ofTheJob.asked.size());
    }
}
