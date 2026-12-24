package org.openbrod.migace;

/**
 * The schema is not at the state that this application was built for: the database holds another fingerprint or
 * none, has no ledger, or its last run of a migration script failed or has not ended. The application must not work
 * on such a schema.
 */
public class SchemaOutOfDateException extends SchemaCheckException {

    private static final long serialVersionUID = 1L;

    /** Whether the reason is a run of a migration script that has not ended: another process may be at work, and its end may be near. */
    private final boolean runHasNotEnded;

    public SchemaOutOfDateException(String message) {
        this(message, false);
    }

    SchemaOutOfDateException(String message, boolean runHasNotEnded) {
        super(message, null);
        this.runHasNotEnded = runHasNotEnded;
    }

    boolean runHasNotEnded() {
        return runHasNotEnded;
    }
}
