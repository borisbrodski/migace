package org.openbrod.migace;

import java.io.Console;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.logging.Handler;
import java.util.logging.LogRecord;
import java.util.logging.Logger;

/**
 * The runner as a program: {@code java -cp migace-runner.jar:<driver>.jar org.openbrod.migace.Main --url <jdbc url> --user <user> <script>}.
 *
 * <p>The password is read from the environment variable MIGACE_PASSWORD, or asked for. It is never an argument.
 */
public final class Main {

    static final String PASSWORD_VARIABLE = "MIGACE_PASSWORD";
    static final String NOBODY_CHECKS = "Nobody checks whether older instances of the application still run: this run is not in a cluster.";

    private static final String USAGE = String.join(System.lineSeparator(),
        "Usage: java -cp migace-runner.jar:<jdbc driver>.jar org.openbrod.migace.Main --url <jdbc url> --user <user> [options] <script file>",
        "       java -cp migace-runner.jar:<jdbc driver>.jar:<application> org.openbrod.migace.Main --url <jdbc url> --user <user> [options] --packed",
        "",
        "  --url <jdbc url>        the address of the database",
        "  --user <user>           the user that runs the migration",
        "  --schema <schema>       the schema of the migration; default: the schema of the session",
        "  --param <name>=<value>  another parameter of the run; may be given several times",
        "  --always                sends the script also when the database holds its fingerprint already",
        "  --pooler-in-session-mode  the connection goes through a pooler that keeps a client in one session; without it a connection through a pooler is refused",
        "  --install               allows the run to install the schema into an empty database; without it a run on an empty database stops",
        "  --decide-again          asks the conditions of the parts that a run of this script left out once more, and runs those that have become true;",
        "                          sends the script also when the database holds its fingerprint already",
        "  --phase <phase>         start or finish, for an upgrade while older instances of the application run; without it the run does everything",
        "  --check                 sends nothing: compares the fingerprint file of the script with the fingerprint that the database holds",
        "  --wait                  sends nothing: runs the check of --check again and again until the database suits the script, and ends then",
        "  --wait-timeout <s>      with --wait: gives up after this many seconds, with the exit code 1; without it the wait has no limit",
        "  --wait-for-run <s>      waits at most this many seconds for a run of the script that another process makes;",
        "                          without it a run waits for as long as it takes, and a check does not wait",
        "  --packed                takes the script and its fingerprint file from the class path, at META-INF/migace/, as an application does at its start",
        "  --namespaces <a,b>      with --phase in a cluster: more namespaces whose pods use the schema, beside the one of this run",
        "  --no-cluster-check      with --phase finish in a cluster: does not ask the cluster whether older instances of the application still run",
        "  --strict-setup          with --phase start in a cluster: fails when the setup is not ready for the phase finish, where it warns otherwise",
        "",
        "The password is read from the environment variable " + PASSWORD_VARIABLE + ". Without it the program asks for it.",
        "Exit code: 0 after success, 1 after a failure of the migration, 2 if the call is wrong.");

    private Main() {
    }

    public static void main(String[] args) {
        Console console = System.console();
        Host host = new Host(System.getenv(), System.out, System.err);
        host.prompt = console == null ? null : () -> new String(console.readPassword("Password: "));
        host.confirm = console == null ? null : question -> saysYes(console.readLine("%s [y/N] ", question));
        System.exit(run(args, host));
    }

    /** Whether what was typed after a question is a yes. Anything else, also nothing at all, is a no. */
    static boolean saysYes(String typed) {
        return typed != null && typed.trim().matches("(?i)y|yes");
    }

    /** Asks the person at the keyboard a question that is answered with yes or no. */
    interface Confirm {
        boolean ask(String question);
    }

    /** What a run has around it: its environment, its outputs, the keyboard where there is one, its folders and the cluster. A test gives its own. */
    static final class Host {
        final Map<String, String> environment;
        final PrintStream out;
        final PrintStream err;
        /** Asks for a password; nothing without a keyboard. */
        PasswordPrompt prompt;
        /** Asks before a change; nothing without a keyboard. */
        Confirm confirm;
        /** The folder of the run, and the folder for the settings of the user. */
        java.nio.file.Path here = Paths.get("").toAbsolutePath();
        java.nio.file.Path ofTheUser;
        /** The folder of the download, where the start script of one started the run: it names it with the property migace.home. */
        java.nio.file.Path home = System.getProperty("migace.home") == null ? null : Paths.get(System.getProperty("migace.home"));
        ClusterApi.OfThePod cluster = variables -> ClusterAccess.ofThePod(variables, ClusterAccess.SERVICE_ACCOUNT);

        Host(Map<String, String> environment, PrintStream out, PrintStream err) {
            this.environment = environment;
            this.out = out;
            this.err = err;
            this.ofTheUser = Settings.folderOfTheUser(environment, System.getProperty("os.name", ""), System.getProperty("user.home", "."));
        }
    }

    /** Gives the password of a connection. It is asked at every connect: a token of a cloud lives for minutes. */
    interface Password {
        String get() throws SecretSource.Refused, InterruptedException;
    }

    /** One run, as its options or its command said it. */
    static final class Call {
        String url;
        String user;
        Password password;
        String scriptFile;
        final Map<String, String> parameters = new LinkedHashMap<>();
        boolean always;
        /** The word of the caller that the pooler of the connection keeps a client in one session. */
        boolean poolerInSessionMode;
        boolean check;
        boolean wait;
        Long waitTimeout;
        /** The seconds for which a run of another process is waited for; nothing: a run waits without a limit, and a check does not wait. */
        Long waitForRun;
        boolean packed;
        boolean clusterCheck = true;
        boolean strictSetup;
        final List<String> namespaces = new ArrayList<>();
        /** The person was told already that nobody checks for older instances: the question before the run said it. */
        boolean toldThatNobodyChecks;
    }

    /** The pause between two checks of a waiting run, in milliseconds. */
    static final long WAIT_PAUSE = 2000;

    /** How a waiting run pauses. A test does not sleep. */
    interface Pause {
        void milliseconds(long millis) throws InterruptedException;
    }

    static Pause pause = Thread::sleep;
    static java.util.function.LongSupplier clock = System::currentTimeMillis;

    /** Asks the person at the keyboard for the password. */
    interface PasswordPrompt {
        String ask();
    }

    static int run(String[] args, Map<String, String> environment, PrintStream out, PrintStream err, PasswordPrompt prompt) {
        Host host = new Host(environment, out, err);
        host.prompt = prompt;
        return run(args, host);
    }

    /** `cluster` opens the API of the cluster for a run in a pod. A test gives recorded answers. */
    static int run(String[] args, Map<String, String> environment, PrintStream out, PrintStream err, PasswordPrompt prompt, ClusterApi.OfThePod cluster) {
        Host host = new Host(environment, out, err);
        host.prompt = prompt;
        host.cluster = cluster;
        return run(args, host);
    }

    /**
     * A call with a command (`migace-runner start ...`) is the one of a host; a call with options alone is the program
     * as it was before the commands came, and stays what it was.
     */
    static int run(String[] args, Host host) {
        if (args.length > 0 && Commands.isOne(args[0])) {
            return Commands.run(args, host);
        }
        Map<String, String> environment = host.environment;
        PrintStream out = host.out;
        PrintStream err = host.err;
        PasswordPrompt prompt = host.prompt;
        String url = null;
        String user = null;
        String scriptFile = null;
        Map<String, String> parameters = new LinkedHashMap<>();
        boolean always = false;
        boolean poolerInSessionMode = false;
        boolean check = false;
        boolean wait = false;
        Long waitTimeout = null;
        Long waitForRun = null;
        boolean packed = false;
        boolean clusterCheck = true;
        boolean strictSetup = false;
        List<String> namespaces = new ArrayList<>();
        for (int index = 0; index < args.length; index++) {
            String argument = args[index];
            String value = index + 1 < args.length ? args[index + 1] : null;
            if (argument.equals("--url") && value != null) {
                url = value;
                index++;
            } else if (argument.equals("--user") && value != null) {
                user = value;
                index++;
            } else if (argument.equals("--schema") && value != null) {
                parameters.put("schema", value);
                index++;
            } else if (argument.equals("--param") && value != null && value.contains("=")) {
                parameters.put(value.substring(0, value.indexOf('=')), value.substring(value.indexOf('=') + 1));
                index++;
            } else if (argument.equals("--phase") && value != null) {
                if (!value.equals("start") && !value.equals("finish") && !value.equals("all")) {
                    err.println("--phase takes start, finish or all, not \"" + value + "\".");
                    err.println(USAGE);
                    return 2;
                }
                parameters.put("phase", value);
                index++;
            } else if (argument.equals("--namespaces") && value != null) {
                for (String namespace : value.split(",")) {
                    namespaces.add(namespace.trim());
                }
                index++;
            } else if (argument.equals("--no-cluster-check")) {
                clusterCheck = false;
            } else if (argument.equals("--strict-setup")) {
                strictSetup = true;
            } else if (argument.equals("--always")) {
                always = true;
            } else if (argument.equals("--pooler-in-session-mode")) {
                poolerInSessionMode = true;
            } else if (argument.equals("--install")) {
                parameters.put("install", "yes");
            } else if (argument.equals("--decide-again")) {
                parameters.put("decide_again", "yes");
            } else if (argument.equals("--check")) {
                check = true;
            } else if (argument.equals("--wait")) {
                // To wait is to check until the check passes.
                wait = true;
                check = true;
            } else if (argument.equals("--wait-timeout") && value != null) {
                if (!value.matches("\\d{1,9}")) {
                    err.println("--wait-timeout takes a number of seconds, not \"" + value + "\".");
                    err.println(USAGE);
                    return 2;
                }
                waitTimeout = Long.parseLong(value);
                index++;
            } else if (argument.equals("--wait-for-run") && value != null) {
                if (!value.matches("\\d{1,9}")) {
                    err.println("--wait-for-run takes a number of seconds, not \"" + value + "\".");
                    err.println(USAGE);
                    return 2;
                }
                waitForRun = Long.parseLong(value);
                index++;
            } else if (argument.equals("--packed")) {
                packed = true;
            } else if (!argument.startsWith("--") && scriptFile == null) {
                scriptFile = argument;
            } else {
                err.println("Unknown or incomplete option: " + (argument.startsWith("--") ? argument : "a second script file"));
                err.println(USAGE);
                return 2;
            }
        }
        // The packed script is sent only when it is required, and a check sends nothing: neither goes with --always.
        if (url == null || user == null || packed == (scriptFile != null) || always && (packed || check) || waitTimeout != null && !wait) {
            err.println(USAGE);
            return 2;
        }
        String given = environment.get(PASSWORD_VARIABLE);
        String password = given == null && prompt != null ? prompt.ask() : given;
        Call call = new Call();
        call.url = url;
        call.user = user;
        call.password = () -> password;
        call.scriptFile = scriptFile;
        call.parameters.putAll(parameters);
        call.always = always;
        call.poolerInSessionMode = poolerInSessionMode;
        call.check = check;
        call.wait = wait;
        call.waitTimeout = waitTimeout;
        call.waitForRun = waitForRun;
        call.packed = packed;
        call.clusterCheck = clusterCheck;
        call.strictSetup = strictSetup;
        call.namespaces.addAll(namespaces);
        return execute(call, host);
    }

    /** Connects with the password of the call, which is read now, and lets `secrets` know it. */
    static Connection connect(Call call, Secrets secrets) throws SQLException, SecretSource.Refused, InterruptedException {
        String password = call.password.get();
        secrets.know(password);
        Properties properties = new Properties();
        if (call.user != null) {
            properties.setProperty("user", call.user);
        }
        if (password != null) {
            properties.setProperty("password", password);
        }
        return DriverManager.getConnection(call.url, properties);
    }

    static int execute(Call call, Host host) {
        Map<String, String> environment = host.environment;
        PrintStream out = host.out;
        PrintStream err = host.err;
        ClusterApi.OfThePod cluster = host.cluster;
        String url = call.url;
        String scriptFile = call.scriptFile;
        Map<String, String> parameters = call.parameters;
        boolean always = call.always;
        boolean check = call.check;
        boolean wait = call.wait;
        Long waitTimeout = call.waitTimeout;
        java.time.Duration waitForRun = call.waitForRun == null ? null : java.time.Duration.ofSeconds(call.waitForRun);
        java.util.function.LongConsumer shortPause = milliseconds -> {
            try {
                pause.milliseconds(milliseconds);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        };
        boolean packed = call.packed;
        boolean clusterCheck = call.clusterCheck;
        boolean strictSetup = call.strictSetup;
        List<String> namespaces = call.namespaces;
        Secrets secrets = new Secrets(url);
        String schema = parameters.get("schema");
        // The check says in its log that the schema is up to date. Here that line belongs to the output of the program.
        Logger log = Logger.getLogger(MigAceCheck.class.getName());
        Handler toOutput = new Handler() {
            @Override public void publish(LogRecord line) {
                out.println(line.getMessage());
            }

            @Override public void flush() {
            }

            @Override public void close() {
            }
        };
        boolean toParents = log.getUseParentHandlers();
        log.addHandler(toOutput);
        log.setUseParentHandlers(false);
        try {
            if (check) {
                String file = null;
                if (!packed) {
                    java.nio.file.Path fingerprintFile = Paths.get(MigAce.fingerprintFileOf(scriptFile));
                    if (!Files.exists(fingerprintFile)) {
                        err.println("The fingerprint file " + fingerprintFile + " is not there. mig compile writes it next to the script.");
                        return 1;
                    }
                    file = new String(Files.readAllBytes(fingerprintFile), StandardCharsets.UTF_8);
                }
                // A waiting run is the init container of a pod whose database somebody else migrates: it holds the pod back
                // until the database suits the script, and says what it sees. It needs no right but to read the meta table.
                long started = clock.getAsLong();
                String seen = null;
                while (true) {
                    String now;
                    try (Connection connection = connect(call, secrets)) {
                        // The program is a step of a deployment, no instance of the application: in a pod it carries no marks.
                        MigAceCheck asked = MigAceCheck.forSchema(connection, schema).fingerprintFile(file).environment(environment::get).asAJob();
                        if (waitForRun != null) {
                            asked.waitForRun(waitForRun).waiting(clock, shortPause, out::println);
                        }
                        asked.verifyQuietly();
                        return 0;
                    } catch (SQLException | SchemaCheckException e) {
                        if (!wait) {
                            throw e;
                        }
                        now = secrets.hide((e instanceof SQLException ? "No connection to the database: " : "") + e.getMessage());
                    }
                    if (!now.equals(seen)) {
                        out.println((seen == null ? "Waiting until the database suits this release. Now: " : "Still waiting. Now: ") + now);
                        seen = now;
                    }
                    long waited = (clock.getAsLong() - started) / 1000;
                    if (waitTimeout != null && waited >= waitTimeout) {
                        err.println("Waited " + waited + " s, and the database does not suit this release: " + now);
                        return 1;
                    }
                    pause.milliseconds(WAIT_PAUSE);
                }
            }
            // In a cluster, a run of one phase looks at the pods of its setup. The setup and the fingerprint are those of the fingerprint file.
            String phase = parameters.get("phase");
            boolean inCluster = environment.get("KUBERNETES_SERVICE_HOST") != null;
            java.nio.file.Path besideTheScript = packed ? null : Paths.get(MigAce.fingerprintFileOf(scriptFile));
            Cluster asked = new Cluster(environment, cluster, namespaces,
                packed ? MigAceCheck.textOf(Thread.currentThread().getContextClassLoader(), MigAceCheck.RESOURCE)
                    : Files.exists(besideTheScript) ? new String(Files.readAllBytes(besideTheScript), StandardCharsets.UTF_8) : null);
            MigAce.Veto veto = null;
            if ("finish".equals(phase) && !inCluster) {
                if (!call.toldThatNobodyChecks) {
                    out.println(NOBODY_CHECKS);
                }
            } else if ("finish".equals(phase) && !clusterCheck) {
                out.println("The cluster is not asked whether older instances of the application still run: --no-cluster-check.");
            } else if ("finish".equals(phase)) {
                veto = () -> {
                    String refusal = asked.look().refusal();
                    return refusal == null ? null : ("The phase finish does not go on, and its mark is taken back: "
                        + "the cluster does not show that every instance of the application runs this release.\n" + refusal).replace("\n", System.lineSeparator());
                };
            } else if ("start".equals(phase) && inCluster) {
                // A mistake of the setup shows here, before the phase finish needs the answer of the cluster.
                List<String> problems = asked.look().setup;
                for (String problem : problems) {
                    err.println(((strictSetup ? "The setup is not ready for the phase finish: " : "warning: the phase finish would stop for this: ") + problem).replace("\n", System.lineSeparator()));
                }
                if (strictSetup && !problems.isEmpty()) {
                    return 1;
                }
            }
            if (packed) {
                try (Connection connection = connect(call, secrets)) {
                    StartMigration start = MigAce.forSchema(connection, schema).onNotice(out::println).veto(veto).environment(environment::get).asAJob();
                    if (call.poolerInSessionMode) {
                        start.poolerInSessionMode();
                    }
                    if (waitForRun != null) {
                        start.waitForRun(waitForRun);
                    }
                    parameters.forEach((name, value) -> {
                        if (!name.equals("schema")) {
                            start.parameter(name, value);
                        }
                    });
                    start.migrateIfRequired();
                }
                return 0;
            }
            MigAce migration = MigAce.script(new String(Files.readAllBytes(Paths.get(scriptFile)), StandardCharsets.UTF_8)).onNotice(out::println);
            parameters.forEach(migration::parameter);
            // The build writes the fingerprint file next to the script. With it the database is asked first.
            java.nio.file.Path fingerprintFile = Paths.get(MigAce.fingerprintFileOf(scriptFile));
            if (Files.exists(fingerprintFile)) {
                migration.fingerprintFile(new String(Files.readAllBytes(fingerprintFile), StandardCharsets.UTF_8), Paths.get(scriptFile).getFileName().toString());
            }
            if (always) {
                migration.always();
            }
            if (call.poolerInSessionMode) {
                migration.poolerInSessionMode();
            }
            migration.veto(veto);
            try (Connection connection = connect(call, secrets)) {
                if (Files.exists(fingerprintFile)) {
                    // A run of another process holds the lock of the schema: this run waits for it here, where it can say so.
                    MigAceCheck lock = MigAceCheck.forSchema(connection, schema).fingerprintFile(new String(Files.readAllBytes(fingerprintFile), StandardCharsets.UTF_8));
                    (waitForRun == null ? lock.waitForRunWithoutALimit() : lock.waitForRun(waitForRun)).waiting(clock, shortPause, out::println).waitForARunToEnd(connection);
                }
                migration.exec(connection);
            }
            return 0;
        } catch (IOException e) {
            err.println("The script file \"" + scriptFile + "\" cannot be read: " + e.getMessage());
            return 2;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            err.println("The wait was interrupted.");
            return 1;
        } catch (SQLException e) {
            err.println(secrets.hide("No connection to the database: " + e.getMessage()));
            return 1;
        } catch (MigrationFailedException | SchemaCheckException e) {
            err.println(secrets.hide(e.getMessage()));
            return 1;
        } catch (SecretSource.Refused e) {
            // The password could not be had: no connection was tried.
            err.println(e.getMessage());
            return 1;
        } finally {
            log.removeHandler(toOutput);
            log.setUseParentHandlers(toParents);
        }
    }

    /** What a run in a pod asks its cluster: the pods of its setup, in its namespace and in those it was given. */
    private static final class Cluster {
        private final Map<String, String> environment;
        private final ClusterApi.OfThePod cluster;
        private final List<String> more;
        private final String fingerprintFile;

        Cluster(Map<String, String> environment, ClusterApi.OfThePod cluster, List<String> more, String fingerprintFile) {
            this.environment = environment;
            this.cluster = cluster;
            this.more = more;
            this.fingerprintFile = fingerprintFile;
        }

        /** Never an exception: what keeps the run from asking is a finding of the setup, and no information means no finish. */
        ClusterCheck.Findings look() {
            ClusterCheck.Findings none = new ClusterCheck.Findings();
            String unknown = ", so the run cannot tell which pods use the schema. ";
            try {
                if (fingerprintFile == null) {
                    none.setup.add("The script has no fingerprint file next to it" + unknown + "mig compile writes the file.");
                    return none;
                }
                FingerprintFile file = FingerprintFile.read(fingerprintFile, "This runner");
                if (file.name == null) {
                    none.setup.add("The fingerprint file of the script names no setup" + unknown + "Set \"name\" in migace.yaml.");
                    return none;
                }
                ClusterApi api = cluster.open(environment);
                List<String> namespaces = new ArrayList<>();
                namespaces.add(api.namespace());
                for (String namespace : more) {
                    if (!namespaces.contains(namespace)) {
                        namespaces.add(namespace);
                    }
                }
                return new ClusterCheck(api, namespaces, file).look();
            } catch (FingerprintFile.Unreadable e) {
                none.setup.add("The fingerprint file of the script " + e.getMessage());
            } catch (IOException e) {
                none.setup.add("The API of the cluster cannot be reached: " + e.getMessage().replaceAll("\\.$", "") + ".");
            }
            return none;
        }
    }

    /** Takes passwords out of a text before it is printed: the given one, and one that stands inside the address of the database. */
    static final class Secrets {
        private final String url;
        /** Every password that the run used: a source may give another one at the next connect. */
        private final List<String> passwords = new ArrayList<>();

        Secrets(String url) {
            this.url = url;
        }

        void know(String password) {
            if (password != null && !password.isEmpty() && !passwords.contains(password)) {
                passwords.add(password);
            }
        }

        String hide(String text) {
            String hidden = text.replace(url, hideIn(url));
            for (String password : passwords) {
                hidden = hidden.replace(password, "***");
            }
            return hideIn(hidden);
        }

        static String hideIn(String text) {
            return text
                .replaceAll("(?i)(password=)[^&;\\s]*", "$1***")
                .replaceAll("(://[^/:@\\s]*:)[^@/\\s]*@", "$1***@");
        }
    }
}
