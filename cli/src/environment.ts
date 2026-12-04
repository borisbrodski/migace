import * as os from 'node:os';

/** Where output goes. */
export interface Output {
    write(text: string): void;
    /** Whether the output is a terminal, which may show colours. */
    readonly isTTY: boolean;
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
    readonly stdout: Output;
    readonly stderr: Output;
}

export function processEnvironment(): Environment {
    return {
        cwd: process.cwd(),
        env: process.env,
        home: os.homedir(),
        platform: process.platform,
        stdout: { write: text => process.stdout.write(text), isTTY: process.stdout.isTTY === true },
        stderr: { write: text => process.stderr.write(text), isTTY: process.stderr.isTTY === true },
    };
}
