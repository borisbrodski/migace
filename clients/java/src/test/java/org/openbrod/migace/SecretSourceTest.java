package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.io.IOException;
import java.nio.file.AccessDeniedException;
import java.nio.file.NoSuchFileException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

// M9.6-AC-02, M9.6-AC-03, M9.6-AC-04: the four sources of a password
class SecretSourceTest {

    private static final String SECRET = "s3cret-of-the-test";

    /** A computer of the test: its files, its variables, what its commands print, and what was shown to the person. */
    private static final class Recorded implements SecretSource.Computer {
        final Map<String, String> files = new HashMap<>();
        final Map<String, IOException> unreadable = new HashMap<>();
        final List<String> open = new ArrayList<>();
        final Map<String, String> variables = new HashMap<>();
        final List<List<String>> ran = new ArrayList<>();
        final List<String> shown = new ArrayList<>();
        SecretSource.Ran answer = new SecretSource.Ran(0, SECRET + "\n", "");
        IOException cannotStart;
        String typed;

        @Override public String variable(String name) {
            return variables.get(name);
        }

        @Override public String file(String path) throws IOException {
            if (unreadable.containsKey(path)) {
                throw unreadable.get(path);
            }
            if (!files.containsKey(path)) {
                throw new NoSuchFileException(path);
            }
            return files.get(path);
        }

        @Override public boolean othersCanRead(String path) {
            return open.contains(path);
        }

        @Override public SecretSource.Ran run(List<String> command) throws IOException {
            ran.add(command);
            if (cannotStart != null) {
                throw cannotStart;
            }
            return answer;
        }

        @Override public String ask() {
            return typed;
        }

        @Override public void show(String line) {
            shown.add(line);
        }
    }

    private static String refusal(SecretSource source, Recorded computer) {
        String message = assertThrows(SecretSource.Refused.class, () -> source.read(computer)).getMessage();
        assertFalse(message.contains(SECRET), message);
        return message;
    }

    @Test
    void aFileGivesItsTextWithoutTheEndOfItsLastLine() throws Exception {
        Recorded computer = new Recorded();
        computer.files.put("/run/secrets/db", SECRET + "\n");
        computer.files.put("/run/secrets/windows", SECRET + "\r\n");
        computer.files.put("/run/secrets/bare", " " + SECRET + " ");

        assertEquals(SECRET, SecretSource.file("/run/secrets/db").read(computer));
        assertEquals(SECRET, SecretSource.file("/run/secrets/windows").read(computer));
        // Spaces may belong to a password: only the end of the line is no part of it.
        assertEquals(" " + SECRET + " ", SecretSource.file("/run/secrets/bare").read(computer));
        assertEquals(Collections.emptyList(), computer.shown);
    }

    @Test
    void aFileThatOthersCanReadIsAWarningWithTheCommandThatCorrectsIt() throws Exception {
        Recorded computer = new Recorded();
        computer.files.put("/home/host/db password", SECRET + "\n");
        computer.open.add("/home/host/db password");

        assertEquals(SECRET, SecretSource.file("/home/host/db password").read(computer));

        assertEquals(Arrays.asList("warning: the file /home/host/db password holds a password, and other users of this computer can read it. "
            + "Correct it with: chmod 600 '/home/host/db password'"), computer.shown);
    }

    @Test
    void aFileThatIsNotThereOrEmptyOrClosedStopsTheRunWithItsPath() {
        Recorded computer = new Recorded();
        computer.files.put("/run/secrets/empty", "\n");
        computer.unreadable.put("/run/secrets/closed", new AccessDeniedException("/run/secrets/closed"));
        computer.unreadable.put("/run/secrets/broken", new IOException("Input/output error"));

        assertEquals("The file /run/secrets/none, which holds the password, is not there.", refusal(SecretSource.file("/run/secrets/none"), computer));
        assertEquals("The file /run/secrets/empty, which holds the password, is empty.", refusal(SecretSource.file("/run/secrets/empty"), computer));
        assertEquals("The file /run/secrets/closed, which holds the password, may not be read by this user.", refusal(SecretSource.file("/run/secrets/closed"), computer));
        assertEquals("The file /run/secrets/broken, which holds the password, cannot be read: Input/output error", refusal(SecretSource.file("/run/secrets/broken"), computer));
    }

    @Test
    void anEnvironmentVariableGivesItsValueAndOneThatIsNotSetStopsTheRun() throws Exception {
        Recorded computer = new Recorded();
        computer.variables.put("BOOKSHOP_PASSWORD", SECRET);
        computer.variables.put("EMPTY", "");

        assertEquals(SECRET, SecretSource.env("BOOKSHOP_PASSWORD").read(computer));
        assertEquals("The environment variable OTHER, which holds the password, is not set.", refusal(SecretSource.env("OTHER"), computer));
        assertEquals("The environment variable EMPTY, which holds the password, is not set.", refusal(SecretSource.env("EMPTY"), computer));
    }

    @Test
    void aCommandIsRunAsItIsWrittenAndItsOutputIsThePassword() throws Exception {
        Recorded computer = new Recorded();
        List<String> command = Arrays.asList("vault", "kv", "get", "-field=password", "secret/book shop; rm -rf /");

        assertEquals(SECRET, SecretSource.command(command).read(computer));

        // The list goes to the system as it is: no shell splits or reads it.
        assertEquals(Collections.singletonList(command), computer.ran);
        assertEquals(Collections.emptyList(), computer.shown);
    }

    @Test
    void theErrorOutputOfACommandIsShownAndItsOutputNever() throws Exception {
        Recorded computer = new Recorded();
        computer.answer = new SecretSource.Ran(0, SECRET + "\n", "vault: the token expires in 2 hours\nvault: done\n");

        assertEquals(SECRET, SecretSource.command(Arrays.asList("vault", "read")).read(computer));

        assertEquals(Arrays.asList("vault: the token expires in 2 hours", "vault: done"), computer.shown);
    }

    @Test
    void aCommandThatFailsOrPrintsNothingOrCannotStartStopsTheRun() {
        Recorded computer = new Recorded();
        SecretSource source = SecretSource.command(Arrays.asList("/opt/bin/vault", "read", "secret/bookshop"));

        computer.answer = new SecretSource.Ran(2, SECRET + "\n", "vault: permission denied\n");
        assertEquals("The command /opt/bin/vault, which prints the password, ended with the exit code 2.", refusal(source, computer));
        assertEquals(Arrays.asList("vault: permission denied"), computer.shown);

        computer.answer = new SecretSource.Ran(0, "\n", "");
        assertEquals("The command /opt/bin/vault, which prints the password, printed nothing.", refusal(source, computer));

        computer.cannotStart = new IOException("Cannot run program \"/opt/bin/vault\": error=2, No such file or directory");
        assertEquals("The command /opt/bin/vault, which prints the password, cannot be started: Cannot run program \"/opt/bin/vault\": error=2, No such file or directory",
            refusal(source, computer));
    }

    @Test
    void aPasswordOfSeveralLinesIsTheFirstLineOfTheOutputOfACommand() throws Exception {
        Recorded computer = new Recorded();
        computer.answer = new SecretSource.Ran(0, SECRET + "\nlogin: bookshop\nurl: db.example.org\n", "");

        // "pass show" and tools like it print the password first and notes after it.
        assertEquals(SECRET, SecretSource.command(Arrays.asList("pass", "show", "bookshop")).read(computer));
    }

    @Test
    void theKeyboardGivesWhatWasTypedAndARunWithoutOneStops() throws Exception {
        Recorded computer = new Recorded();
        computer.typed = SECRET;

        assertEquals(SECRET, SecretSource.ask().read(computer));

        computer.typed = null;
        assertEquals("The password is asked for at the keyboard, and this run has none. Give it another source: a file, an environment variable or a command.",
            refusal(SecretSource.ask(), computer));
    }

    @Test
    void aSourceSaysWhatItIsWithoutAnythingSecret() {
        assertEquals("the file /run/secrets/db", SecretSource.file("/run/secrets/db").toString());
        assertEquals("the environment variable BOOKSHOP_PASSWORD", SecretSource.env("BOOKSHOP_PASSWORD").toString());
        // Question 161 (a): an argument of the command may be a token, so only the program and the number of arguments are named.
        assertEquals("the command vault, with 4 arguments", SecretSource.command(Arrays.asList("vault", "kv", "get", "-field=password", "secret/bookshop")).toString());
        assertEquals("the command pass, with 1 argument", SecretSource.command(Arrays.asList("pass", "bookshop")).toString());
        assertEquals("the command print-the-password, without arguments", SecretSource.command(Arrays.asList("print-the-password")).toString());
        assertEquals("the keyboard", SecretSource.ask().toString());
    }
}
