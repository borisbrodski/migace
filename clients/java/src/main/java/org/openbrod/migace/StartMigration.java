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
    private boolean poolerInSessionMode;
    /** How long a start waits for a run of another process that has not ended: without a limit, unless the caller sets one. */
    private java.time.Duration patience;
    private java.util.function.LongSupplier clock = System::currentTimeMillis;
    private java.util.function.LongConsumer pause = milliseconds -> {
        try {
            Thread.sleep(milliseconds);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    };

    /** The connection of the migration, when it is not the one of the application: a data source, or a connection of the caller. */
    private DataSource migrationSource;
    private Connection migrationConnection;

    /**
     * A connection for the migration apart from the one of the application. A migration needs one real session on the
     * server that takes writes. When the data source of the application leads through a pooler in transaction mode
     * or to a proxy that sends statements to several servers, give a data source here that leads to the primary
     * itself: the script runs through it, and the schema is checked through the connection of the application,
     * which is the one that the application will work with. The connection is opened for the run and closed after it.
     */
    public StartMigration migrateThrough(DataSource direct) {
        this.migrationSource = direct;
        this.migrationConnection = null;
        return this;
    }

    /** The same with a connection that the caller opened and closes. It is in autocommit mode, as the driver gives it. */
    public StartMigration migrateThrough(Connection direct) {
        this.migrationConnection = direct;
        this.migrationSource = null;
        return this;
    }

    /** The variables of the environment, for a test that plays a pod. */
    StartMigration environment(java.util.function.Function<String, String> variables) {
        this.environment = variables;
        return this;
    }

    /** The caller is the runner as a program, a Job of a deployment, and no instance of the application: its pod carries no marks. */
    /**
     * The word of the caller that the pooler of the connection is in session mode: it keeps a client in one session of
     * the server, which is safe. Without it a migration through a pooler is refused, and only the check goes through.
     */
    public StartMigration poolerInSessionMode() {
        this.poolerInSessionMode = true;
        return this;
    }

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
     * The word of a person, not of an application at its start: sends the script also to a database that holds its
     * fingerprint, and lets it ask once more the conditions of the parts that a run of this script left out. A part
     * whose condition has become true runs. {@link #migrateIfRequired()} never does this: a script decides a condition
     * once for a database, so that every instance of an application finds the same.
     */
    public void migrateDecidingAgain() {
        parameters.put("decide_again", "yes");
        try {
            migrateIfRequired();
        } finally {
            parameters.remove("decide_again");
        }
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
        if (poolerInSessionMode) {
            migration.poolerInSessionMode();
        }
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

    /** Migrates through the connection of the migration, if the caller gave one, and checks through `on`, the connection of the application. */
    private void migrate(MigAce migration, Connection on) {
        if (migrationConnection != null) {
            migrate(migration, on, migrationConnection);
        } else if (migrationSource != null) {
            Connection direct;
            try {
                direct = migrationSource.getConnection();
            } catch (SQLException e) {
                throw new MigrationFailedException("The connection for the migration, which is not the one of the application, cannot be opened: " + e.getMessage(), e.getSQLState(), false, e);
            }
            try (Connection opened = direct) {
                migrate(migration, on, opened);
            } catch (SQLException e) {
                throw new MigrationFailedException(e.getMessage(), e.getSQLState(), false, e);
            }
        } else {
            migrate(migration, on, on);
        }
    }

    private void migrate(MigAce migration, Connection on, Connection through) {
        MigAceCheck given = MigAceCheck.forSchema(on, schema).fingerprintFile(fingerprintFile).environment(environment);
        MigAceCheck check = instance ? given : given.asAJob();
        // A run of another instance may be going on: of an instance that started at the same time, or of a step of the
        // deployment. The start waits for it by the lock of the run, for as long as it takes or as long as the caller
        // allows, and then judges what the database holds.
        (patience == null ? check.waitForRunWithoutALimit() : check.waitForRun(patience)).waiting(clock, pause, this::say);
        try {
            check.waitForARunToEnd(through);
            try {
                migration.exec(through);
            } catch (MigrationFailedException refusal) {
                if (!refusal.databaseHasBeenFurther()) {
                    throw refusal;
                }
                checkInPlaceOfMigrating(check, refusal);
                return;
            }
            check.verifyQuietly();
        } catch (SchemaCheckException e) {
            throw MigAceCheck.reported(e);
        } catch (SQLException e) {
            throw new MigrationFailedException(e.getMessage(), e.getSQLState(), false, e);
        }
    }

    /**
     * The database has been further than the script of this build, and the script changed nothing. The database does
     * not go back, so this build starts only where the later release is still compatible with it: in a rolling
     * upgrade before its phase finish, where the older version is meant to run. Whether that is so, the check says.
     */
    private void checkInPlaceOfMigrating(MigAceCheck check, MigrationFailedException refusal) {
        try {
            check.verifyQuietly();
        } catch (SchemaCheckException notForThisBuild) {
            refusal.addSuppressed(notForThisBuild);
            throw refusal;
        }
        say("The migration script of this build did not run, and the schema suits this build as it is. " + refusal.getMessage());
    }

    private void say(String line) {
        if (listener != null) {
            listener.notice(line);
        } else {
            System.getLogger(StartMigration.class.getName()).log(System.Logger.Level.INFO, line);
        }
    }

    /**
     * The longest time for which the start waits for a run of the migration script that another process makes. Without
     * this call it waits for as long as that run takes: waiting is no failure. After the time the start fails, and its
     * message says that the application is to be started again when the migration has finished.
     */
    public StartMigration waitForRun(java.time.Duration atMost) {
        this.patience = atMost;
        return this;
    }

    /** The clock and the pause between two questions for the lock of a run: for a test. */
    StartMigration waiting(java.util.function.LongSupplier clockOfTheTest, java.util.function.LongConsumer pauseOfTheTest) {
        this.clock = clockOfTheTest;
        this.pause = pauseOfTheTest;
        return this;
    }
}
