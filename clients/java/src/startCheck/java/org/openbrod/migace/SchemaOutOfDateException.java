package org.openbrod.migace;

/**
 * The schema is not at the state that this application was built for: the database holds another fingerprint or
 * none, has no ledger, or its last run of a migration script failed or has not ended. The application must not work
 * on such a schema.
 */
public class SchemaOutOfDateException extends SchemaCheckException {

    private static final long serialVersionUID = 1L;

    public SchemaOutOfDateException(String message) {
        super(message, null);
    }
}
