package org.openbrod.migace;

import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The command {@code status}: what a database is at, and what a script would still run there. It changes nothing: it
 * sets the schema of its own session, asks the catalog and the meta table as the check at the start of an application
 * does, and sends the one query that the build wrote next to the script. The runner knows nothing of the ledger itself.
 */
final class Status {

    private Status() {
    }

    /** One part of the script, as the status query of the build says it. */
    private static final class Part {
        final String phase;
        final String snippet;
        final String part;
        final String state;

        Part(String phase, String snippet, String part, String state) {
            this.phase = phase;
            this.snippet = snippet;
            this.part = part;
            this.state = state;
        }

        boolean isLeft() {
            return state.equals("to run") || state.equals("failed");
        }
    }

    /** The file with the status query of a script: the name of the script with {@code .status.sql} in place of {@code .sql}. */
    static String statusFileOf(String scriptFile) {
        return (scriptFile.endsWith(".sql") ? scriptFile.substring(0, scriptFile.length() - ".sql".length()) : scriptFile) + ".status.sql";
    }

    static int of(Main.Call call, Settings settings, Path script, boolean json, Main.Host host) {
        PrintStream err = host.err;
        Path fingerprintFile = Paths.get(MigAce.fingerprintFileOf(script.toString()));
        if (!Files.exists(fingerprintFile)) {
            err.println("The fingerprint file " + fingerprintFile + " is not there. mig compile writes it next to the script.");
            return 1;
        }
        Path statusFile = Paths.get(statusFileOf(script.toString()));
        Main.Secrets secrets = new Main.Secrets(call.url);
        String schema = call.parameters.get("schema");
        try {
            FingerprintFile file = FingerprintFile.read(new String(Files.readAllBytes(fingerprintFile), StandardCharsets.UTF_8), "This runner");
            String table = file.ledgerPrefix() + "meta";
            String query = Files.exists(statusFile) ? new String(Files.readAllBytes(statusFile), StandardCharsets.UTF_8).trim() : null;
            MigAceCheck.Held held;
            List<Part> parts = null;
            try (Connection connection = Main.connect(call, secrets)) {
                if (schema != null) {
                    // The status query reads the ledger of the schema of the run, which is a setting of the session, as in a run.
                    try (Statement statement = connection.createStatement()) {
                        statement.execute("select set_config('migace.schema', '" + schema.replace("'", "''") + "', false)");
                    }
                }
                held = MigAceCheck.forSchema(connection, schema).look(table);
                if (held.ledger.startsWith("no usage") || held.ledger.startsWith("no select")) {
                    err.println("The state of the database cannot be read: the user of the connection has "
                        + (held.ledger.equals("no usage") ? "no usage on the schema." : "no select on the table " + table + "."));
                    return 1;
                }
                // Only a schema with a ledger has parts to run. On an empty one an install builds the schema and records every part,
                // and a schema with objects and no ledger is refused by the script.
                if (query != null && held.ledger.equals("there")) {
                    parts = new ArrayList<>();
                    try (Statement statement = connection.createStatement()) {
                        statement.execute(query);
                        try (ResultSet rows = statement.getResultSet()) {
                            while (rows.next()) {
                                parts.add(new Part(rows.getString(1), rows.getString(2), rows.getString(3), rows.getString(4)));
                            }
                        }
                    }
                }
            }
            if (json) {
                host.out.println(json(asObject(call, settings, script, file, held, parts)));
            } else {
                say(call, settings, script, statusFile, file, held, parts, host.out);
            }
            return 0;
        } catch (FingerprintFile.Unreadable e) {
            err.println("The fingerprint file " + fingerprintFile + " " + e.getMessage());
            return 1;
        } catch (IOException e) {
            err.println("A file next to the script cannot be read: " + e.getMessage());
            return 1;
        } catch (SQLException e) {
            err.println(secrets.hide("No connection to the database: " + e.getMessage()));
            return 1;
        } catch (SecretSource.Refused e) {
            err.println(e.getMessage());
            return 1;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            err.println("The command that prints the password was interrupted.");
            return 1;
        }
    }

    private static String afterTheWord(String value) {
        return value.substring(value.indexOf(' ') + 1);
    }

    private static String whereOf(String run) {
        return run.contains(": ") ? ": " + run.substring(run.indexOf(": ") + 2) : "";
    }

    /** The lines about the state of the database: where it is at, and how its last run ended. */
    private static List<String> stateOf(FingerprintFile file, MigAceCheck.Held held) {
        List<String> lines = new ArrayList<>();
        if (held.ledger.equals("empty")) {
            lines.add("It is empty: it has no table and no ledger of MIG-Ace. A run installs the schema only when it is allowed to: " + Commands.PROGRAM + " migrate --install.");
            return lines;
        }
        if (!held.ledger.equals("there")) {
            lines.add("It has no ledger of MIG-Ace: no script of MIG-Ace has run in this schema.");
            return lines;
        }
        String fingerprint = held.values[0];
        String phase = held.values[2];
        String run = phase == null ? held.values[1] : held.values[3];
        String ofAPhase = phase == null ? "" : " of a phase";
        if (phase == null) {
            lines.add(fingerprint == null ? "It holds no fingerprint: no run has ended there without a failure." : "It is at " + file.shown(fingerprint) + ".");
        } else if (phase.startsWith("finished ")) {
            lines.add("It is finished at " + file.shown(afterTheWord(phase)) + ".");
        } else if (phase.startsWith("started ")) {
            lines.add("An upgrade to " + file.shown(afterTheWord(phase)) + " is started and not finished.");
        } else {
            lines.add("An upgrade to " + file.shown(afterTheWord(phase)) + " is finishing: its phase finish has begun and not ended.");
        }
        if (run != null && run.startsWith("failed")) {
            lines.add("The last run" + ofAPhase + " failed" + (run.contains(": ") ? ": " + run.substring(run.indexOf(": ") + 2) : "") + ".");
        } else if (run != null && run.startsWith("no lock")) {
            lines.add("The last run" + ofAPhase + " gave up at a lock" + whereOf(run) + ". Nothing is wrong with the database: the next run goes on there.");
        } else if (run != null && run.startsWith("running")) {
            // The lock of the run says whether it is going on. A mark without the lock is of a run that could not say that it ended.
            lines.add(held.runGoingOn ? "A run" + ofAPhase + " is going on now" + whereOf(run) + "."
                : "The last run" + ofAPhase + " ended without a word" + whereOf(run) + ". Its session was lost, or its process was stopped. The next run goes on there.");
        }
        return lines;
    }

    private static void say(Main.Call call, Settings settings, Path script, Path statusFile, FingerprintFile file, MigAceCheck.Held held, List<Part> parts, PrintStream out) {
        String schema = call.parameters.get("schema");
        out.println("The database " + (settings.connection == null ? "" : "of the connection \"" + settings.connection.value + "\": ") + Main.Secrets.hideIn(call.url)
            + ", the schema " + (schema == null ? "of the session" : schema) + ".");
        stateOf(file, held).forEach(out::println);
        out.println("The script " + script.getFileName() + " is " + file.shown(file.fingerprint) + ".");
        if (held.ledger.equals("empty")) {
            out.println("An install builds the schema of this script. No part runs then: each is recorded as included.");
            return;
        }
        if (!held.ledger.equals("there")) {
            out.println("It does not run here: a schema with objects and no ledger is not one of MIG-Ace, and a run changes nothing in it.");
            return;
        }
        if (parts == null) {
            out.println("What it would run is not known: the file " + statusFile.getFileName() + " is not next to the script. mig compile writes it.");
            return;
        }
        if (parts.stream().noneMatch(Part::isLeft)) {
            // A phase finish without a part still has to run: it is what marks the database as finished at the release.
            String phase = held.ledger.equals("there") ? held.values[2] : null;
            boolean unfinished = phase != null && !phase.startsWith("finished ") && afterTheWord(phase).equals(file.fingerprint);
            out.println(unfinished ? "No part is left to run. The phase finish has not run yet: it marks the database as finished at this release." : "Nothing is left to run.");
            return;
        }
        boolean phases = parts.stream().anyMatch(part -> !part.phase.equals("all"));
        for (String phase : phases ? new String[] {"start", "finish"} : new String[] {"all"}) {
            String what = phase.equals("all") ? "A full run" : "The phase " + phase;
            List<Part> left = new ArrayList<>();
            for (Part part : parts) {
                if (part.phase.equals(phase) && part.isLeft()) {
                    left.add(part);
                }
            }
            if (left.isEmpty()) {
                out.println(what + " has nothing to run.");
                continue;
            }
            out.println(what + " has " + left.size() + (left.size() == 1 ? " part" : " parts") + " to run:");
            for (Part part : left) {
                out.println("  " + part.snippet + ", part " + part.part + (part.state.equals("failed") ? " (failed at its last try)" : ""));
            }
        }
    }

    private static Map<String, Object> asObject(Main.Call call, Settings settings, Path script, FingerprintFile file, MigAceCheck.Held held, List<Part> parts) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("connection", settings.connection == null ? null : settings.connection.value);
        result.put("url", Main.Secrets.hideIn(call.url));
        result.put("schema", call.parameters.get("schema"));
        Map<String, Object> database = new LinkedHashMap<>();
        String phase = held.values[2];
        // The fingerprint of the state of the database: the one of its phase where it has phases.
        String state = phase != null ? afterTheWord(phase) : held.values[0];
        database.put("ledger", held.ledger);
        database.put("fingerprint", held.values[0]);
        database.put("release", state == null ? null : file.releaseOf(state));
        database.put("phase", phase);
        database.put("run", phase == null ? held.values[1] : held.values[3]);
        result.put("database", database);
        Map<String, Object> ofTheScript = new LinkedHashMap<>();
        ofTheScript.put("file", script.getFileName().toString());
        ofTheScript.put("fingerprint", file.fingerprint);
        ofTheScript.put("release", file.releaseOf(file.fingerprint));
        result.put("script", ofTheScript);
        if (parts != null) {
            List<Object> list = new ArrayList<>();
            for (Part part : parts) {
                Map<String, Object> each = new LinkedHashMap<>();
                each.put("phase", part.phase);
                each.put("snippet", part.snippet);
                each.put("part", part.part);
                each.put("state", part.state);
                list.add(each);
            }
            result.put("parts", list);
        }
        return result;
    }

    /** A value as JSON in one line: a mapping, a list, a text, a truth value or nothing. */
    static String json(Object value) {
        if (value == null || value instanceof Boolean) {
            return String.valueOf(value);
        }
        if (value instanceof Map) {
            List<String> entries = new ArrayList<>();
            for (Map.Entry<?, ?> entry : ((Map<?, ?>) value).entrySet()) {
                entries.add(json(String.valueOf(entry.getKey())) + ": " + json(entry.getValue()));
            }
            return "{" + String.join(", ", entries) + "}";
        }
        if (value instanceof List) {
            List<String> items = new ArrayList<>();
            for (Object item : (List<?>) value) {
                items.add(json(item));
            }
            return "[" + String.join(", ", items) + "]";
        }
        StringBuilder text = new StringBuilder("\"");
        for (char sign : String.valueOf(value).toCharArray()) {
            if (sign == '"' || sign == '\\') {
                text.append('\\').append(sign);
            } else if (sign == '\n') {
                text.append("\\n");
            } else if (sign == '\r') {
                text.append("\\r");
            } else if (sign == '\t') {
                text.append("\\t");
            } else if (sign < 0x20) {
                text.append(String.format("\\u%04x", (int) sign));
            } else {
                text.append(sign);
            }
        }
        return text.append('"').toString();
    }
}
