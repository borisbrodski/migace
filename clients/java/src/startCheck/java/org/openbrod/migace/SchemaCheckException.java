package org.openbrod.migace;

/**
 * The check at the start of an application could not be made, or it found the schema not at the state of the
 * application. For the second there is {@link SchemaOutOfDateException}; an exception of this class alone means
 * that nothing is known about the schema: the fingerprint file of the build is missing or has another form, or the
 * database could not be read.
 */
public class SchemaCheckException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    public SchemaCheckException(String message, Throwable cause) {
        super(message, cause);
    }
}
