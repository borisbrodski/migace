import type { Environment } from './environment.js';

/** An option of a command. `value` names what follows it; an option without one is a switch. */
export interface Option {
    name: string;
    value?: string;
    description: string;
}

/** What a command gets: the environment, its options as given, and its other arguments. */
export interface Invocation {
    environment: Environment;
    options: ReadonlyMap<string, string | true>;
    args: string[];
}

export interface Command {
    name: string;
    summary: string;
    usage: string;
    options: Option[];
    /** Set for a command that the website describes and that is not built yet. */
    notBuilt?: true;
    run(invocation: Invocation): Promise<number> | number;
}

/** The exit codes of every command. */
export const EXIT = { done: 0, problem: 1, usage: 2, tool: 3 } as const;
