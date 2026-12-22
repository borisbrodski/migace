package org.openbrod.migace;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** A migration script as a list of statements. The format is described in clients/contract/README.md. */
final class Script {

    /** The formats that this runner reads. A script with phases has the format 2: it has a statement with the attribute veto. */
    static final java.util.List<Integer> FORMATS = java.util.Arrays.asList(1, 2);
    private static final String STORED_FINGERPRINT = "stored-fingerprint";

    private static final Pattern FIRST_LINE = Pattern.compile("^-- @migace script format=(\\d+)$");
    private static final Pattern MARKER = Pattern.compile("^-- @migace (?!fingerprint )(\\S+)(.*)$");
    private static final Pattern LABEL = Pattern.compile("label=\"([^\"]*)\"");

    /** One statement of a script, with the guard query that decides whether it is sent. */
    static final class Statement {
        final String sql;
        final String guard;
        final String label;
        final int line;
        /** The statement takes back what the run did before it. It is sent only when the caller refuses to go on. */
        final boolean veto;

        Statement(String sql, String guard, String label, int line, boolean veto) {
            this.sql = sql;
            this.guard = guard;
            this.label = label;
            this.line = line;
            this.veto = veto;
        }
    }

    /** The statements of a script: those before the line "-- @migace finally", and those after it, which are sent in any case. */
    static final class Parts {
        final List<Statement> main;
        final List<Statement> always;
        /** The query of the line "-- @migace stored-fingerprint", or null: what a runner asks before it sends the script. */
        final String storedFingerprint;

        Parts(List<Statement> main, List<Statement> always, String storedFingerprint) {
            this.main = main;
            this.always = always;
            this.storedFingerprint = storedFingerprint;
        }
    }

    private Script() {
    }

    /** Reads the statements of a script. Throws before anything can be sent if the text is no script of a known format. */
    static Parts read(String text) {
        String[] lines = text.replace("\r\n", "\n").split("\n", -1);
        Matcher first = FIRST_LINE.matcher(lines[0]);
        if (!first.matches()) {
            throw refused("This is no migration script: its first line is not \"-- @migace script format=…\".");
        }
        if (!FORMATS.contains(Integer.parseInt(first.group(1)))) {
            throw refused("This runner reads the script formats 1 and 2. The script has the format " + first.group(1) + ".");
        }
        List<Statement> statements = new ArrayList<>();
        int finallyAt = -1;
        String kind = null;
        String label = null;
        String guard = null;
        boolean veto = false;
        String storedFingerprint = null;
        int markerLine = 0;
        StringBuilder body = new StringBuilder();
        for (int index = 1; index <= lines.length; index++) {
            String line = index < lines.length ? lines[index] : null;
            Matcher marker = line == null ? null : MARKER.matcher(line);
            boolean isMarker = marker != null && marker.matches();
            if (line != null && !isMarker) {
                if (kind != null) {
                    body.append(line).append('\n');
                } else if (!line.trim().isEmpty()) {
                    throw refused("Line " + (index + 1) + ": text outside a statement.");
                }
                continue;
            }
            String nextKind = isMarker ? marker.group(1) : null;
            if (isMarker && !nextKind.equals("statement") && !nextKind.equals("guard") && !nextKind.equals("finally") && !nextKind.equals(STORED_FINGERPRINT)) {
                throw refused("Line " + (index + 1) + ": unknown marker \"" + nextKind + "\".");
            }
            if ("guard".equals(kind) && !"statement".equals(nextKind)) {
                throw refused("Line " + markerLine + ": this guard is not followed by a statement.");
            }
            if ("guard".equals(kind)) {
                guard = body.toString().trim();
            } else if (STORED_FINGERPRINT.equals(kind)) {
                storedFingerprint = body.toString().trim();
            } else if ("statement".equals(kind)) {
                statements.add(new Statement(body.toString().trim(), guard, label, markerLine, veto));
                guard = null;
            }
            if (STORED_FINGERPRINT.equals(nextKind) && storedFingerprint != null) {
                throw refused("Line " + (index + 1) + ": a second \"-- @migace stored-fingerprint\". A script has it at most once.");
            }
            if ("finally".equals(nextKind)) {
                if (finallyAt >= 0) {
                    throw refused("Line " + (index + 1) + ": a second \"-- @migace finally\". A script has it at most once.");
                }
                finallyAt = statements.size();
                kind = null;
            } else if (isMarker) {
                kind = nextKind;
                Matcher labelled = LABEL.matcher(marker.group(2));
                label = labelled.find() ? labelled.group(1) : null;
                // An attribute is a word of the marker line outside the text of a label.
                veto = "statement".equals(nextKind) && java.util.Arrays.asList(LABEL.matcher(marker.group(2)).replaceAll("").trim().split("\\s+")).contains("veto");
                markerLine = index + 1;
                body.setLength(0);
            }
        }
        if (finallyAt < 0) {
            return new Parts(statements, new ArrayList<>(), storedFingerprint);
        }
        return new Parts(statements.subList(0, finallyAt), statements.subList(finallyAt, statements.size()), storedFingerprint);
    }

    private static MigrationFailedException refused(String message) {
        return new MigrationFailedException(message, null, true, null);
    }
}
