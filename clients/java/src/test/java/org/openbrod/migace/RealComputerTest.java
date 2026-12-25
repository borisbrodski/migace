package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFileAttributeView;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

// M9.6-AC-02, M9.6-AC-03, M9.6-AC-04: the sources of a password on the computer of the test, with its real files and processes
class RealComputerTest {

    private static final String SECRET = "s3cret-of-the-test";

    @TempDir
    Path folder;

    private final ByteArrayOutputStream shown = new ByteArrayOutputStream();

    private SecretSource.Computer computer() {
        return SecretSource.computer(Collections.singletonMap("BOOKSHOP_PASSWORD", SECRET), new PrintStream(shown, true), null);
    }

    private static List<String> printing(String output, String errorOutput, int exitCode) {
        String java = Path.of(System.getProperty("java.home"), "bin", "java").toString();
        return Arrays.asList(java, "-cp", System.getProperty("java.class.path"), PrintsForATest.class.getName(), output, errorOutput, String.valueOf(exitCode));
    }

    @Test
    void aVariableIsOneOfTheEnvironmentOfTheRun() {
        assertEquals(SECRET, computer().variable("BOOKSHOP_PASSWORD"));
        assertNull(computer().variable("OTHER"));
    }

    @Test
    void aFileIsReadAsItIsAndOneThatIsNotThereSaysSo() throws Exception {
        Path file = Files.write(folder.resolve("db"), (SECRET + "\n").getBytes(StandardCharsets.UTF_8));

        assertEquals(SECRET + "\n", computer().file(file.toString()));
        assertThrows(NoSuchFileException.class, () -> computer().file(folder.resolve("none").toString()));
    }

    @Test
    void aFileThatTheGroupOrOthersMayReadIsOneThatOthersCanRead() throws Exception {
        Path file = Files.write(folder.resolve("db"), SECRET.getBytes(StandardCharsets.UTF_8));
        assumeTrue(Files.getFileAttributeView(file, PosixFileAttributeView.class) != null, "a system with the rights of POSIX");

        Files.setPosixFilePermissions(file, PosixFilePermissions.fromString("rw-------"));
        assertFalse(computer().othersCanRead(file.toString()));
        Files.setPosixFilePermissions(file, PosixFilePermissions.fromString("rw-r-----"));
        assertTrue(computer().othersCanRead(file.toString()));
        Files.setPosixFilePermissions(file, PosixFilePermissions.fromString("rw----r--"));
        assertTrue(computer().othersCanRead(file.toString()));
        // A file that is not there has no rights to complain about: reading it says what is wrong.
        assertFalse(computer().othersCanRead(folder.resolve("none").toString()));
    }

    @Test
    void aCommandIsStartedWithItsArgumentsAsTheyAreAndGivesItsOutputItsErrorOutputAndItsExitCode() throws Exception {
        // An argument with spaces, quotes and signs of a shell arrives as one argument: no shell is between.
        // On Windows a program gets its arguments as one line, and Java does not pass a double quote inside one unchanged:
        // there the argument of the test has none.
        boolean windows = System.getProperty("os.name", "").startsWith("Windows");
        String strange = windows ? "a b $HOME ; echo no && 'd'" : "a b \"c\" $HOME ; echo no && 'd'";

        SecretSource.Ran ran = computer().run(printing(strange, "to the person\n", 3));

        assertEquals(strange, ran.output);
        assertEquals("to the person\n", ran.errorOutput);
        assertEquals(3, ran.exitCode);
    }

    @Test
    void aCommandThatPrintsMuchToBothOutputsDoesNotBlock() throws Exception {
        // More than a pipe of the system holds, to the output first and to the error output after it.
        List<String> command = new java.util.ArrayList<>(printing("0123456789", "abcdefghij", 0));
        command.add("50000");

        SecretSource.Ran ran = computer().run(command);

        assertEquals(500000, ran.output.length());
        assertEquals(500000, ran.errorOutput.length());
    }

    @Test
    void aProgramThatIsNotThereCannotBeStarted() {
        assertThrows(IOException.class, () -> computer().run(Arrays.asList(folder.resolve("no-such-program").toString(), "read")));
    }

    @Test
    void aRunWithoutAKeyboardAsksNobodyAndOneWithAKeyboardAsksIt() {
        assertNull(computer().ask());
        assertEquals(SECRET, SecretSource.computer(Collections.emptyMap(), new PrintStream(shown, true), () -> SECRET).ask());
    }

    @Test
    void aLineForThePersonGoesToTheErrorOutputOfTheRun() {
        computer().show("warning: a line");

        assertEquals("warning: a line" + System.lineSeparator(), new String(shown.toByteArray(), StandardCharsets.UTF_8));
    }

    @Test
    void theWholeWayFromACommandToThePasswordLeavesThePasswordNowhere() throws Exception {
        String password = SecretSource.command(printing(SECRET + "\n", "the helper says hello\n", 0)).read(computer());

        assertEquals(SECRET, password);
        assertEquals("the helper says hello" + System.lineSeparator(), new String(shown.toByteArray(), StandardCharsets.UTF_8));
    }
}
