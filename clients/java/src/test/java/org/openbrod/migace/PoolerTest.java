package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Arrays;
import java.util.Collections;
import org.junit.jupiter.api.Test;

/**
 * M7.30-AC-03, M7.32-AC-15: a migration does not go through a pooler. When a connection begins, the server tells the
 * driver the number of the process that serves it; a pooler answers that itself, with a number of its own. The server
 * says who really serves the session. With a real session the two are the same.
 */
class PoolerTest {

    private static final String SCRIPT = "-- @migace script format=3\nselect 1\n;\n";
    private static final String QUESTION = "select pg_backend_pid()";

    /** A database whose driver was told one process number, and whose server names another or the same. */
    private static ScriptedDatabase database(int told, int served) {
        ScriptedDatabase database = new ScriptedDatabase();
        database.told = told;
        ScriptedDatabase.Answer answer = new ScriptedDatabase.Answer();
        answer.rows.add(Collections.singletonList(served));
        database.answersTo.put(QUESTION, answer);
        return database;
    }

    @Test
    void aConnectionWhoseServerNamesTheProcessThatTheDriverWasToldIsDirectAndTheScriptIsSent() {
        ScriptedDatabase database = database(4711, 4711);

        MigAce.script(SCRIPT).exec(database.connection());

        assertEquals(Arrays.asList(QUESTION, "select 1"), database.sent);
    }

    @Test
    void aConnectionThroughAPoolerIsRefusedBeforeTheFirstStatementWithWhatToDo() {
        ScriptedDatabase database = database(1234567, 4711);

        MigrationFailedException failure = assertThrows(MigrationFailedException.class, () -> MigAce.script(SCRIPT).parameter("schema", "public").exec(database.connection()));

        assertEquals("This connection goes through a pooler: the server serves it with the process 4711, and the pooler named 1234567 when the connection began. "
            + "A command of MIG-Ace takes a direct connection to PostgreSQL, because a pooler can give each of its statements another session of the server, and the settings of a run would stay in a session that an application gets. "
            + "Nothing was sent. Take the address of the server itself; in Kubernetes that is the init container with the address of the database. "
            + "Where the data source of the application leads through a pooler, give the migration a connection of its own with migrateThrough(direct). "
            + "A pooler in session mode keeps a client in one session and is safe: say so with --pooler-in-session-mode, or poolerInSessionMode().", failure.getMessage());
        assertEquals("MA006", failure.getSqlState());
        assertTrue(failure.throughAPooler());
        // Not a parameter, not a statement of the script: a setting would stay in a session of the pool.
        assertEquals(Collections.singletonList(QUESTION), database.sent);
    }

    @Test
    void aDryRunAndEveryOtherRunOfTheScriptIsRefusedTheSameWay() {
        ScriptedDatabase database = database(1234567, 4711);

        assertThrows(MigrationFailedException.class, () -> MigAce.script(SCRIPT).parameter("dry_run", "yes").exec(database.connection()));

        assertEquals(Collections.singletonList(QUESTION), database.sent);
    }

    @Test
    void withTheWordThatThePoolerIsInSessionModeTheRunGoesOnAndAsksNothing() {
        ScriptedDatabase database = database(1234567, 4711);

        MigAce.script(SCRIPT).poolerInSessionMode().exec(database.connection());

        assertEquals(Collections.singletonList("select 1"), database.sent);
    }

    @Test
    void aDriverThatDoesNotSayWhichProcessItWasToldGivesNoSignAndTheRunGoesOn() {
        ScriptedDatabase database = new ScriptedDatabase();

        MigAce.script(SCRIPT).exec(database.connection());

        assertEquals(Collections.singletonList("select 1"), database.sent);
    }
}
