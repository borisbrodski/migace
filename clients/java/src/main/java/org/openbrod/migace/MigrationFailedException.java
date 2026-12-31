package org.openbrod.migace;

/**
 * A migration script did not run to its end.
 *
 * <p>The message is the one of the script. For a part that failed it names the snippet and the part
 * and carries the message of the database.
 */
public class MigrationFailedException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    private final String sqlState;
    private final boolean refused;

    MigrationFailedException(String message, String sqlState, boolean refused, Throwable cause) {
        super(message, cause);
        this.sqlState = sqlState;
        this.refused = refused;
    }

    /** The code of the database for the error, or null if the database gave none. */
    public String getSqlState() {
        return sqlState;
    }

    /**
     * True if the script ended at once because the database has been further than it: a later release was installed
     * there, or a script of another line ran. The script changed nothing and stored nothing. The database does not go
     * back, so the application of this script starts only where the later release is still compatible with it.
     */
    public boolean databaseHasBeenFurther() {
        return FURTHER.equals(sqlState);
    }

    /** The code of the error with which a script ends on a database that has been further than it. */
    static final String FURTHER = "MA005";

    /**
     * True if the connection goes through a pooler, by the sign of the process numbers. Nothing was sent. A command of
     * MIG-Ace takes a direct connection to PostgreSQL; only the check at the start of an application goes through any pooler.
     */
    public boolean throughAPooler() {
        return DirectConnection.THROUGH_A_POOLER.equals(sqlState);
    }

    /** True if the text was no script that this library can read. Nothing was sent to the database then. */
    public boolean isRefused() {
        return refused;
    }
}
