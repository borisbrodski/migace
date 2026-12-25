package org.openbrod.migace;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * The fingerprint file that a build writes next to a migration script: one JSON object with the keys
 * {@code fingerprint}, {@code script}, {@code ledger-prefix} and {@code format}; where the build is at a release,
 * {@code release}; for a script with phases the list {@code compatible} of the releases before, each with its
 * fingerprint; and for a project that names its setup {@code name}.
 */
final class FingerprintFile {

    static final int FORMAT = 3;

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
    /** The release of the script; nothing for a build between two releases. */
    final String release;
    /** The file name of the script that the file belongs to; nothing when the file does not name one. */
    final String script;
    private final String ledgerPrefix;
    /** The name of the setup that the script belongs to; nothing when the project names none. */
    final String name;
    /** Whether the script has phases: the project upgrades while older instances of the application run. */
    final boolean rolling;
    /** The fingerprints of the releases from which the phase start of the script may run, the oldest first. */
    final List<String> compatible;
    /** The release behind a fingerprint, for those that the file names. */
    private final Map<String, String> releases;

    private FingerprintFile(Map<?, ?> values, List<String> compatible, Map<String, String> releases) {
        this.fingerprint = text(values.get("fingerprint"));
        this.release = text(values.get("release"));
        this.script = text(values.get("script"));
        this.ledgerPrefix = text(values.get("ledger-prefix"));
        this.name = text(values.get("name"));
        // A script with phases names the releases from which its phase start may run, also when there is none yet.
        this.rolling = values.containsKey("compatible");
        this.compatible = compatible;
        this.releases = releases;
    }

    /** Reads a file. One that is no JSON object, has another format or has no fingerprint is refused with what is wrong. */
    static FingerprintFile read(String text, String reader) throws Unreadable {
        Object root;
        try {
            root = Json.read(text);
        } catch (Json.Unreadable e) {
            root = null;
        }
        if (!(root instanceof Map)) {
            throw new Unreadable("cannot be read: it is no JSON object.");
        }
        Map<?, ?> values = (Map<?, ?>) root;
        Object format = values.get("format");
        if (!Long.valueOf(FORMAT).equals(format)) {
            throw new Unreadable("has the format " + (format instanceof String ? "\"" + format + "\"" : String.valueOf(format)) + ". " + reader + " reads the format " + FORMAT + ".");
        }
        String fingerprint = text(values.get("fingerprint"));
        if (fingerprint == null || !FINGERPRINT.matcher(fingerprint).matches()) {
            throw new Unreadable("has no fingerprint in the form s1:<64 digits>.");
        }
        List<String> compatible = new ArrayList<>();
        Map<String, String> releases = new LinkedHashMap<>();
        if (values.containsKey("compatible")) {
            Object list = values.get("compatible");
            for (Object each : list instanceof List ? (List<?>) list : Collections.singletonList(null)) {
                Object of = Json.at(each, "fingerprint");
                Object named = Json.at(each, "release");
                if (!(of instanceof String) || !FINGERPRINT.matcher((String) of).matches() || (named != null && !(named instanceof String))) {
                    throw new Unreadable("names its compatible releases in another form than a list of releases, each with its fingerprint in the form s1:<64 digits>.");
                }
                compatible.add((String) of);
                if (named != null) {
                    releases.put((String) of, (String) named);
                }
            }
        }
        if (text(values.get("release")) != null) {
            releases.put(fingerprint, text(values.get("release")));
        }
        return new FingerprintFile(values, compatible, releases);
    }

    private static String text(Object value) {
        return value instanceof String ? (String) value : null;
    }

    /**
     * A fingerprint as a message shows it: with the release in front where the file names one, {@code 1.2.0 (s1:…)},
     * and alone where it does not. Never the release alone: two builds can carry the same version.
     */
    String shown(String fingerprint) {
        String named = releases.get(fingerprint);
        return named == null ? fingerprint : named + " (" + fingerprint + ")";
    }

    /** The release of a fingerprint, where the file names one. */
    String releaseOf(String fingerprint) {
        return releases.get(fingerprint);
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
