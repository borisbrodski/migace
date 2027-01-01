package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogRecord;
import java.util.logging.Logger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** The check at the start of an application: the fingerprint of its build against the one that the database holds. */
class MigAceCheckTest {

    static final String BUILT = "s1:ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12";
    static final String OTHER = "s1:cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34";
    static final String FILE = "{\n  \"fingerprint\": \"" + BUILT + "\",\n  \"script\": \"migration-script-pg.sql\",\n  \"ledger-prefix\": \"mig_\",\n  \"format\": 3\n}\n";

    /** What the check says where neither the database nor the build says which of them is newer. */
    static final String EITHER = "Which of the two is the newer one, they do not say. "
        + "If this build is newer, run its migration script first. If the database is newer, start the build that it was migrated with, or a later one.";

    /** A database whose meta table holds the given fingerprint and the given state of the last run; nothing for a key leaves its row out. */
    static ScriptedDatabase holding(String fingerprint, String run) {
        ScriptedDatabase database = new ScriptedDatabase();
        ScriptedDatabase.Answer meta = new ScriptedDatabase.Answer();
        if (fingerprint != null) {
            meta.rows.add(Arrays.<Object>asList("fingerprint", fingerprint));
        }
        if (run != null) {
            meta.rows.add(Arrays.<Object>asList("run", run));
        }
        database.answers.add(meta);
        return database;
    }

    static ScriptedDatabase refusing(String code, String message) {
        ScriptedDatabase database = new ScriptedDatabase();
        ScriptedDatabase.Answer refusal = new ScriptedDatabase.Answer();
        refusal.errorCode = code;
        refusal.errorMessage = message;
        database.answers.add(refusal);
        return database;
    }

    // M9.2-AC-01, M9.2-AC-03, M7.9-AC-C1
    @Test
    void aDatabaseThatHoldsTheFingerprintOfTheBuildPassesWithAQuestionToTheCatalogAndOneSelectOnTheMetaTable() {
        ScriptedDatabase database = holding(BUILT, "done");

        MigAceCheck.forSchema(database.connection(), "public").fingerprintFile(FILE).verify();

        assertEquals(Arrays.asList("select case when s.oid is null then 'no ledger' when not has_schema_privilege(s.oid, 'usage') then 'no usage' "
            + "when c.oid is null then case when exists (select 1 from pg_catalog.pg_class k where k.relnamespace = s.oid and k.relkind in ('r', 'p', 'v', 'm', 'S', 'f')) then 'no ledger' else 'empty' end "
            + "when not has_table_privilege(c.oid, 'select') then 'no select' else 'there' end, pg_is_in_recovery() "
            + "from (select 1) one left join pg_catalog.pg_namespace s on s.nspname = 'public' "
            + "left join pg_catalog.pg_class c on c.relnamespace = s.oid and c.relname = 'mig_meta'"), database.asked);
        assertEquals(Arrays.asList("select key, value from \"public\".\"mig_meta\" where key in ('fingerprint', 'run', 'phase', 'phase-run', 'release', 'migrated-at', 'releases')"), database.sent);
        assertEquals(Arrays.asList("ask in autocommit false", "send in autocommit false"), database.log);
    }

    // M9.2-AC-01
    @Test
    void withoutASchemaTheTableIsFoundAsTheConnectionFindsIt() {
        ScriptedDatabase database = holding(BUILT, "done");

        MigAceCheck.forSchema(database.connection()).fingerprintFile(FILE).verify();

        // Without a schema the catalog is asked as the connection finds a table: along its search path.
        assertEquals(Arrays.asList("select case when c.oid is null then case when exists (select 1 from pg_catalog.pg_class k where k.relnamespace = "
            + "(select n.oid from pg_catalog.pg_namespace n where n.nspname = current_schema()) and k.relkind in ('r', 'p', 'v', 'm', 'S', 'f')) then 'no ledger' else 'empty' end "
            + "when not has_table_privilege(c.oid, 'select') then 'no select' else 'there' end, pg_is_in_recovery() "
            + "from (select to_regclass('\"mig_meta\"') as oid) c"), database.asked);
        assertEquals(Arrays.asList("select key, value from \"mig_meta\" where key in ('fingerprint', 'run', 'phase', 'phase-run', 'release', 'migrated-at', 'releases')"), database.sent);
    }

    // M9.2-AC-03
    @Test
    void theSchemaAndThePrefixOfTheLedgerAreNamesOfTheStatementAndNeverPartOfItsText() {
        ScriptedDatabase database = holding(BUILT, "done");

        MigAceCheck.forSchema(database.connection(), "Shop \"A\"").fingerprintFile(FILE.replace("mig_", "shop_ledger_")).verify();

        assertEquals(Arrays.asList("select key, value from \"Shop \"\"A\"\"\".\"shop_ledger_meta\" where key in ('fingerprint', 'run', 'phase', 'phase-run', 'release', 'migrated-at', 'releases')"), database.sent);
        assertTrue(database.asked.get(0).endsWith("s.nspname = 'Shop \"A\"' left join pg_catalog.pg_class c on c.relnamespace = s.oid and c.relname = 'shop_ledger_meta'"), database.asked.get(0));

        // In the question the schema is a text: a quote of a text is doubled. The prefix of the ledger has none.
        ScriptedDatabase quote = holding(BUILT, "done");
        MigAceCheck.forSchema(quote.connection(), "o'shop").fingerprintFile(FILE).verify();
        assertTrue(quote.asked.get(0).contains("s.nspname = 'o''shop' "), quote.asked.get(0));
    }

    // M9.2-AC-01
    @Test
    void anotherFingerprintIsAnOutOfDateSchemaWithBothFingerprintsTheSchemaAndWhatToDo() {
        SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class,
            () -> MigAceCheck.forSchema(holding(OTHER, "done").connection(), "shop").fingerprintFile(FILE).verify());

        assertEquals("The schema \"shop\" is not at the state of this application: the database holds the fingerprint " + OTHER
            + ", and this build has " + BUILT + ". " + EITHER, failure.getMessage());
    }

    /** A database that says which release it is at, as a run writes it since the ledger format 5. */
    private static ScriptedDatabase atRelease(String fingerprint, String release, String olderReleases) {
        ScriptedDatabase database = holding(fingerprint, "done");
        ScriptedDatabase.Answer meta = database.answers.get(0);
        meta.rows.add(Arrays.<Object>asList("release", release));
        meta.rows.add(Arrays.<Object>asList("migrated-at", "2026-12-29T18:04:11Z"));
        if (olderReleases != null) {
            meta.rows.add(Arrays.<Object>asList("releases", olderReleases));
        }
        return database;
    }

    private static String failureOf(ScriptedDatabase database, String file) {
        return assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(file).verify()).getMessage();
    }

    private static final String REPLICA = "This server is a replica: it only reads, and it may be behind its primary. The migration script cannot run here. "
        + "Wait until the replica has caught up, or look at the primary. What the replica holds now: ";

    // M7.31-AC-06
    @Test
    void onAReplicaWhoseDatabaseIsNotAtTheStateOfTheBuildTheMessageSaysBeforeAnythingElseThatTheServerIsAReplicaAndMayBeBehind() {
        ScriptedDatabase database = atRelease(OTHER, "1.4.0", "1.3.0 s1:" + "c".repeat(64));
        database.replica = true;

        String message = failureOf(database, FILE.replace("\"script\"", "\"release\": \"1.5.0\",\n  \"script\""));

        assertEquals(REPLICA + "This database is at release 1.4.0 (" + OTHER + "), migrated on 2026-12-29. This build is release 1.5.0 (" + BUILT + "), which is newer. "
            + "Run the migration script of this build first.", message);
    }

    // M7.31-AC-06
    @Test
    void onAReplicaThatHoldsTheFingerprintOfTheBuildNothingChanges() {
        ScriptedDatabase database = holding(BUILT, "done");
        database.replica = true;

        MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(FILE).verify();
    }

    // M7.31-AC-06
    @Test
    void aReplicaWithoutALedgerMayBeBehindTooAndIsNamedAsOne() {
        ScriptedDatabase database = new ScriptedDatabase();
        database.replica = true;
        database.ledger = "no ledger";

        assertEquals(REPLICA + "The schema \"shop\" has no ledger of MIG-Ace: its table mig_meta is not there. Run the migration script of this build first.", failureOf(database, FILE));
    }

    // M7.31-AC-06: the lock of a run lives on the primary, and a replica cannot be asked for it
    @Test
    void onAReplicaAMarkOfARunCountsAsARunThatIsGoingOnAndTheLockIsNotAskedFor() {
        ScriptedDatabase database = holding(BUILT, "running: 20260302-0900-a, part p");
        database.replica = true;

        String message = failureOf(database, FILE);

        assertEquals(REPLICA + "A run of the migration script on the schema \"shop\" has not ended: 20260302-0900-a, part p. Wait for its end. If it was interrupted, run the migration script of this build again.", message);
        assertTrue(database.lockAsked.isEmpty());
    }

    // M7.24-AC-12
    @Test
    void anOlderBuildOnANewerDatabaseIsToldThatItIsTheOlderOneAndWhichReleaseToStart() {
        String message = failureOf(atRelease(OTHER, "1.5.0", "1.3.0 s1:" + "c".repeat(64) + ", 1.4.0 " + BUILT), FILE);

        assertEquals("This database is at release 1.5.0 (" + OTHER + "), migrated on 2026-12-29. This build is release 1.4.0 (" + BUILT + "), which is older. "
            + "Start release 1.5.0 or a later one.", message);
    }

    // M7.24-AC-12
    @Test
    void anOlderBuildOnADatabaseOfABuildThatNoReleaseHasIsToldToStartTheBuildOfTheDatabase() {
        String message = failureOf(atRelease(OTHER, "after 1.4.0", "1.4.0 " + BUILT), FILE);

        assertEquals("This database is at a build after release 1.4.0 (" + OTHER + "), migrated on 2026-12-29. This build is release 1.4.0 (" + BUILT + "), which is older. "
            + "Start the build that this database was migrated with or a later one.", message);
    }

    // M7.24-AC-12
    @Test
    void aBuildAtAReleaseThatTheDatabaseDoesNotKnowAsOlderIsTheNewerOne() {
        String atARelease = FILE.replace("\"script\"", "\"release\": \"1.5.0\",\n  \"script\"");

        String message = failureOf(atRelease(OTHER, "1.4.0", "1.3.0 s1:" + "c".repeat(64)), atARelease);

        assertEquals("This database is at release 1.4.0 (" + OTHER + "), migrated on 2026-12-29. This build is release 1.5.0 (" + BUILT + "), which is newer. "
            + "Run the migration script of this build first.", message);
    }

    // M7.24-AC-12: a build that no release has, and a database whose script knows no release before it.
    @Test
    void whereNeitherSaysWhichIsNewerTheCheckSaysBothPossibilities() {
        String neither = "The schema \"shop\" is not at the state of this application: the database holds the fingerprint " + OTHER + ", and this build has " + BUILT + ". " + EITHER;

        assertEquals(neither, failureOf(atRelease(OTHER, "1.4.0", "1.3.0 s1:" + "c".repeat(64)), FILE));
    }

    // Found by the tester on 1 January 2027: a database at the first release of a project names no release before its
    // own, because there is none. That was taken for a ledger of before the format that names them.
    @Test
    void aDatabaseAtTheFirstReleaseNamesNoReleaseBeforeItAndABuildAtAnotherReleaseIsTheNewerOne() {
        String atARelease = FILE.replace("\"script\"", "\"release\": \"1.1.0\",\n  \"script\"");

        String message = failureOf(atRelease(OTHER, "1.0.0", null), atARelease);

        assertEquals("This database is at release 1.0.0 (" + OTHER + "), migrated on 2026-12-29. This build is release 1.1.0 (" + BUILT + "), which is newer. "
            + "Run the migration script of this build first.", message);
    }

    // M7.24-AC-12
    @Test
    void theCheckReadsWhatTheDatabaseSaysAboutItsStateWithTheOneSelectOnTheMetaTable() {
        ScriptedDatabase database = atRelease(BUILT, "1.4.0", null);

        MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(FILE).verify();

        assertEquals(Arrays.asList("select key, value from \"shop\".\"mig_meta\" where key in ('fingerprint', 'run', 'phase', 'phase-run', 'release', 'migrated-at', 'releases')"), database.sent);
    }

    // M7.14-AC-11
    @Test
    void anEmptySchemaIsOutOfDateWithTheWayToAllowAnInstall() {
        ScriptedDatabase database = holding(BUILT, "done");
        database.ledger = "empty";

        SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(FILE).verify());

        assertEquals("The schema \"shop\" is empty: it has no ledger of MIG-Ace and no table. Nothing is installed there unless the caller allows it: "
            + "MigAce.forSchema(...).installIfEmpty().migrateIfRequired() in the application, or the runner with --install.", failure.getMessage());
        assertEquals(new ArrayList<String>(), database.sent);
    }

    // M9.2-AC-02
    @Test
    void aSchemaWithoutALedgerIsOutOfDateWithAMessageOfItsOwn() {
        ScriptedDatabase database = holding(BUILT, "done");
        database.ledger = "no ledger";

        SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(FILE).verify());

        assertEquals("The schema \"shop\" has no ledger of MIG-Ace: its table mig_meta is not there. Run the migration script of this build first.", failure.getMessage());
        // M7.9-AC-C1: the table that is not there is not read, so no statement fails.
        assertEquals(new ArrayList<String>(), database.sent);
    }

    // M9.2-AC-02
    @Test
    void aLedgerWithoutAFingerprintIsOutOfDate() {
        SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class,
            () -> MigAceCheck.forSchema(holding(null, null).connection(), "shop").fingerprintFile(FILE).verify());

        assertEquals("The schema \"shop\" holds no fingerprint: no run of a migration script has ended there without a failure. "
            + "Run the migration script of this build first.", failure.getMessage());
    }

    // M9.2-AC-02
    @Test
    void aFailedRunIsNamedWithTheSnippetAndThePartAlsoWhenTheFingerprintIsTheOneOfTheBuild() {
        SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class,
            () -> MigAceCheck.forSchema(holding(BUILT, "failed: 20260615-0900-order-total-bigint, part widen-total").connection(), "shop").fingerprintFile(FILE).verify());

        assertEquals("The last run of the migration script on the schema \"shop\" failed: 20260615-0900-order-total-bigint, part widen-total. "
            + "Repair what that run reported, then run the migration script of this build.", failure.getMessage());

        assertEquals("The last run of the migration script on the schema \"shop\" failed. Repair what that run reported, then run the migration script of this build.",
            assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(holding(OTHER, "failed").connection(), "shop").fingerprintFile(FILE).verify()).getMessage());
    }

    private static final String RUNNING = "running: 20260615-0900-order-total-bigint, part widen-total";

    // M7.19-AC-06: the lock is the truth, not a mark.
    @Test
    void aMarkThatSaysRunningWhileNobodyHoldsTheLockIsARunThatDied() {
        ScriptedDatabase database = holding(BUILT, RUNNING);
        database.runsGoingOn.add(false);

        SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(FILE).verify());

        assertEquals("The last run of the migration script on the schema \"shop\" ended without a word: 20260615-0900-order-total-bigint, part widen-total. "
            + "Its session was lost, or its process was stopped. Nothing is wrong with what it left: run the migration script of this build, and it goes on there.", failure.getMessage());
        assertFalse(failure.runHasNotEnded());
        assertEquals(1, database.lockAsked.size());
        assertTrue(database.lockAsked.get(0).contains("(1296648001::bigint << 32) | s.oid::bigint"), database.lockAsked.get(0));
        assertTrue(database.lockAsked.get(0).contains("s.nspname = 'shop'"), database.lockAsked.get(0));
        // Got, the lock is given back in the same statement: nothing of it stays in the session.
        assertTrue(database.lockAsked.get(0).contains("case when pg_try_advisory_lock_shared(k.key) then not pg_advisory_unlock_shared(k.key) else true end"), database.lockAsked.get(0));
    }

    // M7.19-AC-03
    @Test
    void theLockIsNotAskedForWhenNoMarkSaysThatARunIsGoingOn() {
        ScriptedDatabase database = holding(BUILT, "done");

        MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(FILE).verify();

        assertEquals(java.util.Collections.emptyList(), database.lockAsked);
    }

    // M7.19-AC-03
    @Test
    void withoutASchemaTheLockIsThatOfTheSchemaOfTheSession() {
        ScriptedDatabase database = holding(BUILT, RUNNING);

        assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(database.connection()).fingerprintFile(FILE).verify());

        assertTrue(database.lockAsked.get(0).contains("s.nspname = current_schema()"), database.lockAsked.get(0));
    }

    // M7.19-AC-03
    @Test
    void byDefaultTheCheckDoesNotWaitForARun() {
        ScriptedDatabase database = holding(BUILT, RUNNING);

        SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(FILE).verify());

        assertTrue(failure.runHasNotEnded());
        assertEquals(1, database.lockAsked.size());
    }

    // M7.19-AC-02, M7.19-AC-03
    @Test
    void withWaitForRunTheCheckAsksForTheLockAgainUntilTheRunHasEndedAndThenJudgesWhatTheDatabaseHolds() {
        ScriptedDatabase database = holding(OTHER, RUNNING);
        database.autoCommit = true;
        database.runsGoingOn.addAll(Arrays.asList(true, true, true));
        // After the third question the run has ended: the meta table holds the fingerprint of this build, and the run is done.
        database.metaFrom.put(3, holding(BUILT, "done").answers.get(0));
        long[] now = {0};
        java.util.List<Long> pauses = new java.util.ArrayList<>();
        java.util.List<String> said = new java.util.ArrayList<>();

        MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(FILE).waitForRun(java.time.Duration.ofMinutes(10))
            .waiting(() -> now[0], milliseconds -> { pauses.add(milliseconds); now[0] += 40_000; }, said::add).verify();

        assertEquals(Arrays.asList(100L, 100L, 100L), pauses);
        assertEquals(Arrays.asList(
            "Waiting for the end of a run of the migration script on the schema \"shop\": 20260615-0900-order-total-bigint, part widen-total.",
            "Still waiting for the end of a run of the migration script on the schema \"shop\", for 1 minute: 20260615-0900-order-total-bigint, part widen-total."), said);
    }

    // M7.19-AC-02
    @Test
    void afterTheLimitOfWaitForRunTheCheckFailsAndSaysToStartAgainWhenTheMigrationHasFinished() {
        ScriptedDatabase database = holding(OTHER, RUNNING);
        database.autoCommit = true;
        long[] now = {0};

        SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(FILE)
            .waitForRun(java.time.Duration.ofSeconds(2)).waiting(() -> now[0], milliseconds -> now[0] += milliseconds, line -> { }).verify());

        assertEquals("A run of the migration script on the schema \"shop\" has not ended after 2 seconds of waiting: 20260615-0900-order-total-bigint, part widen-total. "
            + "Start the application again when the migration has finished.", failure.getMessage());
        assertEquals(2000L, now[0]);
        // Asked at 0, 100, … and 2000 ms.
        assertEquals(21, database.lockAsked.size());
    }

    // M7.19-AC-03
    @Test
    void insideATransactionOfTheCallerTheCheckDoesNotWaitBecauseAWaitThereHoldsTheRunUp() {
        ScriptedDatabase database = holding(OTHER, RUNNING);
        database.autoCommit = false;
        java.util.List<Long> pauses = new java.util.ArrayList<>();
        long[] now = {0};

        SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(FILE)
            .waitForRun(java.time.Duration.ofMinutes(1)).waiting(() -> now[0], milliseconds -> { pauses.add(milliseconds); now[0] += 30_000; }, line -> { }).verify());

        assertEquals("A run of the migration script on the schema \"shop\" has not ended: 20260615-0900-order-total-bigint, part widen-total. "
            + "The check does not wait for it here: its connection is inside a transaction of the caller, and a transaction that stays open holds up an index that the run builds. "
            + "Start the application again when the migration has finished.", failure.getMessage());
        assertEquals(java.util.Collections.emptyList(), pauses);
        assertEquals(Arrays.asList("ask in autocommit false", "send in autocommit false", "ask for the lock in autocommit false"), database.log);
    }

    // M7.19-AC-06: the same holds for the key of a phase.
    @Test
    void aPhaseStartThatSaysRunningWhileNobodyHoldsTheLockIsARunThatDied() {
        ScriptedDatabase database = inPhase(OTHER, "finished " + OTHER, "running: 20260302-0900-a, part add");
        database.runsGoingOn.add(false);

        SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(FILE).verify());

        assertEquals("The phase start of a migration script on the schema \"shop\" ended without a word: 20260302-0900-a, part add. "
            + "Its session was lost, or its process was stopped. Nothing is wrong with what it left: run the phase start of the migration script of this build, and it goes on there.", failure.getMessage());
        assertFalse(failure.runHasNotEnded());
    }

    // M7.19-AC-10
    @Test
    void aPhaseStartThatGaveUpAtALockIsNamedAsOneAfterWhichNothingIsWrong() {
        SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class,
            () -> MigAceCheck.forSchema(inPhase(OTHER, "finished " + OTHER, "no lock: 20260302-0900-a, part add").connection(), "shop").fingerprintFile(FILE).verify());

        assertEquals("The phase start of a migration script on the schema \"shop\" gave up at a lock: 20260302-0900-a, part add. "
            + "Nothing is wrong with the database: run the phase start of the migration script of this build again when the table is free.", failure.getMessage());
    }

    // M7.19-AC-10
    @Test
    void aRunThatGaveUpAtALockIsNamedAsOneAfterWhichNothingIsWrong() {
        SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class,
            () -> MigAceCheck.forSchema(holding(OTHER, "no lock: 20260615-0900-order-total-bigint, part widen-total").connection(), "shop").fingerprintFile(FILE).verify());

        assertEquals("The last run of the migration script on the schema \"shop\" gave up at a lock: 20260615-0900-order-total-bigint, part widen-total. "
            + "Nothing is wrong with the database: run the migration script of this build again when the table is free.", failure.getMessage());
    }

    // M7.22-AC-04
    @Test
    void aRunWhoseStatementReachedAnotherSessionOrServerIsNamedAsOneAfterWhichNothingIsWrong() {
        SchemaOutOfDateException run = assertThrows(SchemaOutOfDateException.class,
            () -> MigAceCheck.forSchema(holding(OTHER, "no session: 20260615-0900-order-total-bigint, part widen-total").connection(), "shop").fingerprintFile(FILE).verify());
        SchemaOutOfDateException start = assertThrows(SchemaOutOfDateException.class,
            () -> MigAceCheck.forSchema(inPhase(OTHER, "finished " + OTHER, "no session: 20260302-0900-a, part add").connection(), "shop").fingerprintFile(FILE).verify());

        assertEquals("The last run of the migration script on the schema \"shop\" did not reach its own session on the primary: 20260615-0900-order-total-bigint, part widen-total. "
            + "Nothing is wrong with the database: run the migration script of this build again, on a connection to the server itself.", run.getMessage());
        assertEquals("The phase start of a migration script on the schema \"shop\" did not reach its own session on the primary: 20260302-0900-a, part add. "
            + "Nothing is wrong with the database: run the phase start of the migration script of this build again, on a connection to the server itself.", start.getMessage());
    }

    // M9.2-AC-02
    @Test
    void aRunThatHasNotEndedIsNamedWithTheSnippetAndThePartWhereItIs() {
        SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class,
            () -> MigAceCheck.forSchema(holding(BUILT, "running: 20260615-0900-order-total-bigint, part widen-total").connection(), "shop").fingerprintFile(FILE).verify());

        assertEquals("A run of the migration script on the schema \"shop\" has not ended: 20260615-0900-order-total-bigint, part widen-total. "
            + "Wait for its end. If it was interrupted, run the migration script of this build again.", failure.getMessage());

        assertEquals("A run of the migration script on the schema \"shop\" has not ended. Wait for its end. If it was interrupted, run the migration script of this build again.",
            assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(holding(null, "running").connection(), "shop").fingerprintFile(FILE).verify()).getMessage());
    }

    // M9.2-AC-02
    @Test
    void aLedgerThatAnEarlierScriptWroteHasNoStateOfARunAndIsJudgedByItsFingerprintAlone() {
        MigAceCheck.forSchema(holding(BUILT, null).connection(), "shop").fingerprintFile(FILE).verify();

        assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(holding(OTHER, null).connection(), "shop").fingerprintFile(FILE).verify());
    }

    /** A database of a project with phases: the fingerprint that older releases read, the state of the phases, and the state of the run of a phase. */
    static ScriptedDatabase inPhase(String fingerprint, String phase, String phaseRun) {
        ScriptedDatabase database = holding(fingerprint, "done");
        database.answers.get(0).rows.add(Arrays.<Object>asList("phase", phase));
        if (phaseRun != null) {
            database.answers.get(0).rows.add(Arrays.<Object>asList("phase-run", phaseRun));
        }
        return database;
    }

    // M7.8-AC-10
    @Test
    void aDatabaseThatIsStartedFinishingOrFinishedAtTheFingerprintOfTheBuildPasses() {
        // Started: older releases still read their own fingerprint. From the mark finishing on it is the one of this build.
        MigAceCheck.forSchema(inPhase(OTHER, "started " + BUILT, "done").connection(), "shop").fingerprintFile(FILE).verify();
        MigAceCheck.forSchema(inPhase(BUILT, "finishing " + BUILT, "running: 20260302-0900-a, part drop").connection(), "shop").fingerprintFile(FILE).verify();
        MigAceCheck.forSchema(inPhase(BUILT, "finishing " + BUILT, "failed: 20260302-0900-a, part drop").connection(), "shop").fingerprintFile(FILE).verify();
        MigAceCheck.forSchema(inPhase(BUILT, "finished " + BUILT, "done").connection(), "shop").fingerprintFile(FILE).verify();
    }

    // M7.8-AC-11
    @Test
    void anOlderReleasePassesWhileTheDatabaseIsStartedAtTheNextOneAndFailsFromTheMarkFinishingOn() {
        // This check is the one of the older release: its build has the fingerprint OTHER, and the next release is BUILT.
        String older = FILE.replace(BUILT, OTHER);
        MigAceCheck.forSchema(inPhase(OTHER, "started " + BUILT, "done").connection(), "shop").fingerprintFile(older).verify();
        MigAceCheck.forSchema(inPhase(OTHER, "finished " + OTHER, "running: 20260302-0900-a, part add").connection(), "shop").fingerprintFile(older).verify();
        MigAceCheck.forSchema(inPhase(OTHER, "finished " + OTHER, "failed: 20260302-0900-a, part add").connection(), "shop").fingerprintFile(older).verify();

        SchemaOutOfDateException finished = assertThrows(SchemaOutOfDateException.class,
            () -> MigAceCheck.forSchema(inPhase(BUILT, "finished " + BUILT, "done").connection(), "shop").fingerprintFile(older).verify());
        assertEquals("The schema \"shop\" is not at the state of this application: the database holds the fingerprint " + BUILT
            + ", and this build has " + OTHER + ". " + EITHER, finished.getMessage());
    }

    // M7.14-AC-09: from the mark of the phase finish on, an older release is told what is going on, and where the phase finish failed
    @Test
    void anOlderReleaseIsToldThatTheDatabaseIsBeingFinishedAndWhereThePhaseFinishFailed() {
        String older = FILE.replace(BUILT, OTHER);
        String rule = " This build has " + OTHER + ". A release that is older than the one that is being finished does not start any more: "
            + "the phase finish may already have removed what it needs.";

        SchemaOutOfDateException running = assertThrows(SchemaOutOfDateException.class,
            () -> MigAceCheck.forSchema(inPhase(BUILT, "finishing " + BUILT, "running: 20260302-0900-a, part drop").connection(), "shop").fingerprintFile(older).verify());
        assertEquals("The schema \"shop\" is being finished at " + BUILT + ": the phase finish of that migration script has begun." + rule, running.getMessage());

        SchemaOutOfDateException failed = assertThrows(SchemaOutOfDateException.class,
            () -> MigAceCheck.forSchema(inPhase(BUILT, "finishing " + BUILT, "failed: 20260302-0900-a, part drop").connection(), "shop").fingerprintFile(older).verify());
        assertEquals("The schema \"shop\" is being finished at " + BUILT + ": the phase finish of that migration script has begun, and it failed: 20260302-0900-a, part drop." + rule,
            failed.getMessage());

        // The release that is being finished starts, also after its phase finish failed: its schema is whole.
        MigAceCheck.forSchema(inPhase(BUILT, "finishing " + BUILT, "failed: 20260302-0900-a, part drop").connection(), "shop").fingerprintFile(FILE).verify();
    }

    // M7.14-AC-07: the first run with phases on a database that a script without phases left
    @Test
    void theNewReleaseIsToldTheSnippetAndThePartAlsoWhenTheDatabaseNeverHadAPhaseBefore() {
        SchemaOutOfDateException failed = assertThrows(SchemaOutOfDateException.class,
            () -> MigAceCheck.forSchema(inPhase(OTHER, null, "failed: 20260302-0900-a, part add").connection(), "shop").fingerprintFile(FILE).verify());

        assertEquals("The phase start of a migration script on the schema \"shop\" failed: 20260302-0900-a, part add. "
            + "Repair what that run reported, then run the phase start of the migration script of this build.", failed.getMessage());
    }

    // M7.8-AC-16
    @Test
    void theNewReleaseIsRefusedWhileItsPhaseStartHasNotEndedWithTheSnippetAndThePart() {
        SchemaOutOfDateException running = assertThrows(SchemaOutOfDateException.class,
            () -> MigAceCheck.forSchema(inPhase(OTHER, "finished " + OTHER, "running: 20260302-0900-a, part add").connection(), "shop").fingerprintFile(FILE).verify());
        assertEquals("The phase start of a migration script on the schema \"shop\" has not ended: 20260302-0900-a, part add. "
            + "This application starts when the phase start of its script has ended.", running.getMessage());

        SchemaOutOfDateException failed = assertThrows(SchemaOutOfDateException.class,
            () -> MigAceCheck.forSchema(inPhase(OTHER, "finished " + OTHER, "failed: 20260302-0900-a, part add").connection(), "shop").fingerprintFile(FILE).verify());
        assertEquals("The phase start of a migration script on the schema \"shop\" failed: 20260302-0900-a, part add. "
            + "Repair what that run reported, then run the phase start of the migration script of this build.", failed.getMessage());

        // A database with phases whose run of a phase left no state: the two fingerprints say it.
        ScriptedDatabase withoutAState = inPhase(OTHER, "finished " + OTHER, null);
        assertTrue(assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(withoutAState.connection(), "shop").fingerprintFile(FILE).verify())
            .getMessage().startsWith("The schema \"shop\" is not at the state of this application"));

        // A start that ended for another script, or none at all: the two fingerprints say it.
        SchemaOutOfDateException behind = assertThrows(SchemaOutOfDateException.class,
            () -> MigAceCheck.forSchema(inPhase(OTHER, "finished " + OTHER, "done").connection(), "shop").fingerprintFile(FILE).verify());
        assertTrue(behind.getMessage().startsWith("The schema \"shop\" is not at the state of this application: the database holds the fingerprint " + OTHER), behind.getMessage());
    }

    // M9.2-AC-02
    @Test
    void aDatabaseThatCannotBeReadIsNoJudgementOfTheSchema() {
        SchemaCheckException failure = assertThrows(SchemaCheckException.class,
            () -> MigAceCheck.forSchema(refusing("42501", "ERROR: permission denied for table mig_meta").connection(), "shop").fingerprintFile(FILE).verify());

        assertFalse(failure instanceof SchemaOutOfDateException);
        assertEquals("The fingerprint of the schema \"shop\" cannot be read: ERROR: permission denied for table mig_meta", failure.getMessage());
        assertEquals("42501", ((java.sql.SQLException) failure.getCause()).getSQLState());

        ScriptedDatabase silent = holding(BUILT, "done");
        silent.catalogError = "The connection is closed.";
        SchemaCheckException closed = assertThrows(SchemaCheckException.class, () -> MigAceCheck.forSchema(silent.connection(), "shop").fingerprintFile(FILE).verify());
        assertEquals("The fingerprint of the schema \"shop\" cannot be read: The connection is closed.", closed.getMessage());
        assertEquals(new ArrayList<String>(), silent.sent);
    }

    // M7.9-AC-C1: what the user of the connection may not do is asked, not tried: a refused statement would end a transaction of the caller.
    @Test
    void aUserWithoutTheRightsOfTheCheckIsToldWhichOneIsMissingAndNoStatementFails() {
        ScriptedDatabase schema = holding(BUILT, "done");
        schema.ledger = "no usage";
        ScriptedDatabase table = holding(BUILT, "done");
        table.ledger = "no select";

        SchemaCheckException usage = assertThrows(SchemaCheckException.class, () -> MigAceCheck.forSchema(schema.connection(), "shop").fingerprintFile(FILE).verify());
        SchemaCheckException select = assertThrows(SchemaCheckException.class, () -> MigAceCheck.forSchema(table.connection(), "shop").fingerprintFile(FILE).verify());

        assertFalse(usage instanceof SchemaOutOfDateException);
        assertEquals("The fingerprint of the schema \"shop\" cannot be read: the user of the connection has no usage on the schema. The check needs usage on the schema and select on its table mig_meta.",
            usage.getMessage());
        assertEquals("The fingerprint of the schema \"shop\" cannot be read: the user of the connection has no select on the table mig_meta. The check needs usage on the schema and select on its table mig_meta.",
            select.getMessage());
        assertEquals(new ArrayList<String>(), schema.sent);
        assertEquals(new ArrayList<String>(), table.sent);
    }

    // M9.2-AC-02
    @Test
    void aFingerprintFileOfAnotherFormIsNamedWithWhatIsWrongAndTheDatabaseIsNotAsked() {
        String[][] wrong = {
            {"no json", "The fingerprint file of this build cannot be read: it is no JSON object."},
            {"[\"no\", \"object\"]", "The fingerprint file of this build cannot be read: it is no JSON object."},
            {FILE.replace("\"format\": 3", "\"format\": 4"), "The fingerprint file of this build has the format 4. This version of MIG-Ace reads the format 3."},
            // The form before, whose list of compatible releases has fingerprints without names.
            {FILE.replace("\"format\": 3", "\"format\": 2"), "The fingerprint file of this build has the format 2. This version of MIG-Ace reads the format 3."},
            {FILE.replace("  \"format\": 3\n", "  \"more\": 1\n"), "The fingerprint file of this build has the format null. This version of MIG-Ace reads the format 3."},
            {FILE.replace("\"format\": 3", "\"format\": \"3\""), "The fingerprint file of this build has the format \"3\". This version of MIG-Ace reads the format 3."},
            {FILE.replace(BUILT, "abc"), "The fingerprint file of this build has no fingerprint in the form s1:<64 digits>."},
            {FILE.replace("  \"ledger-prefix\": \"mig_\",\n", ""), "The fingerprint file of this build does not name the prefix of the ledger, as small letters, digits and _."},
            {FILE.replace("mig_", "mig\\\"; drop table book; --"), "The fingerprint file of this build does not name the prefix of the ledger, as small letters, digits and _."},
        };
        for (String[] each : wrong) {
            ScriptedDatabase database = holding(BUILT, "done");

            SchemaCheckException failure = assertThrows(SchemaCheckException.class, () -> MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(each[0]).verify());

            assertEquals(each[1], failure.getMessage());
            assertFalse(failure instanceof SchemaOutOfDateException);
            assertEquals(new ArrayList<String>(), database.sent);
        }
    }

    // M7.8, choice 5
    @Test
    void theFingerprintFileOfAScriptWithPhasesHasAListOfCompatibleReleasesWhichTheCheckReadsOver() {
        String withList = FILE.replace("  \"format\": 3", "  \"compatible\": [\n    {\n      \"release\": \"1.0.0\",\n      \"fingerprint\": \"" + OTHER + "\"\n    },\n"
            + "    {\n      \"fingerprint\": \"s1:" + "0".repeat(64) + "\"\n    }\n  ],\n  \"format\": 3");
        String withEmptyList = FILE.replace("  \"format\": 3", "  \"compatible\": [],\n  \"format\": 3");

        MigAceCheck.forSchema(holding(BUILT, "done").connection(), "shop").fingerprintFile(withList).verify();
        MigAceCheck.forSchema(holding(BUILT, "done").connection(), "shop").fingerprintFile(withEmptyList).verify();
        // The fingerprint of the file is its own, not one of the list.
        assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(holding(OTHER, "done").connection(), "shop").fingerprintFile(withList).verify());
    }

    // M8.1-AC-02
    @Test
    void theFingerprintFileCanNameItsSchemaForEditorsWhichTheCheckReadsOver() {
        String withSchema = FILE.replace("{\n", "{\n  \"$schema\": \"../../.migace/schemas/fingerprint.schema.json\",\n");

        assertTrue(withSchema.contains("$schema"));
        MigAceCheck.forSchema(holding(BUILT, "done").connection(), "shop").fingerprintFile(withSchema).verify();
        assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(holding(OTHER, "done").connection(), "shop").fingerprintFile(withSchema).verify());
    }

    // M9.2-AC-01, M9.2-AC-02
    @Test
    void theFingerprintFileIsReadFromTheClassPathWhereTheBuildOfTheApplicationPutsIt() {
        // src/test/resources/META-INF/migace/migration-script-pg.json holds BUILT.
        MigAceCheck.forSchema(holding(BUILT, "done").connection(), "shop").verify();
        assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(holding(OTHER, "done").connection(), "shop").verify());
    }

    // M9.2-AC-02
    @Test
    void anotherResourceCanBeNamedAndOneThatIsNotThereIsNamed() {
        MigAceCheck.forSchema(holding(BUILT, "done").connection(), "shop").resource(MigAceCheckTest.class.getClassLoader(), "migace/checked-script.json").verify();

        SchemaCheckException failure = assertThrows(SchemaCheckException.class,
            () -> MigAceCheck.forSchema(holding(BUILT, "done").connection(), "shop").resource(MigAceCheckTest.class.getClassLoader(), "migace/no-such-file.json").verify());

        assertEquals("The fingerprint file migace/no-such-file.json is not on the class path. The build of the application puts it there, next to the migration script.",
            failure.getMessage());
    }

    // M9.2-AC-02
    @Test
    void aClassLoaderThatIsNamedIsTheOneThatIsAsked(@TempDir java.nio.file.Path folder) throws java.io.IOException {
        java.nio.file.Files.write(folder.resolve("only-here.json"), FILE.replace(BUILT, OTHER).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        // The same name as the file of the tests, with another fingerprint: the loader that is named wins over the one of the thread.
        java.nio.file.Files.createDirectories(folder.resolve("META-INF/migace"));
        java.nio.file.Files.write(folder.resolve(MigAceCheck.RESOURCE), FILE.replace(BUILT, OTHER).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        try (java.net.URLClassLoader loader = new java.net.URLClassLoader(new java.net.URL[] {folder.toUri().toURL()}, null)) {
            MigAceCheck.forSchema(holding(OTHER, "done").connection(), "shop").resource(loader, "only-here.json").verify();
            MigAceCheck.forSchema(holding(OTHER, "done").connection(), "shop").resource(loader, MigAceCheck.RESOURCE).verify();
        }
    }

    // M9.2-AC-02
    @Test
    void aThreadWithoutAClassLoaderOfItsOwnReadsWithTheOneOfTheCheck() {
        Thread thread = Thread.currentThread();
        ClassLoader before = thread.getContextClassLoader();
        thread.setContextClassLoader(null);
        try {
            MigAceCheck.forSchema(holding(BUILT, "done").connection(), "shop").verify();
        } finally {
            thread.setContextClassLoader(before);
        }
    }

    // M9.2-AC-02
    @Test
    void theClassLoaderOfTheThreadIsAskedBeforeTheOneOfTheCheckAsAnApplicationServerNeedsIt(@TempDir java.nio.file.Path folder) throws java.io.IOException {
        java.nio.file.Files.createDirectories(folder.resolve("META-INF/migace"));
        java.nio.file.Files.write(folder.resolve(MigAceCheck.RESOURCE), FILE.replace(BUILT, OTHER).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        Thread thread = Thread.currentThread();
        ClassLoader before = thread.getContextClassLoader();
        try (java.net.URLClassLoader ofTheApplication = new java.net.URLClassLoader(new java.net.URL[] {folder.toUri().toURL()}, null)) {
            thread.setContextClassLoader(ofTheApplication);

            MigAceCheck.forSchema(holding(OTHER, "done").connection(), "shop").verify();
        } finally {
            thread.setContextClassLoader(before);
        }
    }

    // M9.2-AC-04
    @Test
    void aConnectionThatIsGivenStaysOpenAndKeepsItsSettings() {
        ScriptedDatabase database = holding(BUILT, "done");
        database.autoCommit = false;

        MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(FILE).verify();

        assertFalse(database.closed);
        assertFalse(database.autoCommit);
        // M7.9-AC-C1: no savepoint; the connection of these tests throws on every call of one.
        assertEquals(Arrays.asList("ask in autocommit false", "send in autocommit false"), database.log);
    }

    // M9.2-AC-04, M7.9-AC-C1: this replaces the savepoint that M7.8 gave the check.
    @Test
    void aSchemaWithoutALedgerInsideATransactionOfTheCallerSendsNoStatementThatFails() {
        ScriptedDatabase database = holding(BUILT, "done");
        database.ledger = "no ledger";
        database.autoCommit = false;

        assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(FILE).verify());

        assertEquals(Arrays.asList("ask in autocommit false"), database.log);
        assertFalse(database.closed);
    }

    // M9.2-AC-04
    @Test
    void aConnectionOfADataSourceIsClosedAlsoAfterAFailure() {
        ScriptedDatabase passing = holding(BUILT, "done");
        MigAceCheck.forSchema(MigAceTest.dataSourceOf(passing), "shop").fingerprintFile(FILE).verify();
        assertTrue(passing.closed);

        ScriptedDatabase failing = holding(OTHER, "done");
        assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(MigAceTest.dataSourceOf(failing)).fingerprintFile(FILE).verify());
        assertTrue(failing.closed);
    }

    // M9.2-AC-05
    @Test
    void aSchemaThatIsUpToDateIsLoggedInOneLineWithTheFingerprint() {
        List<String> lines = new ArrayList<>();
        Logger logger = Logger.getLogger(MigAceCheck.class.getName());
        Handler handler = new Handler() {
            @Override public void publish(LogRecord record) { lines.add(record.getLevel() + " " + record.getMessage()); }
            @Override public void flush() { }
            @Override public void close() { }
        };
        logger.addHandler(handler);
        logger.setLevel(Level.ALL);
        try {
            MigAceCheck.forSchema(holding(BUILT, "done").connection(), "shop").fingerprintFile(FILE).verify();
            assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(holding(OTHER, "done").connection(), "shop").fingerprintFile(FILE).verify());
        } finally {
            logger.removeHandler(handler);
        }

        assertEquals("INFO The schema \"shop\" is up to date: " + BUILT + ".", lines.get(0));
    }

    // M7.16-AC-04: in the log of an application the message of a failed check stood at the end of a stack trace only.
    @Test
    void aCheckThatFailsWritesItsMessageAsOneLineAtTheLevelOfAnErrorBeforeItThrows() {
        List<String> lines = new ArrayList<>();
        Logger logger = Logger.getLogger(MigAceCheck.class.getName());
        Handler handler = new Handler() {
            @Override public void publish(LogRecord record) { lines.add(record.getLevel() + " " + record.getMessage()); }
            @Override public void flush() { }
            @Override public void close() { }
        };
        logger.addHandler(handler);
        logger.setLevel(Level.ALL);
        try {
            SchemaOutOfDateException outOfDate = assertThrows(SchemaOutOfDateException.class,
                () -> MigAceCheck.forSchema(holding(OTHER, "done").connection(), "shop").fingerprintFile(FILE).verify());
            SchemaCheckException unreadable = assertThrows(SchemaCheckException.class,
                () -> MigAceCheck.forSchema(holding(BUILT, "done").connection(), "shop").fingerprintFile("no fingerprint file").verify());
            // What a database says can have several lines: the line of the log has one.
            SchemaCheckException refused = assertThrows(SchemaCheckException.class,
                () -> MigAceCheck.forSchema(refusing("08006", "the connection is gone\n  Detail: the server closed it").connection(), "shop").fingerprintFile(FILE).verify());

            assertEquals(Arrays.asList("SEVERE " + outOfDate.getMessage(), "SEVERE " + unreadable.getMessage(),
                "SEVERE " + refused.getMessage().replace("\n  Detail", " Detail")), lines);
            assertTrue(refused.getMessage().contains("\n"));
            assertTrue(lines.get(0).startsWith("SEVERE The schema \"shop\" is not at the state of this application"));
        } finally {
            logger.removeHandler(handler);
        }
    }

    // M7.10-AC-01: in a cluster, an application with rolling upgrades proves the marks of its pod.

    static final String ROLLING = FILE.replace("\"format\"", "\"name\": \"bookshop\",\n  \"compatible\": [{\"release\": \"1.1.0\", \"fingerprint\": \"" + OTHER + "\"}],\n  \"format\"");
    /** The same file of a build that is at a release. */
    static final String RELEASED = ROLLING.replace("\"script\"", "\"release\": \"1.2.0\",\n  \"script\"");
    static final String HELPERS = " The helpers of the chart of MIG-Ace write the marks into a pod template: migace.podLabels, migace.podAnnotations and migace.env.";

    /** The variables of a pod in a cluster; a value that is null leaves its variable out. */
    static java.util.Map<String, String> pod(String setup, String fingerprint) {
        java.util.Map<String, String> variables = new java.util.HashMap<>();
        variables.put("KUBERNETES_SERVICE_HOST", "10.96.0.1");
        if (setup != null) {
            variables.put("MIGACE_SETUP", setup);
        }
        if (fingerprint != null) {
            variables.put("MIGACE_FINGERPRINT", fingerprint);
        }
        return variables;
    }

    private static String refusedIn(java.util.Map<String, String> variables, String file) {
        ScriptedDatabase database = holding(BUILT, "done");
        SchemaCheckException failure = assertThrows(SchemaCheckException.class,
            () -> MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(file).environment(variables::get).verify());
        assertFalse(failure instanceof SchemaOutOfDateException);
        // The marks are looked at first: a pod without them asks the database nothing.
        assertEquals(new ArrayList<String>(), database.asked);
        assertEquals(new ArrayList<String>(), database.sent);
        return failure.getMessage();
    }

    @Test
    void inAClusterAPodWithTheSetupAndTheFingerprintOfItsBuildPassesAndReadsTheDatabaseAsAlways() {
        ScriptedDatabase database = holding(BUILT, "done");

        MigAceCheck.forSchema(database.connection(), "shop").fingerprintFile(ROLLING).environment(pod("bookshop", BUILT)::get).verify();

        assertEquals(1, database.sent.size());
    }

    @Test
    void inAClusterAPodWithoutOneOfItsTwoVariablesDoesNotStartAndTheMessageNamesTheVariableAndTheHelpers() {
        assertEquals("The variable MIGACE_SETUP is not set: the pod does not say which setup it belongs to." + HELPERS, refusedIn(pod(null, BUILT), ROLLING));
        assertEquals("The variable MIGACE_FINGERPRINT is not set: the pod does not say which migration script its image holds." + HELPERS, refusedIn(pod("bookshop", null), ROLLING));
        assertEquals("The variable MIGACE_SETUP is not set: the pod does not say which setup it belongs to." + HELPERS, refusedIn(pod("", BUILT), ROLLING));
        assertEquals("The variable MIGACE_FINGERPRINT is not set: the pod does not say which migration script its image holds." + HELPERS, refusedIn(pod("bookshop", ""), ROLLING));
    }

    @Test
    void inAClusterAPodOfAnotherSetupOrWithAnotherFingerprintDoesNotStart() {
        assertEquals("The variable MIGACE_SETUP names the setup \"reports\", and this build is of the setup \"bookshop\"." + HELPERS, refusedIn(pod("reports", BUILT), ROLLING));
        assertEquals("The variable MIGACE_FINGERPRINT names " + OTHER + ", and the migration script of this build has " + BUILT
            + ": the pod template carries the fingerprint of another build." + HELPERS, refusedIn(pod("bookshop", OTHER), ROLLING));
    }

    @Test
    void inAClusterABuildWithRollingUpgradesThatNamesNoSetupDoesNotStart() {
        assertEquals("The fingerprint file of this build names no setup. A project with rolling upgrades that runs in a cluster sets \"name\" in migace.yaml: "
            + "the pods of the setup carry it as a label.", refusedIn(pod("bookshop", BUILT), ROLLING.replace("\"name\": \"bookshop\",\n  ", "")));
    }

    // M7.10 choice 3: the fingerprint file of a script with phases names its setup and the older releases, the oldest first.
    @Test
    void theFingerprintFileGivesTheNameOfTheSetupAndTheListOfTheCompatibleReleases() throws Exception {
        String one = "[{\"release\": \"1.1.0\", \"fingerprint\": \"" + OTHER + "\"}]";
        String two = ROLLING.replace(one, "[{\"release\": \"1.1.0\", \"fingerprint\": \"" + OTHER + "\"}, {\"fingerprint\": \"" + BUILT + "\"}]");

        assertEquals("bookshop", FingerprintFile.read(ROLLING, "A test").name);
        assertEquals(Arrays.asList(OTHER), FingerprintFile.read(ROLLING, "A test").compatible);
        assertEquals(Arrays.asList(OTHER, BUILT), FingerprintFile.read(two, "A test").compatible);
        assertTrue(FingerprintFile.read(ROLLING.replace(one, "[]"), "A test").rolling);
        assertEquals(new ArrayList<String>(), FingerprintFile.read(ROLLING.replace(one, "[]"), "A test").compatible);
        // A file without phases has neither, and a list under another key is not the list of the releases.
        assertFalse(FingerprintFile.read(FILE, "A test").rolling);
        assertEquals(null, FingerprintFile.read(FILE, "A test").name);
        assertEquals(new ArrayList<String>(), FingerprintFile.read(FILE.replace("\"format\"", "\"more\": " + one + ",\n  \"format\""), "A test").compatible);
    }

    // M7.17-AC-01
    @Test
    void theFingerprintFileNamesTheReleaseBehindAFingerprintAndAMessageShowsBothWhereTheNameIsKnown() throws Exception {
        String unknown = "s1:" + "9".repeat(64);
        FingerprintFile between = FingerprintFile.read(ROLLING, "A test");
        FingerprintFile released = FingerprintFile.read(RELEASED, "A test");

        assertEquals("1.1.0 (" + OTHER + ")", between.shown(OTHER));
        // A build between two releases has no name, and neither has a build that the file does not know: the fingerprint stays alone.
        assertEquals(BUILT, between.shown(BUILT));
        assertEquals(unknown, between.shown(unknown));
        assertEquals(null, between.release);
        assertEquals("1.2.0", released.release);
        assertEquals("1.2.0 (" + BUILT + ")", released.shown(BUILT));
        assertEquals("1.1.0 (" + OTHER + ")", released.shown(OTHER));
        // A release of the list without a name is shown by its fingerprint.
        assertEquals(OTHER, FingerprintFile.read(ROLLING.replace("\"release\": \"1.1.0\", ", ""), "A test").shown(OTHER));
    }

    // M7.17-AC-01
    @Test
    void aListOfCompatibleReleasesInAnotherFormIsRefusedWithWhatIsWrong() {
        String one = "[{\"release\": \"1.1.0\", \"fingerprint\": \"" + OTHER + "\"}]";
        String[] wrong = {"\"" + OTHER + "\"", "[\"" + OTHER + "\"]", "[{\"release\": \"1.1.0\"}]", "[{\"release\": \"1.1.0\", \"fingerprint\": \"abc\"}]", "[{\"release\": 1, \"fingerprint\": \"" + OTHER + "\"}]"};
        for (String each : wrong) {
            FingerprintFile.Unreadable failure = assertThrows(FingerprintFile.Unreadable.class, () -> FingerprintFile.read(ROLLING.replace(one, each), "A test"), each);

            assertEquals("names its compatible releases in another form than a list of releases, each with its fingerprint in the form s1:<64 digits>.", failure.getMessage());
        }
    }

    @Test
    void outsideAClusterAndWithoutRollingUpgradesNothingIsAskedOfThePod() {
        ScriptedDatabase outside = holding(BUILT, "done");
        ScriptedDatabase plain = holding(BUILT, "done");

        MigAceCheck.forSchema(outside.connection(), "shop").fingerprintFile(ROLLING).environment(new java.util.HashMap<String, String>()::get).verify();
        MigAceCheck.forSchema(plain.connection(), "shop").fingerprintFile(FILE).environment(pod(null, null)::get).verify();

        assertEquals(1, outside.sent.size());
        assertEquals(1, plain.sent.size());
    }
}
