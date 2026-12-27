package org.openbrod.migace;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.List;
import java.util.Map;

/**
 * What a run of the runner connects to, and where each value comes from: an option wins over the environment, and the
 * environment over the file of connections. The password has no option.
 */
final class Settings {

    /** A value with the place it comes from, in words for the person. */
    static final class Value<T> {
        final T value;
        final String from;

        Value(T value, String from) {
            this.value = value;
            this.from = from;
        }
    }

    /** The file of connections that was read, as a path; nothing where the run needs none or has none. */
    final String file;
    /** The connection of the file that the run takes; nothing where the address comes from an option or the environment. */
    final Value<String> connection;
    final Value<String> url;
    final Value<String> user;
    final Value<String> schema;
    /** Where the password comes from; nothing where nobody said: then it is asked for at the keyboard, where there is one. */
    final Value<SecretSource> password;

    private Settings(String file, Value<String> connection, Value<String> url, Value<String> user, Value<String> schema, Value<SecretSource> password) {
        this.file = file;
        this.connection = connection;
        this.url = url;
        this.user = user;
        this.schema = schema;
        this.password = password;
    }

    /** The folder for the settings of a user: the one of the desktop on Linux and macOS, the one of applications on Windows. */
    static Path folderOfTheUser(Map<String, String> environment, String system, String home) {
        String roaming = environment.get("APPDATA");
        if (system.startsWith("Windows") && roaming != null && !roaming.isEmpty()) {
            return Paths.get(roaming, "migace");
        }
        String configured = environment.get("XDG_CONFIG_HOME");
        return configured != null && !configured.isEmpty() ? Paths.get(configured, "migace") : Paths.get(home, ".config", "migace");
    }

    /** What the message of a mistake in the file ends with: a command for one connection stops at a mistake in another. */
    static final String AS_A_WHOLE = "The file is read as a whole: a mistake in one connection stops every command, also a command for another connection.";

    /**
     * {@code options} holds the options {@code url}, {@code user}, {@code schema}, {@code connection} and {@code config}
     * that were given. {@code here} is the folder of the run.
     */
    static Settings of(Map<String, String> options, Map<String, String> environment, Path here, Path ofTheUser) throws RunnerFile.Refused {
        Value<String> named = first(options, "connection", environment, "MIGACE_CONNECTION");
        Value<String> address = first(options, "url", environment, "MIGACE_URL");
        Value<String> user = first(options, "user", environment, "MIGACE_USER");
        Value<String> schema = first(options, "schema", environment, "MIGACE_SCHEMA");
        String variable = environment.get(Main.PASSWORD_VARIABLE);
        Value<SecretSource> password = variable == null || variable.isEmpty() ? null
            : new Value<>(SecretSource.env(Main.PASSWORD_VARIABLE), "the environment variable " + Main.PASSWORD_VARIABLE);
        // A run that names its database itself takes nothing of a connection of the file, unless it names that one too.
        if (address != null && named == null) {
            return new Settings(null, null, address, user, schema, password);
        }
        Path inTheFolder = here.resolve(RunnerFile.NAME);
        Path ofUser = ofTheUser.resolve(RunnerFile.NAME);
        String option = options.get("config");
        Path path = option != null ? here.resolve(option) : Files.exists(inTheFolder) ? inTheFolder : Files.exists(ofUser) ? ofUser : null;
        if (path == null) {
            if (named == null) {
                return new Settings(null, null, null, user, schema, password);
            }
            throw new RunnerFile.Refused("--connection " + named.value + " needs a file of connections, and there is none: neither " + inTheFolder + " nor " + ofUser
                + ". \"migace-runner init\" writes one.");
        }
        String shown = option != null ? option : path.equals(inTheFolder) ? RunnerFile.NAME : path.toString();
        String text = textOf(path);
        RunnerFile file;
        try {
            file = RunnerFile.read(shown, text);
        } catch (RunnerFile.Refused e) {
            throw new RunnerFile.Refused(e.getMessage() + " " + AS_A_WHOLE);
        }
        if (named == null) {
            List<String> names = file.names();
            if (names.isEmpty()) {
                throw new RunnerFile.Refused(shown + " has no connection yet. Add one under \"connections:\"; \"migace-runner init\" writes an example into an empty folder.");
            }
            if (names.size() != 1) {
                throw new RunnerFile.Refused(shown + " has " + names.size() + " connections: " + String.join(", ", names)
                    + ". Name one: --connection <name>, or the environment variable MIGACE_CONNECTION.");
            }
            named = new Value<>(names.get(0), "the only connection of " + shown);
        }
        RunnerFile.NamedConnection connection = file.connection(named.value);
        return new Settings(path.toString(), named,
            address != null ? address : new Value<>(connection.url, connection.from("url")),
            user != null || connection.user == null ? user : new Value<>(connection.user, connection.from("user")),
            schema != null || connection.schema == null ? schema : new Value<>(connection.schema, connection.from("schema")),
            password != null || connection.password == null ? password : new Value<>(connection.password, connection.from("password")));
    }

    private static Value<String> first(Map<String, String> options, String option, Map<String, String> environment, String variable) {
        if (options.get(option) != null) {
            return new Value<>(options.get(option), "the option --" + option);
        }
        String value = environment.get(variable);
        return value == null || value.isEmpty() ? null : new Value<>(value, "the environment variable " + variable);
    }

    private static String textOf(Path path) throws RunnerFile.Refused {
        try {
            return new String(Files.readAllBytes(path), StandardCharsets.UTF_8);
        } catch (NoSuchFileException e) {
            throw new RunnerFile.Refused("The file " + path + " cannot be read: it is not there.");
        } catch (IOException e) {
            throw new RunnerFile.Refused("The file " + path + " cannot be read: " + e.getMessage());
        }
    }
}
