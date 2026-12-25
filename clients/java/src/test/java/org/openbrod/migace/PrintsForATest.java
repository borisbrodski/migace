package org.openbrod.migace;

/**
 * A program for the tests of a command that prints a password: it prints its first argument, writes its second to the
 * error output, and ends with its third as the exit code. A fourth says how many times each text is written.
 */
public final class PrintsForATest {

    private PrintsForATest() {
    }

    public static void main(String[] args) {
        int times = args.length > 3 ? Integer.parseInt(args[3]) : 1;
        for (int index = 0; index < times; index++) {
            System.out.print(args[0]);
        }
        for (int index = 0; index < times; index++) {
            System.err.print(args[1]);
        }
        System.exit(Integer.parseInt(args[2]));
    }
}
