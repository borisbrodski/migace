package org.openbrod.migace;

import java.io.PrintStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The runner as a command of a host: {@code migace-runner <command> [options] [<script file>]}. A command takes its
 * database from a named connection of {@code migace-runner.yaml}, from options or from the environment, says what it
 * will change before it changes it, and never takes a password as an argument.
 */
final class Commands {

    static final String PROGRAM = "migace-runner";
    static final String SCRIPT = "migration-script-pg.sql";

    private static final String[][] SUMMARIES = {
        {"init", "writes an example of the file of connections, " + RunnerFile.NAME + ", into this folder"},
        {"config", "says where each value of the chosen connection comes from; reads no password"},
        {"status", "changes nothing: says what the database is at and what the script would do"},
        {"start", "runs the phase start: the changes that older instances of the application can live with"},
        {"finish", "runs the phase finish: the changes that need every instance to be of the new version"},
        {"migrate", "runs everything in one go, with the application stopped"},
        {"check", "changes nothing: the check that an application makes at its start"},
    };

    private static final String[][] CONNECTION_OPTIONS = {
        {"--connection <name>", "a connection of " + RunnerFile.NAME},
        {"--config <file>", "another file of connections than the one of this folder or of the user"},
        {"--url <jdbc url>", "the address of the database, in place of the one of the connection"},
        {"--user <user>", "the user, in place of the one of the connection"},
        {"--schema <schema>", "the schema, in place of the one of the connection; default: the schema of the session"},
        {"--pooler-in-session-mode", "the connection goes through a pooler that keeps a client in one session; without it a connection through a pooler is refused"},
    };

    private static final String[][] CHANGE_OPTIONS = {
        {"--yes", "does not ask before the change; a run without a keyboard needs it"},
        {"--dry-run", "says which database would change and what the run would do there, and changes nothing"},
        {"--param <name>=<value>", "another parameter of the run; may be given several times"},
        {"--always", "sends the script also when the database holds its fingerprint already"},
        {"--decide-again", "asks the conditions of the parts that a run of this script left out once more, and runs those that have become true"},
    };

    private Commands() {
    }

    static List<String> names() {
        List<String> names = new ArrayList<>();
        for (String[] summary : SUMMARIES) {
            names.add(summary[0]);
        }
        return names;
    }

    /**
     * Whether a first argument starts a call with a command. A word that is no option and no file is meant as a
     * command, also when there is none of that name: the call then says which commands there are.
     */
    static boolean isOne(String first) {
        return first.equals("--help") || !first.startsWith("--") && !first.contains("/") && !first.contains("\\") && !first.contains(".");
    }

    private static String padded(String[][] rows) {
        int width = 0;
        for (String[] row : rows) {
            width = Math.max(width, row[0].length());
        }
        StringBuilder text = new StringBuilder();
        for (String[] row : rows) {
            text.append("  ").append(row[0]);
            for (int space = row[0].length(); space < width + 2; space++) {
                text.append(' ');
            }
            text.append(row[1]).append(System.lineSeparator());
        }
        return text.toString();
    }

    private static String help() {
        String line = System.lineSeparator();
        return PROGRAM + " <command> [options] [<script file>]" + line + line
            + "Commands:" + line + padded(SUMMARIES) + line
            + "\"" + PROGRAM + " <command> --help\" names the options of a command." + line
            + "The database: --connection <name> picks a connection of " + RunnerFile.NAME + "; --url, --user and --schema name it directly; the environment variables" + line
            + "MIGACE_CONNECTION, MIGACE_URL, MIGACE_USER, MIGACE_SCHEMA and MIGACE_PASSWORD do the same. An option wins over the environment, and the" + line
            + "environment over the file. No option takes a password." + line
            + "Exit code: 0 done, 1 refused or failed, 2 wrong use." + line;
    }

    private static String[][] optionsOf(String command) {
        List<String[]> options = new ArrayList<>();
        if (!command.equals("init")) {
            options.addAll(Arrays.asList(CONNECTION_OPTIONS));
        }
        if (Arrays.asList("start", "finish", "migrate").contains(command)) {
            options.addAll(Arrays.asList(CHANGE_OPTIONS));
        }
        if (command.equals("migrate")) {
            options.add(new String[] {"--install", "allows the run to install the schema into an empty database"});
        }
        if (command.equals("start")) {
            options.add(new String[] {"--strict-setup", "in a cluster: fails when the setup is not ready for the phase finish, where it warns otherwise"});
        }
        if (command.equals("start") || command.equals("finish")) {
            options.add(new String[] {"--namespaces <a,b>", "in a cluster: more namespaces whose pods use the schema"});
        }
        if (command.equals("finish")) {
            options.add(new String[] {"--no-cluster-check", "in a cluster: does not ask the cluster whether older instances of the application still run"});
        }
        if (command.equals("check")) {
            options.add(new String[] {"--wait", "runs the check again and again until the database suits the script"});
            options.add(new String[] {"--wait-timeout <s>", "with --wait: gives up after this many seconds, with the exit code 1"});
        }
        if (Arrays.asList("start", "finish", "migrate", "check").contains(command)) {
            options.add(new String[] {"--wait-for-run <s>", command.equals("check") ? "waits at most this many seconds for a run that another process makes; without it the check does not wait"
                : "waits at most this many seconds for a run that another process makes; without it the run waits for as long as it takes"});
        }
        if (command.equals("check") || command.equals("status")) {
            options.add(new String[] {"--output <form>", "json: the result as one JSON object, for a program that reads it"});
        }
        options.add(new String[] {"--help", "this text"});
        return options.toArray(new String[0][]);
    }

    private static boolean takesAScript(String command) {
        return !command.equals("init") && !command.equals("config");
    }

    private static String usageOf(String command) {
        return PROGRAM + " " + command + " [options]" + (takesAScript(command) ? " [<script file>]" : "");
    }

    private static String helpOf(String command) {
        String line = System.lineSeparator();
        String summary = "";
        for (String[] each : SUMMARIES) {
            summary = each[0].equals(command) ? each[1] : summary;
        }
        String example = command.equals("init") ? PROGRAM + " init"
            : PROGRAM + " " + command + " --connection production" + (command.equals("config") ? "" : " " + SCRIPT);
        return usageOf(command) + line + line
            + "  " + summary.substring(0, 1).toUpperCase() + summary.substring(1) + "." + line
            + (takesAScript(command) ? "  Without a script file it is " + SCRIPT + " of this folder." + line : "") + line
            + padded(optionsOf(command)) + line
            + "Example:" + line + "  " + example + line;
    }

    /** The options that a command was given, by their names without the dashes; an option without a value holds "yes". */
    private static final class Given {
        final Map<String, String> options = new LinkedHashMap<>();
        final List<String> parameters = new ArrayList<>();
        String script;
    }

    static int run(String[] args, Main.Host host) {
        PrintStream err = host.err;
        String command = args[0];
        if (command.equals("--help")) {
            host.out.print(help());
            return 0;
        }
        if (!names().contains(command)) {
            err.println("\"" + command + "\" is no command of the runner. The commands: " + String.join(", ", names()) + ".");
            err.print(help());
            return 2;
        }
        Given given = new Given();
        Map<String, Boolean> known = new LinkedHashMap<>();
        for (String[] option : optionsOf(command)) {
            known.put(option[0].split(" ")[0], option[0].contains(" "));
        }
        for (int index = 1; index < args.length; index++) {
            String argument = args[index];
            if (!argument.startsWith("--")) {
                if (!takesAScript(command) || given.script != null) {
                    err.println(command + " takes " + (takesAScript(command) ? "one script file" : "no script file") + ": \"" + argument + "\" is one too many.");
                    err.print(helpOf(command));
                    return 2;
                }
                given.script = argument;
            } else if (!known.containsKey(argument)) {
                err.println(command + " has no option " + argument + ".");
                err.print(helpOf(command));
                return 2;
            } else if (!known.get(argument)) {
                given.options.put(argument.substring(2), "yes");
            } else if (index + 1 == args.length) {
                err.println("The option " + argument + " needs a value.");
                err.print(helpOf(command));
                return 2;
            } else if (argument.equals("--param")) {
                given.parameters.add(args[++index]);
            } else {
                given.options.put(argument.substring(2), args[++index]);
            }
        }
        if (given.options.containsKey("help")) {
            host.out.print(helpOf(command));
            return 0;
        }
        if (command.equals("init")) {
            return init(host);
        }
        try {
            Settings settings = Settings.of(given.options, host.environment, host.here, host.ofTheUser);
            if (command.equals("config")) {
                return config(settings, host);
            }
            return onADatabase(command, given, settings, host);
        } catch (RunnerFile.Refused e) {
            err.println(e.getMessage());
            return 2;
        }
    }

    /** The example that "init" writes: a resource of the runner. Its first connection is one to try at once; the others are comments to copy from. */
    static final String EXAMPLE = "migace-runner.example.yaml";

    /** M9.6-AC-01: the example, into the folder of the run. A file that is there stays. */
    private static int init(Main.Host host) {
        Path file = host.here.resolve(RunnerFile.NAME);
        if (Files.exists(file)) {
            host.err.println(file + " is there already. Nothing was written.");
            return 1;
        }
        try (java.io.InputStream example = Commands.class.getResourceAsStream(EXAMPLE)) {
            Files.copy(example, file);
        } catch (java.io.IOException e) {
            host.err.println(file + " cannot be written: " + e.getMessage());
            return 1;
        }
        host.out.println("Wrote " + file + ". Edit it, then try: " + PROGRAM + " config --connection local");
        return 0;
    }

    private static String shown(Settings.Value<?> value, String text, String otherwise) {
        return value == null ? otherwise : text + (text.endsWith(value.from) ? "" : "  (" + value.from + ")");
    }

    /** M9.6-AC-05: where each value comes from. Of the password only its source is named, and nothing reads it. */
    private static int config(Settings settings, Main.Host host) {
        PrintStream out = host.out;
        out.println("file        " + (settings.file == null ? "none" : settings.file));
        out.println("connection  " + shown(settings.connection, settings.connection == null ? null : settings.connection.value, "none"));
        out.println("url         " + shown(settings.url, settings.url == null ? null : Main.Secrets.hideIn(settings.url.value), "not set: name it with --connection, --url or MIGACE_URL"));
        out.println("user        " + shown(settings.user, settings.user == null ? null : settings.user.value, "not set: the driver takes the user of the system"));
        out.println("schema      " + shown(settings.schema, settings.schema == null ? null : settings.schema.value, "not set: the schema of the session"));
        out.println("password    " + shown(settings.password, settings.password == null ? null : "from " + settings.password.value, "not set: asked for at the keyboard, where there is one"));
        return 0;
    }

    /**
     * M9.6-AC-07: the note for an address of PostgreSQL whose connection may go without encryption to another computer,
     * or nothing. The driver tries encryption by itself and goes on without it where the server offers none, so only
     * {@code sslmode=require} and stronger are sure. The options of the address are passed to the driver as they are.
     */
    static String encryptionNote(String url) {
        String prefix = "jdbc:postgresql://";
        if (!url.startsWith(prefix)) {
            return null;
        }
        String rest = url.substring(prefix.length());
        int question = rest.indexOf('?');
        String options = question < 0 ? "" : rest.substring(question + 1);
        String hosts = (question < 0 ? rest : rest.substring(0, question)).replaceFirst("/.*$", "");
        String mode = null;
        for (String option : options.split("&")) {
            if (option.equals("ssl=true")) {
                return null;
            }
            mode = option.startsWith("sslmode=") ? option : mode;
        }
        if (mode != null && Arrays.asList("sslmode=require", "sslmode=verify-ca", "sslmode=verify-full").contains(mode)) {
            return null;
        }
        for (String each : hosts.split(",")) {
            String host = each.substring(each.indexOf('@') + 1).replaceFirst("(?<!:):\\d+$", "").replaceFirst("^\\[(.*)\\](:\\d+)?$", "$1");
            if (!host.isEmpty() && !Arrays.asList("localhost", "127.0.0.1", "::1").contains(host)) {
                return "note: the connection to " + host + " is not sure to be encrypted (" + (mode == null ? "no sslmode" : mode)
                    + "). Add sslmode=verify-full to the address, and the certificate of the server is checked too.";
            }
        }
        return null;
    }

    /** The commands that go to a database: the three that change it, and the check. */
    private static int onADatabase(String command, Given given, Settings settings, Main.Host host) {
        PrintStream out = host.out;
        PrintStream err = host.err;
        if (settings.url == null) {
            err.println("No database is named. Give --connection <name>, --url <jdbc url>, or the environment variable MIGACE_URL.");
            return 2;
        }
        // Without a name it is the script of the folder of the run, or else the one that the developers put into the download.
        Path script = given.script != null ? host.here.resolve(given.script)
            : Files.isRegularFile(host.here.resolve(SCRIPT)) || host.home == null ? host.here.resolve(SCRIPT) : host.home.resolve(SCRIPT);
        if (!Files.isRegularFile(script)) {
            err.println(given.script != null ? "The script file " + given.script + " is not there."
                : "There is no script: " + (host.home == null ? "the folder of the run has no " : "neither the folder of the run nor " + host.home + " has a ") + SCRIPT
                    + ". Name the file after the options.");
            return 2;
        }
        Main.Call call = new Main.Call();
        call.url = settings.url.value;
        if (given.options.containsKey("url") && !Main.Secrets.hideIn(call.url).equals(call.url)) {
            err.println("The address of --url holds a password. An argument of a command can be read by other users of this computer while the command runs. "
                + "Take it out of the address and give it another way: a file of connections with " + RunnerFile.FOUR_WAYS.substring(RunnerFile.FOUR_WAYS.indexOf("password:")).replaceFirst("\\.$", "")
                + ", or the environment variable " + Main.PASSWORD_VARIABLE + ".");
        }
        String note = encryptionNote(call.url);
        if (note != null) {
            err.println(note);
        }
        call.user = settings.user == null ? null : settings.user.value;
        call.scriptFile = script.toString();
        if (settings.schema != null) {
            call.parameters.put("schema", settings.schema.value);
        }
        for (String parameter : given.parameters) {
            int equals = parameter.indexOf('=');
            if (equals < 1) {
                err.println("--param takes <name>=<value>, not \"" + parameter + "\".");
                return 2;
            }
            call.parameters.put(parameter.substring(0, equals), parameter.substring(equals + 1));
        }
        call.password = passwordOf(settings, host);
        call.always = given.options.containsKey("always");
        call.poolerInSessionMode = given.options.containsKey("pooler-in-session-mode");
        call.strictSetup = given.options.containsKey("strict-setup");
        call.clusterCheck = !given.options.containsKey("no-cluster-check");
        if (given.options.containsKey("namespaces")) {
            call.namespaces.addAll(Arrays.asList(given.options.get("namespaces").split(",")));
        }
        if (given.options.containsKey("install")) {
            call.parameters.put("install", "yes");
        }
        if (given.options.containsKey("decide-again")) {
            call.parameters.put("decide_again", "yes");
        }
        boolean json = given.options.containsKey("output");
        if (json && !given.options.get("output").equals("json")) {
            err.println("--output takes json, not \"" + given.options.get("output") + "\".");
            return 2;
        }
        if (command.equals("status")) {
            return Status.of(call, settings, script, json, host);
        }
        if (given.options.containsKey("wait-for-run")) {
            try {
                call.waitForRun = Long.parseLong(given.options.get("wait-for-run"));
            } catch (NumberFormatException e) {
                err.println("--wait-for-run takes a number of seconds, not \"" + given.options.get("wait-for-run") + "\".");
                return 2;
            }
        }
        if (command.equals("check")) {
            call.check = true;
            call.wait = given.options.containsKey("wait");
            if (given.options.containsKey("wait-timeout")) {
                try {
                    call.waitTimeout = Long.parseLong(given.options.get("wait-timeout"));
                } catch (NumberFormatException e) {
                    err.println("--wait-timeout takes a number of seconds, not \"" + given.options.get("wait-timeout") + "\".");
                    return 2;
                }
            }
            return json ? checkAsJson(call, host) : Main.execute(call, host);
        }
        if (!command.equals("migrate")) {
            call.parameters.put("phase", command);
        }
        // M9.6-AC-09: first, which database of which connection will change. No password is in it.
        boolean dry = given.options.containsKey("dry-run");
        out.println("The " + (command.equals("migrate") ? "full run" : "phase " + command) + " of " + script.getFileName() + (dry ? " would change the database " : " will change the database ")
            + (settings.connection == null ? "" : "of the connection \"" + settings.connection.value + "\": ") + Main.Secrets.hideIn(call.url)
            + ", the schema " + (settings.schema == null ? "of the session" : settings.schema.value)
            + ", as the user " + (call.user == null ? "that the driver takes" : call.user) + ".");
        if (dry) {
            // M7.21-AC-29: the script itself says what it would do, and changes nothing. Nobody is asked.
            return dryRun(call, script, host);
        }
        if (!given.options.containsKey("yes")) {
            if (host.confirm == null) {
                err.println("This run has no keyboard to ask at. Give --yes to let it change the database without the question.");
                return 2;
            }
            // M9.6-AC-12: outside a cluster nobody checks for older instances, and the question says so.
            boolean nobodyChecks = command.equals("finish") && host.environment.get("KUBERNETES_SERVICE_HOST") == null;
            call.toldThatNobodyChecks = nobodyChecks;
            if (!host.confirm.ask((nobodyChecks ? Main.NOBODY_CHECKS + " " : "") + "Go on?")) {
                out.println("Nothing was changed.");
                return 1;
            }
        }
        return Main.execute(call, host);
    }

    /** Sends the script as a dry run and prints what it says. It ends as the run would: with an error where the run would stop. */
    private static int dryRun(Main.Call call, Path script, Main.Host host) {
        Main.Secrets secrets = new Main.Secrets(call.url);
        try (java.sql.Connection connection = Main.connect(call, secrets)) {
            Status.dryRun(connection, new String(Files.readAllBytes(script), java.nio.charset.StandardCharsets.UTF_8), call.parameters, call.poolerInSessionMode).forEach(host.out::println);
            return 0;
        } catch (java.io.IOException e) {
            host.err.println("The script file \"" + script + "\" cannot be read: " + e.getMessage());
            return 2;
        } catch (java.sql.SQLException e) {
            host.err.println(secrets.hide("No connection to the database: " + e.getMessage()));
            return 1;
        } catch (MigrationFailedException e) {
            host.err.println(secrets.hide(e.getMessage()));
            return 1;
        } catch (SecretSource.Refused e) {
            host.err.println(e.getMessage());
            return 1;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            host.err.println("The command that prints the password was interrupted.");
            return 1;
        }
    }

    /** M9.6-AC-11: the check for a program that reads its result: one object, with whether the database suits the script and what the check said. */
    private static int checkAsJson(Main.Call call, Main.Host host) {
        java.io.ByteArrayOutputStream said = new java.io.ByteArrayOutputStream();
        PrintStream both = new PrintStream(said, true);
        Main.Host quiet = new Main.Host(host.environment, both, both);
        quiet.prompt = host.prompt;
        quiet.cluster = host.cluster;
        int code = Main.execute(call, quiet);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("suits", code == 0);
        result.put("message", new String(said.toByteArray(), java.nio.charset.StandardCharsets.UTF_8).trim());
        host.out.println(Status.json(result));
        return code;
    }

    /** The password of the run: from its source at every connect, and the keyboard only once. */
    private static Main.Password passwordOf(Settings settings, Main.Host host) {
        SecretSource.Computer computer = SecretSource.computer(host.environment, host.err, host.prompt);
        if (settings.password == null) {
            // Nobody said where it comes from: asked for where there is a keyboard, as ever. Without one the driver goes without.
            String[] typed = new String[1];
            boolean[] asked = new boolean[1];
            return () -> {
                if (!asked[0]) {
                    asked[0] = true;
                    typed[0] = computer.ask();
                }
                return typed[0];
            };
        }
        SecretSource source = settings.password.value;
        if (source.kind != SecretSource.Kind.ASK) {
            return () -> source.read(computer);
        }
        String[] typed = new String[1];
        return () -> {
            if (typed[0] == null) {
                typed[0] = source.read(computer);
            }
            return typed[0];
        };
    }
}
