package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import org.junit.jupiter.api.Test;

// M9.6-AC-07: a connection without encryption to a host that is not this computer is a note
class EncryptionNoteTest {

    private static String note(String host, String mode) {
        return "note: the connection to " + host + " is not sure to be encrypted (" + mode + "). Add sslmode=verify-full to the address, "
            + "and the certificate of the server is checked too.";
    }

    @Test
    void anAddressOfAnotherComputerWithoutAModeThatEncryptsIsANote() {
        assertEquals(note("db.example.org", "no sslmode"), Commands.encryptionNote("jdbc:postgresql://db.example.org:5432/bookshop"));
        assertEquals(note("db.example.org", "sslmode=prefer"), Commands.encryptionNote("jdbc:postgresql://db.example.org/bookshop?user=x&sslmode=prefer"));
        assertEquals(note("db.example.org", "sslmode=disable"), Commands.encryptionNote("jdbc:postgresql://db.example.org/bookshop?sslmode=disable&x=y"));
        assertEquals(note("db.example.org", "sslmode=allow"), Commands.encryptionNote("jdbc:postgresql://db.example.org/bookshop?sslmode=allow"));
        assertEquals(note("10.0.0.7", "no sslmode"), Commands.encryptionNote("jdbc:postgresql://10.0.0.7/bookshop"));
    }

    @Test
    void aModeThatEncryptsIsNoNote() {
        assertNull(Commands.encryptionNote("jdbc:postgresql://db.example.org/bookshop?sslmode=require"));
        assertNull(Commands.encryptionNote("jdbc:postgresql://db.example.org/bookshop?sslmode=verify-ca"));
        assertNull(Commands.encryptionNote("jdbc:postgresql://db.example.org:5432/bookshop?sslmode=verify-full&sslrootcert=/etc/ssl/db-ca.pem"));
        // The older way to say it.
        assertNull(Commands.encryptionNote("jdbc:postgresql://db.example.org/bookshop?ssl=true"));
    }

    @Test
    void thisComputerIsNoNote() {
        assertNull(Commands.encryptionNote("jdbc:postgresql://localhost:5432/bookshop"));
        assertNull(Commands.encryptionNote("jdbc:postgresql://127.0.0.1/bookshop"));
        assertNull(Commands.encryptionNote("jdbc:postgresql://[::1]:5432/bookshop"));
        assertNull(Commands.encryptionNote("jdbc:postgresql:bookshop"));
        assertNull(Commands.encryptionNote("jdbc:postgresql:///bookshop"));
        assertNull(Commands.encryptionNote("jdbc:postgresql:/"));
    }

    @Test
    void ofSeveralHostsTheFirstThatIsNotThisComputerIsNamed() {
        assertEquals(note("replica.example.org", "no sslmode"), Commands.encryptionNote("jdbc:postgresql://localhost:5432,replica.example.org:5432/bookshop"));
    }

    @Test
    void aUserInTheAddressIsNoPartOfTheHost() {
        assertEquals(note("db.example.org", "no sslmode"), Commands.encryptionNote("jdbc:postgresql://bookshop@db.example.org/bookshop"));
    }

    @Test
    void anAddressOfAnotherDriverIsNotJudged() {
        assertNull(Commands.encryptionNote("jdbc:scripted:shop"));
        assertNull(Commands.encryptionNote("jdbc:h2:mem:test"));
    }
}
