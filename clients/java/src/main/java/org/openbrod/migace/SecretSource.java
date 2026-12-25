package org.openbrod.migace;

import java.io.IOException;
import java.nio.file.AccessDeniedException;
import java.nio.file.NoSuchFileException;
import java.util.Collections;
import java.util.List;

/**
 * Where the password of a connection comes from. The file of connections never holds the password itself: it names
 * a file, an environment variable, a command whose output is the password, or the keyboard.
 */
final class SecretSource {

    enum Kind { FILE, ENV, COMMAND, ASK }

    final Kind kind;
    /** The path of the file or the name of the variable. */
    final String name;
    /** The program and its arguments. No shell reads them. */
    final List<String> command;

    private SecretSource(Kind kind, String name, List<String> command) {
        this.kind = kind;
        this.name = name;
        this.command = command;
    }

    static SecretSource file(String path) {
        return new SecretSource(Kind.FILE, path, Collections.emptyList());
    }

    static SecretSource env(String variable) {
        return new SecretSource(Kind.ENV, variable, Collections.emptyList());
    }

    static SecretSource command(List<String> command) {
        return new SecretSource(Kind.COMMAND, null, Collections.unmodifiableList(command));
    }

    static SecretSource ask() {
        return new SecretSource(Kind.ASK, null, Collections.emptyList());
    }

    /** The password cannot be had. The message never holds a password. */
    static final class Refused extends Exception {
        private static final long serialVersionUID = 1L;

        Refused(String message) {
            super(message);
        }
    }

    /** How a command ended, with what it printed. */
    static final class Ran {
        final int exitCode;
        final String output;
        final String errorOutput;

        Ran(int exitCode, String output, String errorOutput) {
            this.exitCode = exitCode;
            this.output = output;
            this.errorOutput = errorOutput;
        }
    }

    /** What reading a password asks of the computer. A test gives its own. */
    interface Computer {
        /** The value of an environment variable, or nothing. */
        String variable(String name);

        String file(String path) throws IOException;

        /** Whether the system knows rights of files and gives users besides the owner the right to read this one. */
        boolean othersCanRead(String path);

        /** Runs a program with its arguments, as they are. */
        Ran run(List<String> command) throws IOException, InterruptedException;

        /** What the person types at the keyboard, unseen; nothing where there is no keyboard. */
        String ask();

        /** A line for the person who runs the program: a warning, or what a command wrote to its error output. */
        void show(String line);
    }

    /**
     * The password, from its source. Asked at every connect: a token of a cloud lives for minutes.
     */
    String read(Computer computer) throws Refused, InterruptedException {
        switch (kind) {
            case FILE:
                return fromFile(computer);
            case ENV:
                String value = computer.variable(name);
                if (value == null || value.isEmpty()) {
                    throw new Refused("The environment variable " + name + ", which holds the password, is not set.");
                }
                return value;
            case COMMAND:
                return fromCommand(computer);
            default:
                String typed = computer.ask();
                if (typed == null) {
                    throw new Refused("The password is asked for at the keyboard, and this run has none. Give it another source: a file, an environment variable or a command.");
                }
                return typed;
        }
    }

    private String fromFile(Computer computer) throws Refused {
        String what = "The file " + name + ", which holds the password, ";
        String text;
        try {
            text = computer.file(name);
        } catch (NoSuchFileException e) {
            throw new Refused(what + "is not there.");
        } catch (AccessDeniedException e) {
            throw new Refused(what + "may not be read by this user.");
        } catch (IOException e) {
            throw new Refused(what + "cannot be read: " + e.getMessage());
        }
        String password = firstLine(text, false);
        if (password.isEmpty()) {
            throw new Refused(what + "is empty.");
        }
        if (computer.othersCanRead(name)) {
            computer.show("warning: the file " + name + " holds a password, and other users of this computer can read it. Correct it with: chmod 600 "
                + (name.matches("[A-Za-z0-9_./~-]+") ? name : "'" + name.replace("'", "'\\''") + "'"));
        }
        return password;
    }

    private String fromCommand(Computer computer) throws Refused, InterruptedException {
        String what = "The command " + command.get(0) + ", which prints the password, ";
        Ran ran;
        try {
            ran = computer.run(command);
        } catch (IOException e) {
            throw new Refused(what + "cannot be started: " + e.getMessage());
        }
        // What the command says to the person is passed on; what it prints is the password and is shown nowhere.
        for (String line : ran.errorOutput.split("\r?\n")) {
            if (!line.isEmpty()) {
                computer.show(line);
            }
        }
        if (ran.exitCode != 0) {
            throw new Refused(what + "ended with the exit code " + ran.exitCode + ".");
        }
        String password = firstLine(ran.output, true);
        if (password.isEmpty()) {
            throw new Refused(what + "printed nothing.");
        }
        return password;
    }

    /** A text without the end of its line. Of the output of a command only the first line counts: tools print notes after the password. */
    private static String firstLine(String text, boolean only) {
        int end = text.indexOf('\n');
        if (end < 0 || !only && end != text.length() - 1) {
            return text;
        }
        return text.substring(0, end > 0 && text.charAt(end - 1) == '\r' ? end - 1 : end);
    }

    /** The source in words, for the person: where the password comes from, and nothing of it. */
    @Override public String toString() {
        switch (kind) {
            case FILE:
                return "the file " + name;
            case ENV:
                return "the environment variable " + name;
            case COMMAND:
                return "the command " + String.join(" ", command);
            default:
                return "the keyboard";
        }
    }
}
