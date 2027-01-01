package org.openbrod.migace;

import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The command {@code status}: what a database is at, and what a script would still run there. It changes nothing: it
 * asks the catalog and the meta table as the check at the start of an application does, and sends the script as a dry
 * run, in which the script says what it would do and holds its session read-only. The runner knows nothing of the
 * ledger itself: it reads the lines of the dry run.
 */
final class Status {

    private Status() {
    }

    /** One part of the script in one phase, as the dry run of the script says it. */
    private static final class Part {
        final String phase;
        final String snippet;
        final String part;
        final String state;
        /** For a part that a run of this script left out by its condition: the day of that decision. The script does not ask again. */
        final String decided;

        Part(String phase, String snippet, String part, String state, String decided) {
            this.phase = phase;
            this.snippet = snippet;
            this.part = part;
            this.state = state;
            this.decided = decided;
        }

        boolean isLeft() {
            return state.equals("to run") || state.equals("failed");
        }
    }

    /** A line of a dry run about a part: the snippet, the part, what the script says of it, and behind it the phase, in a script with phases. */
    private static final java.util.regex.Pattern LINE = java.util.regex.Pattern.compile(
        "^([^,]+), part ([^:]+): (already done|retired, never runs|would run again|would run|would be tried|would be left out|left out by its condition, decided on (\\S+))(.*?)(?: \\(phase (start|finish)\\))?$");

    /** The parts of a script, from the lines of its dry run, in the order of the script. A line about something else is none. */
    static List<String[]> partsOf(List<String> said) {
        List<String[]> parts = new ArrayList<>();
        for (String line : said) {
            java.util.regex.Matcher part = LINE.matcher(line);
            if (!part.matches()) {
                continue;
            }
            String what = part.group(3);
            String decided = part.group(4);
            String state = what.equals("already done") ? "done" : what.equals("retired, never runs") ? "retired"
                : what.equals("would run again") ? "failed" : what.equals("would be left out") || decided != null ? "left out" : "to run";
            String phase = part.group(6) == null ? "all" : part.group(6);
            parts.add(decided == null ? new String[] {phase, part.group(1), part.group(2), state} : new String[] {phase, part.group(1), part.group(2), state, decided});
        }
        return parts;
    }

    /** A line of a dry run about a view, a function or a procedure that is not of schema/ and that a run would take away: who would do it, the object, and why. */
    private static final java.util.regex.Pattern TAKEN = java.util.regex.Pattern.compile(
        "^(.+?): would take away the (view|function|procedure) (.+?), which (.+?)\\. It is not in schema/ and would not come back; .*$");

    /** What is not of schema/ and a run would take away, from the lines of its dry run: the kind, the name, who would do it, and why. */
    static List<String[]> takenAwayOf(List<String> said) {
        List<String[]> taken = new ArrayList<>();
        for (String line : said) {
            java.util.regex.Matcher object = TAKEN.matcher(line);
            if (object.matches()) {
                taken.add(new String[] {object.group(2), object.group(3), object.group(1), object.group(4)});
            }
        }
        return taken;
    }

    /** The lines of a dry run that say where a run would stop: at a materialized view, a policy or a trigger that stands in the way of a part. */
    static List<String> wouldStopOf(List<String> said) {
        return linesWith(said, ": would stop: ");
    }

    /** The lines of a dry run about what a rename would not carry over to its new column: an index, a check constraint or statistics of somebody else. */
    static List<String> wouldLoseOf(List<String> said) {
        return linesWith(said, ": would lose the ");
    }

    private static List<String> linesWith(List<String> said, String words) {
        List<String> found = new ArrayList<>();
        for (String line : said) {
            if (line.contains(words)) {
                found.add(line);
            }
        }
        return found;
    }

    /** A line of a dry run about a view, a function, a procedure or a trigger of schema/ that a run would change. */
    private static final java.util.regex.Pattern OBJECT = java.util.regex.Pattern.compile("^(view|function|procedure|trigger) (.+): would (be created|be replaced|be dropped)$");

    /** The objects of schema/ that a run would change, from the lines of its dry run: the kind, the name, and what would happen. */
    static List<String[]> objectsOf(List<String> said) {
        List<String[]> objects = new ArrayList<>();
        for (String line : said) {
            java.util.regex.Matcher object = OBJECT.matcher(line);
            if (object.matches()) {
                objects.add(new String[] {object.group(1), object.group(2), object.group(3)});
            }
        }
        return objects;
    }

    /**
     * Sends a script as a dry run on a connection and gives what it said. The script changes nothing then, and its
     * session is read-only while it looks.
     */
    static List<String> dryRun(Connection connection, String script, java.util.Map<String, String> parameters, boolean poolerInSessionMode) {
        List<String> said = new ArrayList<>();
        MigAce dry = MigAce.script(script).onNotice(said::add);
        if (poolerInSessionMode) {
            dry.poolerInSessionMode();
        }
        parameters.forEach((name, value) -> {
            if (!name.equals("dry_run")) {
                dry.parameter(name, value);
            }
        });
        dry.parameter("dry_run", "yes").exec(connection);
        return said;
    }

    static int of(Main.Call call, Settings settings, Path script, boolean json, Main.Host host) {
        PrintStream err = host.err;
        Path fingerprintFile = Paths.get(MigAce.fingerprintFileOf(script.toString()));
        if (!Files.exists(fingerprintFile)) {
            err.println("The fingerprint file " + fingerprintFile + " is not there. mig compile writes it next to the script.");
            return 1;
        }
        Main.Secrets secrets = new Main.Secrets(call.url);
        String schema = call.parameters.get("schema");
        try {
            FingerprintFile file = FingerprintFile.read(new String(Files.readAllBytes(fingerprintFile), StandardCharsets.UTF_8), "This runner");
            String table = file.ledgerPrefix() + "meta";
            String text = new String(Files.readAllBytes(script), StandardCharsets.UTF_8);
            MigAceCheck.Held held;
            List<Part> parts = null;
            List<String[]> objects = new ArrayList<>();
            List<String[]> taken = new ArrayList<>();
            List<String> wouldStop = new ArrayList<>();
            List<String> wouldLose = new ArrayList<>();
            String stops = null;
            boolean further = false;
            try (Connection connection = Main.connect(call, secrets)) {
                held = MigAceCheck.forSchema(connection, schema).look(table);
                if (held.ledger.startsWith("no usage") || held.ledger.startsWith("no select")) {
                    err.println("The state of the database cannot be read: the user of the connection has "
                        + (held.ledger.equals("no usage") ? "no usage on the schema." : "no select on the table " + table + "."));
                    return 1;
                }
                // Only a schema with a ledger has parts to run. On an empty one an install builds the schema and records every part,
                // and a schema with objects and no ledger is refused by the script.
                if (held.ledger.equals("there")) {
                    java.util.Map<String, String> parameters = new LinkedHashMap<>();
                    if (schema != null) {
                        parameters.put("schema", schema);
                    }
                    try {
                        parts = new ArrayList<>();
                        List<String> said = dryRun(connection, text, parameters, call.poolerInSessionMode);
                        for (String[] part : partsOf(said)) {
                            parts.add(new Part(part[0], part[1], part[2], part[3], part.length > 4 ? part[4] : null));
                        }
                        objects = objectsOf(said);
                        taken = takenAwayOf(said);
                        wouldStop = wouldStopOf(said);
                        wouldLose = wouldLoseOf(said);
                    } catch (MigrationFailedException e) {
                        // A run would stop there too: a run that goes on, a ledger of a newer version.
                        parts = null;
                        stops = e.getMessage();
                        further = e.databaseHasBeenFurther();
                    }
                }
            }
            if (json) {
                Map<String, Object> result = asObject(call, settings, script, file, held, parts, stops);
                if (further) {
                    result.put("further", true);
                }
                if (parts != null) {
                    result.put("objects", asList(objects));
                    result.put("taken-away", takenAsList(taken));
                    result.put("would-stop", new ArrayList<Object>(wouldStop));
                    result.put("would-lose", new ArrayList<Object>(wouldLose));
                    result.put("fingerprint-to-store", !holdsTheFingerprint(file, held));
                }
                host.out.println(json(result));
            } else if (further) {
                // The script says what the database is at and what this script is: nothing else is to say, and no part is listed.
                host.out.println(theDatabase(call, settings));
                host.out.println(stops);
            } else {
                say(call, settings, script, file, held, parts, objects, stops, host.out);
                sayTakenAway(taken, wouldStop, host.out);
                for (String lost : wouldLose) {
                    host.out.println("A run would not carry over: " + lost);
                }
                sayDecided(parts, host.out);
            }
            // A run would stop, so the command ends as that run would. A database that has been further than the script
            // is no stop of this kind: there is nothing to run, and the check says whether the application can work.
            return stops != null && !further ? 1 : 0;
        } catch (FingerprintFile.Unreadable e) {
            err.println("The fingerprint file " + fingerprintFile + " " + e.getMessage());
            return 1;
        } catch (IOException e) {
            err.println("The script or the fingerprint file next to it cannot be read: " + e.getMessage());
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
        } else if (run != null && run.startsWith("no session")) {
            lines.add("The last run" + ofAPhase + " did not reach its own session on the primary" + whereOf(run)
                + ". Nothing is wrong with the database: the next run goes on there, on a connection to the server itself.");
        } else if (run != null && run.startsWith("running")) {
            // The lock of the run says whether it is going on. A mark without the lock is of a run that could not say that it ended.
            lines.add(held.runGoingOn ? "A run" + ofAPhase + " is going on now" + whereOf(run) + "."
                : "The last run" + ofAPhase + " ended without a word" + whereOf(run) + ". Its session was lost, or its process was stopped. The next run goes on there.");
        }
        return lines;
    }

    /** The first line: which database of which connection. No password is in it. */
    private static String theDatabase(Main.Call call, Settings settings) {
        String schema = call.parameters.get("schema");
        return "The database " + (settings.connection == null ? "" : "of the connection \"" + settings.connection.value + "\": ") + Main.Secrets.hideIn(call.url)
            + ", the schema " + (schema == null ? "of the session" : schema) + ".";
    }

    /**
     * Whether the database holds the fingerprint of the script: by its last run without a failure, and in a database with
     * phases as the release that it is finished at. Only then nothing is left for a run of the script.
     */
    private static boolean holdsTheFingerprint(FingerprintFile file, MigAceCheck.Held held) {
        if (!held.ledger.equals("there")) {
            return false;
        }
        String phase = held.values[2];
        return phase == null ? file.fingerprint.equals(held.values[0]) : phase.equals("finished " + file.fingerprint);
    }

    private static String countedObjects(int number) {
        return number + (number == 1 ? " view, function, procedure or trigger" : " views, functions, procedures or triggers");
    }

    private static List<Object> asList(List<String[]> objects) {
        List<Object> list = new ArrayList<>();
        for (String[] object : objects) {
            Map<String, Object> each = new LinkedHashMap<>();
            each.put("kind", object[0]);
            each.put("name", object[1]);
            each.put("would", object[2]);
            list.add(each);
        }
        return list;
    }

    private static void say(Main.Call call, Settings settings, Path script, FingerprintFile file, MigAceCheck.Held held, List<Part> parts, List<String[]> objects, String stops, PrintStream out) {
        out.println(theDatabase(call, settings));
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
            out.println("A run of it would stop here, and so does its dry run: " + stops);
            return;
        }
        if (parts.stream().noneMatch(Part::isLeft)) {
            // A phase finish without a part still has to run: it is what marks the database as finished at the release.
            String phase = held.ledger.equals("there") ? held.values[2] : null;
            boolean unfinished = phase != null && !phase.startsWith("finished ") && afterTheWord(phase).equals(file.fingerprint);
            if (unfinished) {
                out.println("No part is left to run. The phase finish has not run yet: it marks the database as finished at this release.");
            } else if (!objects.isEmpty()) {
                // A run that was stopped behind its last part: what of schema/ it had not brought up to date is still to do.
                out.println("No part is left to run. A run would still change " + countedObjects(objects.size())
                    + (holdsTheFingerprint(file, held) ? ":" : ", and store the fingerprint of the script:"));
                sayObjects(objects, out);
            } else if (!holdsTheFingerprint(file, held)) {
                out.println("No part is left to run, and no view, function, procedure or trigger would change. A run would still store the fingerprint of the script: "
                    + "until then the database is not at " + file.shown(file.fingerprint) + ", and an application of that release does not start.");
            } else {
                out.println("Nothing is left to run.");
            }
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
        if (!objects.isEmpty()) {
            out.println("It would also change " + countedObjects(objects.size()) + ":");
            sayObjects(objects, out);
        }
    }

    private static List<Object> takenAsList(List<String[]> taken) {
        List<Object> list = new ArrayList<>();
        for (String[] object : taken) {
            Map<String, Object> each = new LinkedHashMap<>();
            each.put("kind", object[0]);
            each.put("name", object[1]);
            each.put("by", object[2]);
            each.put("because", object[3]);
            list.add(each);
        }
        return list;
    }

    /** The parts that a run of this script left out by their condition. The script does not ask again by itself: a person does, with an option. */
    private static void sayDecided(List<Part> parts, PrintStream out) {
        List<Part> decided = new ArrayList<>();
        for (Part part : parts == null ? new ArrayList<Part>() : parts) {
            if (part.decided != null) {
                decided.add(part);
            }
        }
        if (decided.isEmpty()) {
            return;
        }
        out.println("Left out by its condition, and not asked again by this script:");
        for (Part part : decided) {
            out.println("  " + part.snippet + ", part " + part.part + ", decided on " + part.decided);
        }
        out.println("To ask again: " + Commands.PROGRAM + " migrate --decide-again.");
    }

    /** What a host has to know before the run: where it would stop, and what of their own it would take away for good. */
    private static void sayTakenAway(List<String[]> taken, List<String> wouldStop, PrintStream out) {
        for (String stop : wouldStop) {
            out.println("A run would stop: " + stop);
        }
        if (taken.isEmpty()) {
            return;
        }
        out.println("A run would take away " + taken.size() + (taken.size() == 1 ? " view, function or procedure that is not of schema/, and would not bring it back:"
            : " views, functions or procedures that are not of schema/, and would not bring them back:"));
        for (String[] object : taken) {
            out.println("  " + object[0] + " " + object[1] + " (" + object[2] + ": " + object[3] + ")");
        }
        out.println("This is as the database is now. The run keeps in its log what brings each back.");
    }

    private static void sayObjects(List<String[]> objects, PrintStream out) {
        for (String[] object : objects) {
            out.println("  " + object[0] + " " + object[1] + ": would " + object[2]);
        }
    }

    private static Map<String, Object> asObject(Main.Call call, Settings settings, Path script, FingerprintFile file, MigAceCheck.Held held, List<Part> parts, String stops) {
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
                if (part.decided != null) {
                    each.put("decided", part.decided);
                }
                list.add(each);
            }
            result.put("parts", list);
        }
        if (stops != null) {
            result.put("stops", stops);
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
