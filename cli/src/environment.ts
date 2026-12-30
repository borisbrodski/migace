import * as os from 'node:os';
import * as readline from 'node:readline/promises';

/** Where output goes. */
export interface Output {
    write(text: string): void;
    /** Whether the output is a terminal, which may show colours. */
    readonly isTTY: boolean;
}

/** Where answers come from. */
export interface Input {
    /** Whether the input is a terminal, where somebody can answer. */
    readonly isTTY: boolean;
    /** Writes the question and reads one line. */
    ask(question: string): Promise<string>;
}

/**
 * What a command may know about the computer. The program gives the real one; the tests give their own,
 * so that no test reads the real environment, the real home folder or the real settings of the user.
 */
export interface Environment {
    readonly cwd: string;
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly home: string;
    readonly platform: NodeJS.Platform;
    /** The folder for the temporary files of a command, which the command removes again. */
    readonly temporary: string;
    readonly stdout: Output;
    readonly stderr: Output;
    /** Standard input; without it nobody can be asked. */
    readonly stdin?: Input;
    /** The time of now, for a test that needs it to stand still. Default: the clock of the computer. */
    readonly now?: () => Date;
}

export function processEnvironment(): Environment {
    return {
        cwd: process.cwd(),
        env: process.env,
        home: os.homedir(),
        platform: process.platform,
        temporary: os.tmpdir(),
        stdout: { write: text => process.stdout.write(text), isTTY: process.stdout.isTTY === true },
        stderr: { write: text => process.stderr.write(text), isTTY: process.stderr.isTTY === true },
        stdin: {
            isTTY: process.stdin.isTTY === true,
            async ask(question) {
                const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
                try {
                    return await terminal.question(question);
                } finally {
                    terminal.close();
                }
            },
        },
    };
}
