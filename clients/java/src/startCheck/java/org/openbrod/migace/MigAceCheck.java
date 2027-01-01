package org.openbrod.migace;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import javax.sql.DataSource;

/**
 * The check at the start of an application: is the schema at the state that this application was built for?
 *
 * <p>The build of the application packs the migration script and its fingerprint file. The check reads the
 * fingerprint from that file and the one that the last run without a failure stored in the database, and throws
 * when they differ.
 *
 * <pre>
 * MigAceCheck.forSchema(dataSource, "public").verify();
 * </pre>
 *
 * <p>It sends two statements that only read: a question to the catalog, whether the meta table of the ledger is there
 * and may be read, and then a {@code select} on that table. It sets nothing in the session, changes nothing and sets
 * no savepoint. A schema without a ledger fails no statement, so a transaction of the caller stays usable. The
 * application needs {@code usage} on the schema and {@code select} on that table, and no more.
 */
public final class MigAceCheck {

    /** Where the build of an application puts the fingerprint file of its migration script. */
    public static final String RESOURCE = "META-INF/migace/migration-script-pg.json";

    /** The variable through which a pod template hands the label of its setup to the container. */
    static final String SETUP = "MIGACE_SETUP";
    /** The variable through which a pod template hands the fingerprint of its annotation to the container. */
    static final String FINGERPRINT = "MIGACE_FINGERPRINT";

    private static final System.Logger LOG = System.getLogger(MigAceCheck.class.getName());

    /** The keys of the meta table that the check reads. */
    private static final java.util.List<String> KEYS = java.util.Arrays.asList("fingerprint", "run", "phase", "phase-run", "release", "migrated-at", "releases");

    private final DataSource dataSource;
    private final Connection connection;
    private final String schema;
    private ClassLoader loader;
    private String resource = RESOURCE;
    private String fingerprintFile;
    private java.util.function.Function<String, String> environment = System::getenv;
    private boolean instance = true;
    /** How long the check waits for a run of another process: nothing by default, and {@code null} inside means without a limit. */
    private boolean waits;
    private java.time.Duration patience;
    /** How often a waiting check asks for the lock again, in milliseconds, and how often it says that it waits. */
    private static final long ASKS_AGAIN_AFTER = 100;
    private static final long SAYS_AGAIN_AFTER = 60_000;
    private java.util.function.LongSupplier clock = System::currentTimeMillis;
    private java.util.function.LongConsumer pause = milliseconds -> {
        try {
            Thread.sleep(milliseconds);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    };
    private java.util.function.Consumer<String> waitingSaid = line -> LOG.log(System.Logger.Level.INFO, line);

    private MigAceCheck(DataSource dataSource, Connection connection, String schema) {
        this.dataSource = dataSource;
        this.connection = connection;
        this.schema = schema;
    }

    /**
     * A check of the given schema, on a connection of the data source. The connection is closed afterwards.
     * Without a schema, the check looks where the connection finds its tables.
     */
    public static MigAceCheck forSchema(DataSource dataSource, String schema) {
        return new MigAceCheck(dataSource, null, schema);
    }

    /** A check of the schema in which the connection finds its tables. The connection is closed afterwards. */
    public static MigAceCheck forSchema(DataSource dataSource) {
        return new MigAceCheck(dataSource, null, null);
    }

    /** A check of the given schema on the connection. The connection stays open and keeps its settings. */
    public static MigAceCheck forSchema(Connection connection, String schema) {
        return new MigAceCheck(null, connection, schema);
    }

    /** A check of the schema in which the connection finds its tables. The connection stays open and keeps its settings. */
    public static MigAceCheck forSchema(Connection connection) {
        return new MigAceCheck(null, connection, null);
    }

    /** Another place of the fingerprint file on the class path than {@link #RESOURCE}. */
    public MigAceCheck resource(ClassLoader classLoader, String nameOfTheResource) {
        this.loader = classLoader;
        this.resource = nameOfTheResource;
        return this;
    }

    /** The text of the fingerprint file, for an application that reads the file itself. Without a text, the file of the class path is read. */
    public MigAceCheck fingerprintFile(String text) {
        this.fingerprintFile = text;
        return this;
    }

    /** The variables of the environment, for a test that plays a pod. */
    MigAceCheck environment(java.util.function.Function<String, String> variables) {
        this.environment = variables;
        return this;
    }

    /**
     * The caller is no instance of the application: a Job that migrates or checks, as a step of a deployment. Its pod
     * carries no marks, and the phase finish does not count it, so nothing is asked of its pod.
     */
    MigAceCheck asAJob() {
        this.instance = false;
        return this;
    }

    /**
     * Compares the fingerprint of the build with the one that the database holds, and returns when they are equal.
     * A failure is written to the logger of the platform first, as one line at the level of an error: in the log of
     * an application the exception itself can stand at the end of a long stack trace.
     *
     * @throws SchemaOutOfDateException when the schema is not at the state of this application
     * @throws SchemaCheckException when the fingerprint file or the database cannot be read
     */
    public void verify() {
        try {
            verifyQuietly();
        } catch (SchemaCheckException e) {
            throw reported(e);
        }
    }

    /**
     * Writes the message of a failed check to the log, and gives the failure back to be thrown. In the log of an
     * application a failure of the start is a long stack trace, with this message somewhere in it: one line of its
     * own says it first. What a database says can have several lines; in the log it is one.
     */
    static <E extends SchemaCheckException> E reported(E failure) {
        LOG.log(System.Logger.Level.ERROR, failure.getMessage().replaceAll("\\s*\\R\\s*", " "));
        return failure;
    }

    /**
     * Lets the check wait for a run of the migration script that another process makes, for at most the given time.
     * Without this call the check does not wait: it fails and says that a run has not ended.
     *
     * <p>Whether a run is going on is said by the lock of the run, which the database takes away when the session of
     * the run ends, however it ends. The check asks for that lock with the call that does not block, gives it back in
     * the same statement, and asks again after a short pause. It does not wait inside a transaction of the caller: a
     * transaction that stays open holds up an index that the run builds without blocking writes.
     */
    public MigAceCheck waitForRun(java.time.Duration atMost) {
        this.waits = true;
        this.patience = atMost;
        return this;
    }

    /** Waits for a run of another process for as long as it takes: for the start of an application that migrates. */
    MigAceCheck waitForRunWithoutALimit() {
        this.waits = true;
        this.patience = null;
        return this;
    }

    /** The clock, the pause between two questions and where the lines of a waiting check go: for a test, and for a caller that prints them. */
    MigAceCheck waiting(java.util.function.LongSupplier clockOfTheCaller, java.util.function.LongConsumer pauseOfTheCaller, java.util.function.Consumer<String> said) {
        this.clock = clockOfTheCaller;
        this.pause = pauseOfTheCaller;
        this.waitingSaid = said;
        return this;
    }

    /** The check for a caller that reports a failure itself, as the program of the runner does: it prints the message, and waits and asks again. */
    void verifyQuietly() {
        FingerprintFile file;
        String table;
        try {
            file = FingerprintFile.read(fingerprintFile != null ? fingerprintFile : textOfTheResource(), "This version of MIG-Ace");
            table = file.ledgerPrefix() + "meta";
        } catch (FingerprintFile.Unreadable e) {
            throw new SchemaCheckException("The fingerprint file of this build " + e.getMessage(), null);
        }
        proveTheMarks(file);
        Waiting waiting = new Waiting();
        while (true) {
            Held held = held(table);
            try {
                judge(file.fingerprint, file.releaseOf(file.fingerprint), held);
                break;
            } catch (SchemaOutOfDateException e) {
                if (!e.runHasNotEnded() || !waits) {
                    throw onAReplica(held, e);
                }
                String where = where(held.running());
                if (held.inATransaction) {
                    throw new SchemaOutOfDateException("A run of the migration script on the schema " + name() + " has not ended" + where + ". "
                        + "The check does not wait for it here: its connection is inside a transaction of the caller, and a transaction that stays open holds up an index that the run builds. "
                        + "Start the application again when the migration has finished.", true);
                }
                waiting.once(where, this::holderOfTheLock);
            }
        }
        LOG.log(System.Logger.Level.INFO, "The schema " + name() + " is up to date: " + file.fingerprint + ".");
    }

    private static String counted(long number, String thing) {
        return number + " " + thing + (number == 1 ? "" : "s");
    }

    /** One wait for a run of another process: it says that it waits when it begins and then once a minute, and it ends at the limit of the caller. */
    private final class Waiting {
        private final long began = clock.getAsLong();
        private long said = -1;

        /** Called each time the run is found to be going on: says what is to say, gives up at the limit, or pauses. */
        void once(String where, java.util.function.Supplier<String> holder) {
            long now = clock.getAsLong();
            if (patience != null && now - began >= patience.toMillis()) {
                throw new SchemaOutOfDateException("A run of the migration script on the schema " + name() + " has not ended after " + counted(patience.toMillis() / 1000, "second")
                    + " of waiting" + where + ". Start the application again when the migration has finished.", true);
            }
            if (said < 0) {
                waitingSaid.accept("Waiting for the end of a run of the migration script on the schema " + name() + where + ".");
                said = now;
            } else if (now - said >= SAYS_AGAIN_AFTER) {
                waitingSaid.accept("Still waiting for the end of a run of the migration script on the schema " + name() + ", for " + counted((now - began) / 60_000, "minute") + where + "."
                    + holder.get());
                said = now;
            }
            pause.accept(ASKS_AGAIN_AFTER);
        }
    }

    /**
     * Waits until no run of a migration script holds the lock of the schema: for a caller that is about to send a
     * script itself. A run holds the lock from its first statement on, before it has marked anything, so here the lock
     * is asked for without a look at the marks. Inside a transaction of the caller nothing is waited for.
     */
    void waitForARunToEnd(Connection on) throws SQLException {
        if (!on.getAutoCommit()) {
            return;
        }
        Waiting waiting = new Waiting();
        while (true) {
            try (Statement statement = on.createStatement()) {
                if (!runGoingOn(statement)) {
                    return;
                }
            }
            String where = "";
            try {
                where = where(ask(on, FingerprintFile.read(fingerprintFile != null ? fingerprintFile : textOfTheResource(), "This version of MIG-Ace").ledgerPrefix() + "meta").running());
            } catch (FingerprintFile.Unreadable | SQLException e) {
                // Where the run is, is for the line only. The check that follows the script says what is wrong with the file or the database.
            }
            waiting.once(where, () -> holderOfTheLock(on));
        }
    }

    /**
     * What a wait says about the session that holds the lock of a run: how long it has been idle, and from five minutes
     * on what that may mean. The words are an expression of SQL, the one that the migration script uses when it waits
     * itself; a test of the script holds the two together.
     */
    static final String HOLDER_OF_THE_LOCK = "case when (a.state) like 'idle%' then format(' The session that holds the lock (process %s) has been idle for %s%s', l.pid, case when (extract(epoch from clock_timestamp() - a.state_change)) >= 120 then floor((extract(epoch from clock_timestamp() - a.state_change)) / 60)::bigint::text || ' minutes' when (extract(epoch from clock_timestamp() - a.state_change)) >= 60 then '1 minute' when floor(extract(epoch from clock_timestamp() - a.state_change))::bigint = 1 then '1 second' else floor(extract(epoch from clock_timestamp() - a.state_change))::bigint::text || ' seconds' end, case when (extract(epoch from clock_timestamp() - a.state_change)) >= 300 then ': the run may be over, and its lock left behind in a pooler, which keeps a session open when its client has gone. This wait goes on. Look at that session, and end it if no run belongs to it.' else '.' end) else '' end";

    /** What the database sees of the session that holds the lock of a run, for the line of a wait. Nothing where it does not say: the wait goes on either way. */
    private String holderOfTheLock(Connection on) {
        try (Statement statement = on.createStatement()) {
            statement.execute("select coalesce(max(" + HOLDER_OF_THE_LOCK + "), '') from pg_locks l left join pg_stat_activity a on a.pid = l.pid"
                + " where l.locktype = 'advisory' and l.granted and l.mode = 'ExclusiveLock' and l.database = (select oid from pg_database where datname = current_database())"
                + " and l.classid = 1296648001 and l.objsubid = 1 and l.objid = (select s.oid from pg_catalog.pg_namespace s where s.nspname = "
                + (schema == null ? "current_schema()" : text(schema)) + ")");
            try (ResultSet holder = statement.getResultSet()) {
                String said = holder.next() ? holder.getString(1) : null;
                return said == null ? "" : said;
            }
        } catch (SQLException e) {
            return "";
        }
    }

    private String holderOfTheLock() {
        try {
            if (connection != null) {
                return holderOfTheLock(connection);
            }
            try (Connection own = dataSource.getConnection()) {
                return holderOfTheLock(own);
            }
        } catch (SQLException e) {
            return "";
        }
    }

    /** Whether a run holds the lock of the schema. One statement that does not block: got, the lock is given back at once, and nothing of it stays. */
    private boolean runGoingOn(Statement statement) throws SQLException {
        statement.execute("select case when pg_try_advisory_lock_shared(k.key) then not pg_advisory_unlock_shared(k.key) else true end"
            + " from (select (1296648001::bigint << 32) | s.oid::bigint as key from pg_catalog.pg_namespace s where s.nspname = "
            + (schema == null ? "current_schema()" : text(schema)) + ") k");
        try (ResultSet lock = statement.getResultSet()) {
            return lock.next() && lock.getBoolean(1);
        }
    }

    /**
     * In a cluster, an application with rolling upgrades proves the marks of its own pod. The phase finish of an
     * upgrade asks the cluster which pods of the setup still run an older script, and it can only trust marks that
     * say the truth. The pod template hands its label and its annotation to the container as two variables; a pod
     * without them, of another setup, or with the fingerprint of another build does not start.
     */
    private void proveTheMarks(FingerprintFile file) {
        if (!instance || !file.rolling || environment.apply("KUBERNETES_SERVICE_HOST") == null) {
            return;
        }
        String helpers = " The helpers of the chart of MIG-Ace write the marks into a pod template: migace.podLabels, migace.podAnnotations and migace.env.";
        if (file.name == null) {
            throw new SchemaCheckException("The fingerprint file of this build names no setup. A project with rolling upgrades that runs in a cluster "
                + "sets \"name\" in migace.yaml: the pods of the setup carry it as a label.", null);
        }
        String setup = environment.apply(SETUP);
        String fingerprint = environment.apply(FINGERPRINT);
        if (setup == null || setup.isEmpty()) {
            throw new SchemaCheckException("The variable " + SETUP + " is not set: the pod does not say which setup it belongs to." + helpers, null);
        }
        if (fingerprint == null || fingerprint.isEmpty()) {
            throw new SchemaCheckException("The variable " + FINGERPRINT + " is not set: the pod does not say which migration script its image holds." + helpers, null);
        }
        if (!setup.equals(file.name)) {
            throw new SchemaCheckException("The variable " + SETUP + " names the setup \"" + setup + "\", and this build is of the setup \"" + file.name + "\"." + helpers, null);
        }
        if (!fingerprint.equals(file.fingerprint)) {
            throw new SchemaCheckException("The variable " + FINGERPRINT + " names " + fingerprint + ", and the migration script of this build has " + file.fingerprint
                + ": the pod template carries the fingerprint of another build." + helpers, null);
        }
    }

    /** The schema, as the messages name it. */
    private String name() {
        return schema == null ? "of the connection" : quoted(schema);
    }

    private static String quoted(String name) {
        return "\"" + name.replace("\"", "\"\"") + "\"";
    }

    private String textOfTheResource() {
        String text = textOf(loader, resource);
        if (text == null) {
            throw new SchemaCheckException("The fingerprint file " + resource + " is not on the class path. "
                + "The build of the application puts it there, next to the migration script.", null);
        }
        return text;
    }

    /**
     * The text of a resource of the class path, or nothing when it is not there. Without a class loader, the one of
     * the thread is asked, which sees the application in an application server, and else the one of this class.
     */
    static String textOf(ClassLoader classLoader, String resource) {
        ClassLoader context = Thread.currentThread().getContextClassLoader();
        ClassLoader from = classLoader != null ? classLoader : context != null ? context : MigAceCheck.class.getClassLoader();
        try (InputStream input = from.getResourceAsStream(resource)) {
            if (input == null) {
                return null;
            }
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            input.transferTo(bytes);
            return new String(bytes.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new SchemaCheckException("The resource " + resource + " cannot be read: " + e.getMessage(), e);
        }
    }

    /** The fingerprint and the state of the last run that the meta table holds; nothing for one that it does not hold. */
    private Held held(String table) {
        try {
            if (connection != null) {
                return read(connection, table);
            }
            try (Connection own = dataSource.getConnection()) {
                return read(own, table);
            }
        } catch (SQLException e) {
            throw new SchemaCheckException("The fingerprint of the schema " + name() + " cannot be read: " + e.getMessage(), e);
        }
    }

    /**
     * What the catalog says about the meta table ({@code there}, {@code empty}, {@code no ledger}, {@code no usage} or
     * {@code no select}), and what the table holds under the keys of the check, in their order. Nothing is judged.
     */
    static final class Held {
        final String ledger;
        final String[] values;
        /**
         * Whether a run holds the lock of the schema. Asked only when a mark of the table says that a run is going on:
         * the lock is the truth, and a mark without it is of a run that died.
         */
        boolean runGoingOn;
        /** Whether the connection of the question is inside a transaction of the caller. */
        boolean inATransaction;
        /** Whether the server only reads: a replica, which may be behind its primary, and on which no migration runs. */
        boolean replica;

        Held(String ledger, String[] values) {
            this.ledger = ledger;
            this.values = values;
        }

        /** The mark of a run that says it is going on, of the whole run or of a phase; nothing where neither says so. */
        String running() {
            for (int key : new int[] {1, 3}) {
                if (values[key] != null && values[key].startsWith("running")) {
                    return values[key];
                }
            }
            return null;
        }
    }

    /** For a caller that describes a database and judges nothing, such as the status of the runner: asked on the connection of the check. */
    Held look(String table) throws SQLException {
        return ask(connection, table);
    }

    private Held read(Connection on, String table) throws SQLException {
        Held held = ask(on, table);
        try {
            judgeTheLedger(held.ledger, table);
        } catch (SchemaOutOfDateException e) {
            throw onAReplica(held, e);
        }
        return held;
    }

    /**
     * What a replica holds may be the state of a moment ago, and nothing that a message says to run can run there.
     * So the message of a schema that is out of date says first that the server is a replica.
     */
    private static SchemaOutOfDateException onAReplica(Held held, SchemaOutOfDateException found) {
        if (!held.replica) {
            return found;
        }
        return new SchemaOutOfDateException("This server is a replica: it only reads, and it may be behind its primary. The migration script cannot run here. "
            + "Wait until the replica has caught up, or look at the primary. What the replica holds now: " + found.getMessage(), found.runHasNotEnded());
    }

    private Held ask(Connection on, String table) throws SQLException {
        String[] held = new String[KEYS.size()];
        try (Statement statement = on.createStatement()) {
            // A statement that fails inside a transaction ends the transaction of the caller, and the check sets no
            // savepoint to go back to. So it asks first, and reads the table only when it is there and may be read.
            statement.execute(question(table));
            boolean replica;
            try (ResultSet answer = statement.getResultSet()) {
                answer.next();
                String ledger = answer.getString(1);
                replica = answer.getBoolean(2);
                if (!"there".equals(ledger)) {
                    Held nothing = new Held(ledger, held);
                    nothing.replica = replica;
                    return nothing;
                }
            }
            statement.execute("select key, value from " + (schema == null ? "" : quoted(schema) + ".") + quoted(table) + " where key in ('" + String.join("', '", KEYS) + "')");
            try (ResultSet rows = statement.getResultSet()) {
                while (rows.next()) {
                    int key = KEYS.indexOf(rows.getString(1));
                    if (key >= 0) {
                        held[key] = rows.getString(2);
                    }
                }
            }
            Held answer = new Held("there", held);
            answer.inATransaction = !on.getAutoCommit();
            answer.replica = replica;
            if (answer.running() != null) {
                // The lock of a run lives on the primary. A replica cannot be asked for it, so there the mark counts.
                answer.runGoingOn = replica || runGoingOn(statement);
            }
            return answer;
        }
    }

    /**
     * The question to the catalog: whether the meta table is there, whether the user of the connection may read
     * it, and whether the server only reads. It names the schema and the table as texts and reads tables of the catalog only, so it fails for neither a
     * schema nor a table that is not there. Without a schema the table is looked up as the connection finds a table,
     * along its search path; {@code to_regclass} gives nothing for a name that is not found.
     */
    private String question(String table) {
        // A schema without the table and without any table, view or sequence is empty: nothing was ever installed there.
        String namespace = schema == null ? "(select n.oid from pg_catalog.pg_namespace n where n.nspname = current_schema())" : "s.oid";
        String ofTheTable = "when c.oid is null then case when exists (select 1 from pg_catalog.pg_class k where k.relnamespace = " + namespace
            + " and k.relkind in ('r', 'p', 'v', 'm', 'S', 'f')) then 'no ledger' else 'empty' end"
            + " when not has_table_privilege(c.oid, 'select') then 'no select' else 'there' ";
        if (schema == null) {
            return "select case " + ofTheTable + "end, pg_is_in_recovery() from (select to_regclass(" + text(quoted(table)) + ") as oid) c";
        }
        return "select case when s.oid is null then 'no ledger' when not has_schema_privilege(s.oid, 'usage') then 'no usage' " + ofTheTable
            + "end, pg_is_in_recovery() from (select 1) one left join pg_catalog.pg_namespace s on s.nspname = " + text(schema)
            + " left join pg_catalog.pg_class c on c.relnamespace = s.oid and c.relname = " + text(table);
    }

    private static String text(String value) {
        return "'" + value.replace("'", "''") + "'";
    }

    /** Returns when the ledger is there and may be read. */
    private void judgeTheLedger(String answer, String table) {
        if ("there".equals(answer)) {
            return;
        }
        if ("empty".equals(answer)) {
            // An install is a decision of the caller: an application that is pointed at a wrong, empty database must not build a new one.
            throw new SchemaOutOfDateException("The schema " + name() + " is empty: it has no ledger of MIG-Ace and no table. "
                + "Nothing is installed there unless the caller allows it: MigAce.forSchema(...).installIfEmpty().migrateIfRequired() in the application, "
                + "or the runner with --install.");
        }
        if ("no ledger".equals(answer)) {
            // The table or the schema is not there: no script of MIG-Ace has run on this schema.
            throw new SchemaOutOfDateException("The schema " + name() + " has no ledger of MIG-Ace: its table " + table + " is not there. "
                + "Run the migration script of this build first.");
        }
        throw new SchemaCheckException("The fingerprint of the schema " + name() + " cannot be read: the user of the connection has "
            + ("no usage".equals(answer) ? "no usage on the schema" : "no select on the table " + table)
            + ". The check needs usage on the schema and select on its table " + table + ".", null);
    }

    /**
     * What the meta table holds of each key, in the order of {@link #KEYS}.
     *
     * <p>A run that does everything, with the application stopped, writes its state under {@code run}: one that
     * failed or has not ended leaves a schema that no release may work on. A script with phases keeps under
     * {@code phase} how far a rolling upgrade is: {@code started}, {@code finishing} or {@code finished}, with a
     * fingerprint. While an upgrade is started, {@code fingerprint} is still that of the release before, so that its
     * instances go on; from the mark {@code finishing} on it is that of the new release. The state of a run of one
     * phase is under {@code phase-run}.
     */
    private void judge(String built, String releaseOfTheBuild, Held asked) {
        String[] held = asked.values;
        String fingerprint = held[0];
        String run = held[1] == null ? "" : held[1];
        String phase = held[2];
        String phaseRun = held[3] == null ? "" : held[3];
        if (run.startsWith("failed")) {
            throw new SchemaOutOfDateException("The last run of the migration script on the schema " + name() + " failed" + where(run) + ". "
                + "Repair what that run reported, then run the migration script of this build.");
        }
        if (run.startsWith("no lock")) {
            throw new SchemaOutOfDateException("The last run of the migration script on the schema " + name() + " gave up at a lock" + where(run) + ". "
                + "Nothing is wrong with the database: run the migration script of this build again when the table is free.");
        }
        if (run.startsWith("no session")) {
            throw new SchemaOutOfDateException("The last run of the migration script on the schema " + name() + " did not reach its own session on the primary" + where(run) + ". "
                + "Nothing is wrong with the database: run the migration script of this build again, on a connection to the server itself.");
        }
        if (run.startsWith("running")) {
            if (!asked.runGoingOn) {
                throw died("The last run of the migration script", run, "run the migration script of this build");
            }
            throw new SchemaOutOfDateException("A run of the migration script on the schema " + name() + " has not ended" + where(run) + ". "
                + "Wait for its end. If it was interrupted, run the migration script of this build again.", true);
        }
        // The release that the database is finished at or finishing, and the release that it is started at.
        if (built.equals(fingerprint) || ("started " + built).equals(phase)) {
            return;
        }
        // From the mark of the phase finish on, the fingerprint is that of the new release, and an older one does not start:
        // the phase finish may have removed what it needs. That holds while the phase runs, and after it failed.
        if (phase != null && phase.startsWith("finishing ")) {
            throw new SchemaOutOfDateException("The schema " + name() + " is being finished at " + phase.substring("finishing ".length())
                + ": the phase finish of that migration script has begun" + (phaseRun.startsWith("failed") ? ", and it failed" + where(phaseRun) : "") + ". "
                + "This build has " + built + ". A release that is older than the one that is being finished does not start any more: "
                + "the phase finish may already have removed what it needs.");
        }
        // The phase start of the next release may be on its way: then it is not this fingerprint that is wrong.
        // A database that a script without phases left has no state of a phase yet, and its first phase start may fail too.
        if (phaseRun.startsWith("running")) {
            if (!asked.runGoingOn) {
                throw died("The phase start of a migration script", phaseRun, "run the phase start of the migration script of this build");
            }
            throw new SchemaOutOfDateException("The phase start of a migration script on the schema " + name() + " has not ended" + where(phaseRun) + ". "
                + "This application starts when the phase start of its script has ended.", true);
        }
        if (phaseRun.startsWith("no lock")) {
            throw new SchemaOutOfDateException("The phase start of a migration script on the schema " + name() + " gave up at a lock" + where(phaseRun) + ". "
                + "Nothing is wrong with the database: run the phase start of the migration script of this build again when the table is free.");
        }
        if (phaseRun.startsWith("no session")) {
            throw new SchemaOutOfDateException("The phase start of a migration script on the schema " + name() + " did not reach its own session on the primary" + where(phaseRun) + ". "
                + "Nothing is wrong with the database: run the phase start of the migration script of this build again, on a connection to the server itself.");
        }
        if (phaseRun.startsWith("failed")) {
            throw new SchemaOutOfDateException("The phase start of a migration script on the schema " + name() + " failed" + where(phaseRun) + ". "
                + "Repair what that run reported, then run the phase start of the migration script of this build.");
        }
        if (fingerprint == null) {
            throw new SchemaOutOfDateException("The schema " + name() + " holds no fingerprint: no run of a migration script has ended there without a failure. "
                + "Run the migration script of this build first.");
        }
        throw new SchemaOutOfDateException(anotherState(fingerprint, held[4], held[5], held[6], built, releaseOfTheBuild));
    }

    /**
     * What to say of a database that is at another state than this build. Since the ledger format 5 a database says
     * which release it is at and which releases its script knows as older, so the check can often tell which of the
     * two is behind. Where it cannot, it says both possibilities. A release is named with its fingerprint, never alone.
     */
    private String anotherState(String fingerprint, String release, String migratedAt, String olderReleases, String built, String releaseOfTheBuild) {
        java.util.Map<String, String> older = new java.util.LinkedHashMap<>();
        for (String each : olderReleases == null ? new String[0] : olderReleases.split(", ")) {
            int space = each.lastIndexOf(' ');
            if (space > 0) {
                older.put(each.substring(space + 1), each.substring(0, space));
            }
        }
        boolean between = release != null && release.startsWith("after ");
        String database = release == null ? null
            : (between ? "This database is at a build after release " + release.substring("after ".length()) : "This database is at release " + release)
                + " (" + fingerprint + (migratedAt != null && migratedAt.length() >= 10 ? "), migrated on " + migratedAt.substring(0, 10) : ")");
        if (database != null && older.containsKey(built)) {
            return database + ". This build is release " + older.get(built) + " (" + built
                + (between ? "), which is older. Start the build that this database was migrated with or a later one." : "), which is older. Start release " + release + " or a later one.");
        }
        // A build at a release that the script of the database does not know as older came after it. A database that
        // names its release and no release before it is at the first release of its project: every other release is later.
        if (database != null && releaseOfTheBuild != null) {
            return database + ". This build is release " + releaseOfTheBuild + " (" + built + "), which is newer. Run the migration script of this build first.";
        }
        return "The schema " + name() + " is not at the state of this application: the database holds the fingerprint " + fingerprint
            + ", and this build has " + built + ". Which of the two is the newer one, they do not say. "
            + "If this build is newer, run its migration script first. If the database is newer, start the build that it was migrated with, or a later one.";
    }

    /** A mark says that a run is going on, and nobody holds the lock of the run: the run is over, and it could not say so. */
    private SchemaOutOfDateException died(String what, String state, String toDo) {
        return new SchemaOutOfDateException(what + " on the schema " + name() + " ended without a word" + where(state) + ". "
            + "Its session was lost, or its process was stopped. Nothing is wrong with what it left: " + toDo + ", and it goes on there.");
    }

    /** The snippet and the part of a state such as {@code failed: <snippet>, part <part>}, as the end of a sentence. */
    private static String where(String state) {
        return state != null && state.contains(": ") ? state.substring(state.indexOf(": ")) : "";
    }
}
