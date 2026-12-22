package org.openbrod.migace;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The fingerprint file that a build writes next to a migration script: one JSON object with the keys
 * {@code fingerprint}, {@code script} and {@code format}. The runner has no library for JSON; the file has a known
 * form, and this class reads that form: one object whose values are texts and whole numbers.
 */
final class FingerprintFile {

    static final int FORMAT = 1;

    private static final String TEXT = "\"((?:[^\"\\\\]|\\\\.)*)\"";
    private static final String PAIR = TEXT + "\\s*:\\s*(?:" + TEXT + "|(-?\\d+))";
    private static final Pattern OBJECT = Pattern.compile("\\s*\\{\\s*(?:" + PAIR + "\\s*(?:,\\s*" + PAIR + "\\s*)*)?\\}\\s*", Pattern.DOTALL);
    private static final Pattern EACH = Pattern.compile(PAIR, Pattern.DOTALL);
    private static final Pattern FINGERPRINT = Pattern.compile("s\\d+:[0-9a-f]{64}");

    private FingerprintFile() {
    }

    /**
     * The fingerprint of the file. A file that cannot be read, that has another form, or that names another script
     * than the one given does not belong to this script: it is refused.
     */
    static String fingerprintOf(String text, String script) {
        if (!OBJECT.matcher(text).matches()) {
            throw refused("The fingerprint file next to the script cannot be read: it is no JSON object.");
        }
        Map<String, String> values = new LinkedHashMap<>();
        Matcher pair = EACH.matcher(text);
        while (pair.find()) {
            values.put(pair.group(1), pair.group(2) != null ? pair.group(2) : pair.group(3));
        }
        if (!String.valueOf(FORMAT).equals(values.get("format"))) {
            throw refused("The fingerprint file next to the script has the format " + values.get("format") + ". This runner reads the format " + FORMAT + ".");
        }
        String fingerprint = values.get("fingerprint");
        if (fingerprint == null || !FINGERPRINT.matcher(fingerprint).matches()) {
            throw refused("The fingerprint file next to the script has no fingerprint in the form s1:<64 digits>.");
        }
        if (!script.equals(values.get("script"))) {
            throw refused("The fingerprint file next to the script belongs to the script " + values.get("script") + ", not to " + script + ".");
        }
        return fingerprint;
    }

    private static MigrationFailedException refused(String message) {
        return new MigrationFailedException(message, null, true, null);
    }
}
