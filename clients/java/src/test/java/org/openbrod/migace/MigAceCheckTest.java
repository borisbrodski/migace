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

/** The check at the start of an application: the fingerprint of its build against the one that the database holds. */
class MigAceCheckTest {

    static final String BUILT = "s1:ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12";
    static final String OTHER = "s1:cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34cd34";
    static final String FILE = "{\n  \"fingerprint\": \"" + BUILT + "\",\n  \"script\": \"migration-script-pg.sql\",\n  \"ledger-prefix\": \"mig_\",\n  \"format\": 2\n}\n";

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
            + "when c.oid is null then 'no ledger' when not has_table_privilege(c.oid, 'select') then 'no select' else 'there' end "
            + "from (select 1) one left join pg_catalog.pg_namespace s on s.nspname = 'public' "
            + "left join pg_catalog.pg_class c on c.relnamespace = s.oid and c.relname = 'mig_meta'"), database.asked);
        assertEquals(Arrays.asList("select key, value from \"public\".\"mig_meta\" where key in ('fingerprint', 'run', 'phase', 'phase-run')"), database.sent);
        assertEquals(Arrays.asList("ask in autocommit false", "send in autocommit false"), database.log);
    }

    // M9.2-AC-01
    @Test
    void withoutASchemaTheTableIsFoundAsTheConnectionFindsIt() {
        ScriptedDatabase database = holding(BUILT, "done");

        MigAceCheck.forSchema(database.connection()).fingerprintFile(FILE).verify();

        // Without a schema the catalog is asked as the connection finds a table: along its search path.
        assertEquals(Arrays.asList("select case when c.oid is null then 'no ledger' when not has_table_privilege(c.oid, 'select') then 'no select' else 'there' end "
            + "from (select to_regclass('\"mig_meta\"') as oid) c"), database.asked);
        assertEquals(Arrays.asList("select key, value from \"mig_meta\" where key in ('fingerprint', 'run', 'phase', 'phase-run')"), database.sent);
    }

    // M9.2-AC-03
    @Test
    void theSchemaAndThePrefixOfTheLedgerAreNamesOfTheStatementAndNeverPartOfItsText() {
        ScriptedDatabase database = holding(BUILT, "done");

        MigAceCheck.forSchema(database.connection(), "Shop \"A\"").fingerprintFile(FILE.replace("mig_", "shop_ledger_")).verify();

        assertEquals(Arrays.asList("select key, value from \"Shop \"\"A\"\"\".\"shop_ledger_meta\" where key in ('fingerprint', 'run', 'phase', 'phase-run')"), database.sent);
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
            + ", and this build has " + BUILT + ". Run the migration script of this build first.", failure.getMessage());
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

        for (String state : Arrays.asList("finishing ", "finished ")) {
            SchemaOutOfDateException failure = assertThrows(SchemaOutOfDateException.class,
                () -> MigAceCheck.forSchema(inPhase(BUILT, state + BUILT, "done").connection(), "shop").fingerprintFile(older).verify());
            assertEquals("The schema \"shop\" is not at the state of this application: the database holds the fingerprint " + BUILT
                + ", and this build has " + OTHER + ". Run the migration script of this build first.", failure.getMessage());
        }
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
            {FILE.replace("\"format\": 2", "\"format\": 3"), "The fingerprint file of this build has the format 3. This version of MIG-Ace reads the format 2."},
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
        String withList = FILE.replace("  \"format\": 2", "  \"compatible\": [\n    \"" + OTHER + "\",\n    \"s1:" + "0".repeat(64) + "\"\n  ],\n  \"format\": 2");
        String withEmptyList = FILE.replace("  \"format\": 2", "  \"compatible\": [],\n  \"format\": 2");

        MigAceCheck.forSchema(holding(BUILT, "done").connection(), "shop").fingerprintFile(withList).verify();
        MigAceCheck.forSchema(holding(BUILT, "done").connection(), "shop").fingerprintFile(withEmptyList).verify();
        // The fingerprint of the file is its own, not one of the list.
        assertThrows(SchemaOutOfDateException.class, () -> MigAceCheck.forSchema(holding(OTHER, "done").connection(), "shop").fingerprintFile(withList).verify());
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
    void aClassLoaderThatIsNamedIsTheOneThatIsAsked() throws java.io.IOException {
        java.nio.file.Path folder = java.nio.file.Files.createTempDirectory("migace-check");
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
    void theClassLoaderOfTheThreadIsAskedBeforeTheOneOfTheCheckAsAnApplicationServerNeedsIt() throws java.io.IOException {
        java.nio.file.Path folder = java.nio.file.Files.createTempDirectory("migace-check");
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

        assertEquals(Arrays.asList("INFO The schema \"shop\" is up to date: " + BUILT + "."), lines);
    }
}
