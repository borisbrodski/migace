package org.openbrod.migace;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.Map;
import javax.sql.DataSource;

/**
 * Migrating at the start of an application. The build of the application packs the migration script and its
 * fingerprint file; this reads both from the class path, sends the script only to a database that does not hold its
 * fingerprint, and then verifies the schema as {@link MigAceCheck} does.
 *
 * <pre>
 * MigAce.forSchema(dataSource, "public").migrateIfRequired();
 * </pre>
 *
 * <p>Several instances of an application may start at the same time: one runs the script, the others wait at the
 * lock of the script and then find the database up to date.
 */
public final class StartMigration {

    /** Where the build of an application puts its migration script. */
    public static final String RESOURCE = "META-INF/migace/migration-script-pg.sql";

    private final DataSource dataSource;
    private final Connection connection;
    private final String schema;
    private final Map<String, String> parameters = new LinkedHashMap<>();
    private NoticeListener listener;
    private ClassLoader loader;
    private String resource = RESOURCE;
    private String script;
    private String scriptName;
    private String fingerprintFile;
    private MigAce.Veto veto;
    private java.util.function.Function<String, String> environment = System::getenv;
    private boolean instance = true;
    /** How long a start waits for a run of another process that has not ended, in milliseconds, and how often it asks again. */
    private long patience = 60_000;
    private static final long ASKS_AGAIN_AFTER = 250;
    private java.util.function.LongSupplier clock = System::currentTimeMillis;
    private java.util.function.LongConsumer pause = milliseconds -> {
        try {
            Thread.sleep(milliseconds);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    };

    /** The variables of the environment, for a test that plays a pod. */
    StartMigration environment(java.util.function.Function<String, String> variables) {
        this.environment = variables;
        return this;
    }

    /** The caller is the runner as a program, a Job of a deployment, and no instance of the application: its pod carries no marks. */
    StartMigration asAJob() {
        this.instance = false;
        return this;
    }

    StartMigration(DataSource dataSource, Connection connection, String schema) {
        this.dataSource = dataSource;
        this.connection = connection;
        this.schema = schema;
    }

    /** Another place of the script on the class path than {@link #RESOURCE}. Its fingerprint file stands next to it. */
    public StartMigration resource(ClassLoader classLoader, String nameOfTheResource) {
        this.loader = classLoader;
        this.resource = nameOfTheResource;
        return this;
    }

    /**
     * The script, its file name and the text of its fingerprint file, for an application that reads them itself
     * and not from the class path.
     */
    public StartMigration script(String text, String nameOfTheScript, String textOfTheFingerprintFile) {
        this.script = text;
        this.scriptName = nameOfTheScript;
        this.fingerprintFile = textOfTheFingerprintFile;
        return this;
    }

    /** A parameter of the run, as {@link MigAce#parameter(String, String)} takes it. The schema is given already. */
    public StartMigration parameter(String name, String value) {
        parameters.put(name, value);
        return this;
    }

    /** Where the notices of the database go. Without a listener they go to the logging of the JDK. */
    public StartMigration onNotice(NoticeListener noticeListener) {
        this.listener = noticeListener;
        return this;
    }

    /** Asked by {@link #migrateFinish()} behind its mark and before its first part. See {@link MigAce#veto(MigAce.Veto)}. */
    public StartMigration veto(MigAce.Veto asked) {
        this.veto = asked;
        return this;
    }

    /**
     * Allows the migration to install the schema when the database is empty: no ledger of MIG-Ace and no table.
     * Without this call a migration on an empty database changes nothing and fails with a message that says so:
     * an application that is pointed at a wrong, empty database must not quietly build a new schema and start on
     * it without its data. A database with a ledger is migrated as always, with or without this call.
     */
    public StartMigration installIfEmpty() {
        parameters.put("install", "yes");
        return this;
    }

    /**
     * The phase start of an upgrade while older instances of the application still run: the parts of the script that
     * are safe for them. An application that migrates at its own start during a rolling upgrade calls this. Then it
     * verifies: the application of this build may work on a database that is started at its fingerprint.
     */
    public void migrateStart() {
        parameters.put("phase", "start");
        migrateIfRequired();
    }

    /**
     * The phase finish: the parts that break older instances. It is called once, when no older instance is left,
     * by a step of the deployment, never by an application at its start.
     */
    public void migrateFinish() {
        parameters.put("phase", "finish");
        migrateIfRequired();
    }

    /**
     * Sends the script of this build when the database does not hold its fingerprint, then verifies the schema.
     *
     * @throws MigrationFailedException when a part of the script fails, as {@link MigAce#exec(Connection)} throws it
     * @throws SchemaOutOfDateException when the schema is not at the state of this application afterwards
     * @throws SchemaCheckException when the fingerprint file or the database cannot be read
     */
    public void migrateIfRequired() {
        if (script == null) {
            readFromTheClassPath();
        }
        MigAce migration = MigAce.script(script).fingerprintFile(fingerprintFile, scriptName);
        if (schema != null) {
            migration.parameter("schema", schema);
        }
        parameters.forEach(migration::parameter);
        if (listener != null) {
            migration.onNotice(listener);
        }
        migration.veto(veto);
        if (connection != null) {
            migrate(migration, connection);
            return;
        }
        try (Connection own = dataSource.getConnection()) {
            migrate(migration, own);
        } catch (SQLException e) {
            throw new MigrationFailedException(e.getMessage(), e.getSQLState(), false, e);
        }
    }

    private void readFromTheClassPath() {
        script = MigAceCheck.textOf(loader, resource);
        if (script == null) {
            throw new MigrationFailedException("The migration script " + resource + " is not on the class path. "
                + "The build of the application puts it there, with its fingerprint file.", null, true, null);
        }
        scriptName = resource.substring(resource.lastIndexOf('/') + 1);
        String fileResource = MigAce.fingerprintFileOf(resource);
        fingerprintFile = MigAceCheck.textOf(loader, fileResource);
        if (fingerprintFile == null) {
            throw new SchemaCheckException("The fingerprint file " + fileResource + " is not on the class path. "
                + "The build of the application puts it there, next to the migration script.", null);
        }
    }

    private void migrate(MigAce migration, Connection on) {
        migration.exec(on);
        MigAceCheck given = MigAceCheck.forSchema(on, schema).fingerprintFile(fingerprintFile).environment(environment);
        MigAceCheck check = instance ? given : given.asAJob();
        // Another instance that starts at the same time sends the script too. Its run waits for this one and then
        // has nothing to do, but for that moment the database says that a run has not ended. So such a run is
        // waited for, for a time, before the check that counts is made.
        long until = clock.getAsLong() + patience;
        while (true) {
            try {
                check.verifyQuietly();
                return;
            } catch (SchemaOutOfDateException e) {
                if (!e.runHasNotEnded() || clock.getAsLong() >= until) {
                    throw MigAceCheck.reported(e);
                }
                pause.accept(ASKS_AGAIN_AFTER);
            } catch (SchemaCheckException e) {
                throw MigAceCheck.reported(e);
            }
        }
    }

    /** The time for which a start waits for a run of another process, the clock, and the pause between two questions: for a test. */
    StartMigration waiting(long milliseconds, java.util.function.LongSupplier clockOfTheTest, java.util.function.LongConsumer pauseOfTheTest) {
        this.patience = milliseconds;
        this.clock = clockOfTheTest;
        this.pause = pauseOfTheTest;
        return this;
    }
}
