package org.openbrod.migace;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * A migration script as the lines that a runner acts on. The script is a file that psql runs: a statement ends with a
 * line that holds ";" alone, and its control lines are those of psql. The format is described in clients/contract/README.md.
 */
final class Script {

    /** The format that this runner reads. The formats 1 and 2 had marker lines in place of the lines of psql. */
    static final int FORMAT = 3;
    /** The variable of the line "\if :migace_veto": a runner with a caller asks the caller in place of reading it. */
    static final String VETO = ":migace_veto";

    private static final Pattern FIRST_LINE = Pattern.compile("^-- @migace script format=(\\d+)$");
    private static final String INFORMATION = "-- @migace ";
    private static final Pattern LABEL = Pattern.compile("^label=\"([^\"]*)\"$");
    private static final Pattern NAME = Pattern.compile("^\\w+$");

    /** What a line of a script is for a runner. */
    enum Kind { STATEMENT, GSET, SET, IF, ELIF, ELSE, ENDIF }

    /** One statement, one query before "\gset", or one control line. */
    static final class Item {
        final Kind kind;
        /** The text of a statement or a query. */
        final String sql;
        /** What a statement or a query belongs to, for the message of an error. */
        final String label;
        /** The word of an "\if" or an "\elif"; the value of a "\set". */
        final String word;
        /** The name of the variable of a "\set". */
        final String name;
        /** The line in the script: of a control line, of the first line of a statement, of the "\gset" of a query. */
        final int line;

        private Item(Kind kind, String sql, String label, String name, String word, int line) {
            this.kind = kind;
            this.sql = sql;
            this.label = label;
            this.name = name;
            this.word = word;
            this.line = line;
        }
    }

    /** The lines of a script: those before the line "-- @migace finally", and those after it, which are acted on in any case. */
    static final class Parts {
        final List<Item> main;
        final List<Item> always;
        /** The query of the line "-- @migace stored-fingerprint", or null: what a runner asks before it sends the script. */
        final String storedFingerprint;

        Parts(List<Item> main, List<Item> always, String storedFingerprint) {
            this.main = main;
            this.always = always;
            this.storedFingerprint = storedFingerprint;
        }
    }

    private Script() {
    }

    /**
     * A word as psql reads it for an "\if", without regard to case: true, false, yes, no and every start of one of
     * them, on, off and of, 1 and 0. Null for every other word; the letter o alone could be on or off.
     */
    static Boolean psqlBoolean(String word) {
        String lower = word.toLowerCase(Locale.ROOT);
        if (lower.isEmpty()) {
            return null;
        }
        if ("true".startsWith(lower) || "yes".startsWith(lower) || lower.equals("on") || lower.equals("1")) {
            return Boolean.TRUE;
        }
        if ("false".startsWith(lower) || "no".startsWith(lower) || lower.equals("of") || lower.equals("off") || lower.equals("0")) {
            return Boolean.FALSE;
        }
        return null;
    }

    /** Reads the lines of a script. Throws before anything can be sent if the text is no script of the known format. */
    static Parts read(String text) {
        String[] lines = text.replace("\r\n", "\n").split("\n", -1);
        Matcher first = FIRST_LINE.matcher(lines[0]);
        if (!first.matches()) {
            throw refused("This is no migration script: its first line is not \"-- @migace script format=…\".");
        }
        if (!first.group(1).equals(String.valueOf(FORMAT))) {
            throw refused("This runner reads the script format " + FORMAT + ". The script has the format " + first.group(1) + ".");
        }
        Reader reader = new Reader();
        for (int index = 1; index < lines.length; index++) {
            reader.line(lines[index], index + 1);
        }
        return reader.parts();
    }

    /** Between two statements a line is empty, a line of psql, a line of information, or the first line of a statement. */
    private static final class Reader {
        private final List<Item> items = new ArrayList<>();
        /** The lines of the "\if" that are open, and whether each has had its "\else". */
        private final List<int[]> open = new ArrayList<>();
        private int finallyAt = -1;
        private String storedFingerprint;
        private String label;
        private StringBuilder statement;
        private int statementLine;

        void line(String line, int number) {
            if (statement != null) {
                if (line.equals(";") || line.equals("\\gset")) {
                    boolean query = line.equals("\\gset");
                    items.add(new Item(query ? Kind.GSET : Kind.STATEMENT, statement.toString().trim(), label, null, null, query ? number : statementLine));
                    statement = null;
                    label = null;
                } else if (line.startsWith("\\")) {
                    throw refused("Line " + number + ": \"" + line.trim().split("\\s+")[0] + "\" inside the statement of line " + statementLine
                        + ". A line of a statement never starts with a backslash, and a statement ends with \";\" or \"\\gset\" alone in a line.");
                } else {
                    statement.append(line).append('\n');
                }
            } else if (line.startsWith("\\")) {
                control(line, number);
            } else if (line.startsWith(INFORMATION)) {
                information(line.substring(INFORMATION.length()), number);
            } else if (!line.trim().isEmpty()) {
                statement = new StringBuilder(line).append('\n');
                statementLine = number;
            }
        }

        private void control(String line, int number) {
            String[] words = line.trim().split("\\s+");
            String command = words[0];
            int[] top = open.isEmpty() ? null : open.get(open.size() - 1);
            if (command.equals("\\if") || command.equals("\\elif")) {
                if (words.length != 2) {
                    throw refused("Line " + number + ": " + command + " takes one word.");
                }
                if (command.equals("\\if")) {
                    open.add(new int[] {number, 0});
                } else if (top == null || top[1] == 1) {
                    throw refused("Line " + number + ": \\elif without an \\if, or behind its \\else.");
                }
                items.add(new Item(command.equals("\\if") ? Kind.IF : Kind.ELIF, null, null, null, words[1], number));
            } else if (command.equals("\\else") && words.length == 1) {
                if (top == null || top[1] == 1) {
                    throw refused("Line " + number + ": \\else without an \\if, or a second one.");
                }
                top[1] = 1;
                items.add(new Item(Kind.ELSE, null, null, null, null, number));
            } else if (command.equals("\\endif") && words.length == 1) {
                if (top == null) {
                    throw refused("Line " + number + ": \\endif without an \\if.");
                }
                open.remove(open.size() - 1);
                items.add(new Item(Kind.ENDIF, null, null, null, null, number));
            } else if (command.equals("\\set")) {
                if (words.length != 3 || !NAME.matcher(words[1]).matches()) {
                    throw refused("Line " + number + ": \\set takes a name and a value.");
                }
                items.add(new Item(Kind.SET, null, null, words[1], words[2], number));
            } else if (command.equals("\\gset")) {
                throw refused("Line " + number + ": \\gset without a query before it.");
            } else {
                throw refused("Line " + number + ": \"" + command + "\" is no line that a runner reads. A script has \\if, \\elif, \\else, \\endif, \\gset and \\set.");
            }
        }

        private void information(String text, int number) {
            Matcher labelled = LABEL.matcher(text);
            String word = text.split("\\s+", 2)[0];
            String rest = text.substring(word.length()).trim();
            if (labelled.matches()) {
                label = labelled.group(1);
            } else if (word.equals("finally") && rest.isEmpty()) {
                if (finallyAt >= 0) {
                    throw refused("Line " + number + ": a second \"-- @migace finally\". A script has it at most once.");
                }
                if (!open.isEmpty()) {
                    throw refused("Line " + number + ": \"-- @migace finally\" inside the \\if of line " + open.get(open.size() - 1)[0] + ".");
                }
                finallyAt = items.size();
            } else if (word.equals("stored-fingerprint") && !rest.isEmpty()) {
                if (storedFingerprint != null) {
                    throw refused("Line " + number + ": a second \"-- @migace stored-fingerprint\". A script has it at most once.");
                }
                storedFingerprint = rest;
            } else {
                throw refused("Line " + number + ": unknown line \"-- @migace " + word + "\".");
            }
        }

        Parts parts() {
            if (statement != null) {
                throw refused("Line " + statementLine + ": this statement has no end, a line that holds \";\" alone.");
            }
            if (!open.isEmpty()) {
                throw refused("Line " + open.get(open.size() - 1)[0] + ": this \\if has no \\endif.");
            }
            if (finallyAt < 0) {
                return new Parts(items, new ArrayList<>(), storedFingerprint);
            }
            return new Parts(new ArrayList<>(items.subList(0, finallyAt)), new ArrayList<>(items.subList(finallyAt, items.size())), storedFingerprint);
        }
    }

    private static MigrationFailedException refused(String message) {
        return new MigrationFailedException(message, null, true, null);
    }
}
