package org.openbrod.migace;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The fingerprint file that a build writes next to a migration script: one JSON object with the keys
 * {@code fingerprint}, {@code script}, {@code ledger-prefix} and {@code format}, for a script with phases the
 * list {@code compatible}, and for a project that names its setup {@code name}. There is no library for JSON here; the file has a known form, and this class reads that
 * form: one object whose values are texts, whole numbers and lists of texts.
 */
final class FingerprintFile {

    static final int FORMAT = 2;

    private static final String TEXT = "\"((?:[^\"\\\\]|\\\\.)*)\"";
    /** A list of texts, which this class reads over: the releases that a script with phases names as compatible. */
    private static final String TEXT_OF_A_LIST = "\"(?:[^\"\\\\]|\\\\.)*\"";
    private static final String LIST = "\\[\\s*(?:" + TEXT_OF_A_LIST + "\\s*(?:,\\s*" + TEXT_OF_A_LIST + "\\s*)*)?\\]";
    private static final String PAIR = TEXT + "\\s*:\\s*(?:" + TEXT + "|(-?\\d+)|(" + LIST + "))";
    private static final Pattern OBJECT = Pattern.compile("\\s*\\{\\s*(?:" + PAIR + "\\s*(?:,\\s*" + PAIR + "\\s*)*)?\\}\\s*", Pattern.DOTALL);
    private static final Pattern EACH = Pattern.compile(PAIR, Pattern.DOTALL);
    private static final Pattern FINGERPRINT = Pattern.compile("s\\d+:[0-9a-f]{64}");
    private static final Pattern PREFIX = Pattern.compile("[a-z_][a-z0-9_]*");

    /** What is wrong with a file, as the end of a sentence that starts with the name of the file. */
    static final class Unreadable extends Exception {
        private static final long serialVersionUID = 1L;

        Unreadable(String what) {
            super(what);
        }
    }

    /** The fingerprint of the script, {@code s1:<64 digits>}. */
    final String fingerprint;
    /** The file name of the script that the file belongs to; nothing when the file does not name one. */
    final String script;
    private final String ledgerPrefix;
    /** The name of the setup that the script belongs to; nothing when the project names none. */
    final String name;
    /** Whether the script has phases: the project upgrades while older instances of the application run. */
    final boolean rolling;
    /** The fingerprints of the releases from which the phase start of the script may run, the oldest first. */
    final java.util.List<String> compatible;

    private FingerprintFile(String fingerprint, String script, String ledgerPrefix, String name, boolean rolling, java.util.List<String> compatible) {
        this.fingerprint = fingerprint;
        this.script = script;
        this.ledgerPrefix = ledgerPrefix;
        this.name = name;
        this.rolling = rolling;
        this.compatible = compatible;
    }

    /** Reads a file. One that is no JSON object, has another format or has no fingerprint is refused with what is wrong. */
    static FingerprintFile read(String text, String reader) throws Unreadable {
        if (!OBJECT.matcher(text).matches()) {
            throw new Unreadable("cannot be read: it is no JSON object.");
        }
        Map<String, String> values = new LinkedHashMap<>();
        java.util.List<String> compatible = new java.util.ArrayList<>();
        Matcher pair = EACH.matcher(text);
        while (pair.find()) {
            values.put(pair.group(1), pair.group(2) != null ? pair.group(2) : pair.group(3));
            if (pair.group(1).equals("compatible") && pair.group(4) != null) {
                Matcher each = Pattern.compile(TEXT).matcher(pair.group(4));
                while (each.find()) {
                    compatible.add(each.group(1));
                }
            }
        }
        if (!String.valueOf(FORMAT).equals(values.get("format"))) {
            throw new Unreadable("has the format " + values.get("format") + ". " + reader + " reads the format " + FORMAT + ".");
        }
        String fingerprint = values.get("fingerprint");
        if (fingerprint == null || !FINGERPRINT.matcher(fingerprint).matches()) {
            throw new Unreadable("has no fingerprint in the form s1:<64 digits>.");
        }
        // A script with phases names the releases from which its phase start may run, also when there is none yet.
        return new FingerprintFile(fingerprint, values.get("script"), values.get("ledger-prefix"), values.get("name"), values.containsKey("compatible"), compatible);
    }

    /**
     * The start of the names of the tables of the ledger. It becomes part of the name of a table in a statement, so
     * anything but a plain name is refused.
     */
    String ledgerPrefix() throws Unreadable {
        if (ledgerPrefix == null || !PREFIX.matcher(ledgerPrefix).matches()) {
            throw new Unreadable("does not name the prefix of the ledger, as small letters, digits and _.");
        }
        return ledgerPrefix;
    }
}
