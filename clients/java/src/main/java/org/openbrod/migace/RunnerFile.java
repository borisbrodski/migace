package org.openbrod.migace;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The file of connections of the runner, {@code migace-runner.yaml}: every database that a host upgrades, by a name,
 * with its address, its user, its schema and the place where its password comes from. No password stands in it.
 */
final class RunnerFile {

    static final String NAME = "migace-runner.yaml";

    static final String FOUR_WAYS = "Say where it comes from: password: { file: <path> }, password: { env: <variable> }, "
        + "password: { command: [<program>, <argument>] } or password: ask.";

    private static final List<String> KEYS = Arrays.asList("url", "user", "schema", "password");
    private static final String A_COMMAND = "A command is a list of a program and its arguments, and no shell reads it: command: [vault, kv, get, -field=password, secret/bookshop].";

    /** The file cannot be used. The message names the file, and the line where one is meant. */
    static final class Refused extends Exception {
        private static final long serialVersionUID = 1L;

        Refused(String message) {
            super(message);
        }
    }

    /** One connection of the file. A value that the file does not give is null. */
    static final class NamedConnection {
        final String name;
        final String url;
        final String user;
        final String schema;
        final SecretSource password;
        private final String file;
        private final Map<String, Integer> lines;

        NamedConnection(String name, String url, String user, String schema, SecretSource password, String file, Map<String, Integer> lines) {
            this.name = name;
            this.url = url;
            this.user = user;
            this.schema = schema;
            this.password = password;
            this.file = file;
            this.lines = lines;
        }

        /** Where a value of the connection stands: the file and the line. */
        String from(String key) {
            return file + ":" + lines.get(key);
        }
    }

    private final String shown;
    private final Map<String, NamedConnection> connections = new LinkedHashMap<>();

    private RunnerFile(String shown) {
        this.shown = shown;
    }

    List<String> names() {
        return new ArrayList<>(connections.keySet());
    }

    NamedConnection connection(String name) throws Refused {
        NamedConnection found = connections.get(name);
        if (found == null) {
            throw new Refused(shown + " has no connection \"" + name + "\". "
                + (connections.isEmpty() ? "It has no connection at all." : "Its connections: " + String.join(", ", connections.keySet()) + "."));
        }
        return found;
    }

    /** {@code shown} is the path of the file as the messages name it. */
    static RunnerFile read(String shown, String text) throws Refused {
        RunnerFile file = new RunnerFile(shown);
        SmallYaml.Mapping root;
        try {
            root = SmallYaml.read(text);
        } catch (SmallYaml.Unreadable e) {
            throw new Refused(shown + ":" + e.line + ": " + e.getMessage().replaceFirst("^line \\d+: ", ""));
        }
        for (String key : root.entries.keySet()) {
            if (!key.equals("connections")) {
                throw file.at(root.lineOf(key), "\"" + key + "\" is no key of this file. The keys: connections.");
            }
        }
        SmallYaml.Node connections = root.entries.get("connections");
        if (connections instanceof SmallYaml.Mapping) {
            SmallYaml.Mapping named = (SmallYaml.Mapping) connections;
            for (Map.Entry<String, SmallYaml.Node> entry : named.entries.entrySet()) {
                file.connections.put(entry.getKey(), file.connectionOf(entry.getKey(), named.lineOf(entry.getKey()), entry.getValue()));
            }
        } else if (connections != null && !isEmpty(connections)) {
            throw file.at(connections.line, "\"connections\" is a mapping of names to connections.");
        }
        return file;
    }

    private static boolean isEmpty(SmallYaml.Node node) {
        return node instanceof SmallYaml.Text && ((SmallYaml.Text) node).value.isEmpty() && !((SmallYaml.Text) node).quoted;
    }

    private Refused at(int line, String message) {
        return new Refused(shown + ":" + line + ": " + message);
    }

    private NamedConnection connectionOf(String name, int line, SmallYaml.Node node) throws Refused {
        if (!(node instanceof SmallYaml.Mapping)) {
            throw at(line, "the connection \"" + name + "\" is a mapping with the keys " + String.join(", ", KEYS) + ".");
        }
        SmallYaml.Mapping mapping = (SmallYaml.Mapping) node;
        Map<String, Integer> lines = new LinkedHashMap<>();
        for (String key : mapping.entries.keySet()) {
            if (!KEYS.contains(key)) {
                throw at(mapping.lineOf(key), "\"" + key + "\" is no key of a connection. The keys: " + String.join(", ", KEYS) + ".");
            }
            lines.put(key, mapping.lineOf(key));
        }
        String url = text(mapping, "url", "");
        if (url == null) {
            throw at(line, "the connection \"" + name + "\" has no url: the address of its database, such as jdbc:postgresql://db.example.org:5432/bookshop.");
        }
        if (!Main.Secrets.hideIn(url).equals(url)) {
            throw at(mapping.lineOf("url"), "the address holds a password. A password does not stand in this file. " + FOUR_WAYS);
        }
        return new NamedConnection(name, url, text(mapping, "user", ""), text(mapping, "schema", ""), passwordOf(mapping), shown, lines);
    }

    /** The text under a key, or nothing where the key is not there or has no value. */
    private String text(SmallYaml.Mapping mapping, String key, String what) throws Refused {
        SmallYaml.Node node = mapping.entries.get(key);
        if (node == null || isEmpty(node)) {
            return null;
        }
        if (!(node instanceof SmallYaml.Text)) {
            throw at(mapping.lineOf(key), "\"" + key + "\" is a text" + (what.isEmpty() ? "." : ": " + what + "."));
        }
        return ((SmallYaml.Text) node).value;
    }

    private SecretSource passwordOf(SmallYaml.Mapping connection) throws Refused {
        SmallYaml.Node node = connection.entries.get("password");
        if (node == null || isEmpty(node)) {
            return null;
        }
        int line = connection.lineOf("password");
        if (node instanceof SmallYaml.Text && !((SmallYaml.Text) node).quoted && ((SmallYaml.Text) node).value.equals("ask")) {
            return SecretSource.ask();
        }
        if (!(node instanceof SmallYaml.Mapping)) {
            throw at(line, "a password does not stand in this file. " + FOUR_WAYS);
        }
        SmallYaml.Mapping source = (SmallYaml.Mapping) node;
        for (String key : source.entries.keySet()) {
            if (!Arrays.asList("file", "env", "command").contains(key)) {
                throw at(source.lineOf(key), "\"" + key + "\" says no source of a password. " + FOUR_WAYS);
            }
        }
        if (source.entries.size() != 1) {
            throw at(line, "a password has one source, and this one names " + source.entries.size() + ". " + FOUR_WAYS);
        }
        if (source.entries.containsKey("file")) {
            return SecretSource.file(required(source, "file", "the path of a file that holds the password and nothing else"));
        }
        if (source.entries.containsKey("env")) {
            return SecretSource.env(required(source, "env", "the name of an environment variable"));
        }
        SmallYaml.Node command = source.entries.get("command");
        if (!(command instanceof SmallYaml.Sequence)) {
            throw at(source.lineOf("command"), "\"command\" is a text. " + A_COMMAND);
        }
        List<String> words = new ArrayList<>();
        for (SmallYaml.Node word : ((SmallYaml.Sequence) command).items) {
            words.add(((SmallYaml.Text) word).value);
        }
        if (words.isEmpty()) {
            throw at(source.lineOf("command"), "\"command\" is empty. " + A_COMMAND);
        }
        return SecretSource.command(words);
    }

    private String required(SmallYaml.Mapping source, String key, String what) throws Refused {
        String value = source.entries.get(key) instanceof SmallYaml.Text ? ((SmallYaml.Text) source.entries.get(key)).value : null;
        if (value == null || value.isEmpty()) {
            throw at(source.lineOf(key), "\"" + key + "\" is a text: " + what + ".");
        }
        return value;
    }
}
