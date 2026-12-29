/**
 * Times in tests. There are two kinds, and a test says which it has by the function that it calls.
 *
 * A limit that a criterion gives for the computer of a user, such as "the extension starts in two seconds", is a
 * promise about a computer of a developer. A computer of the workflow is slower and uneven, so a test there does not
 * hold the limit itself: it holds a ceiling of three times the limit, which only a real loss of speed reaches, and
 * prints what it measured. That is `holdsTheLimit`.
 *
 * Something that must happen within a time, such as a lock that is free a quarter of a second after a run has ended,
 * is part of what is tested. Its time has no factor. That is `happensWithin`.
 *
 * A test holds no time against an upper bound in another way: `comparesATimeItself` finds one that does, and a
 * test of the tools fails for it. So a new limit of time does not come back as a test that fails by chance.
 */

/** How many times the limit of a criterion the ceiling of a test is. */
export const CEILING_FACTOR = 3;

const MEASURED = 'MEASURED ';

/**
 * Holds a limit of a criterion as a test of the workflow can: says what was measured, in a line that the result of
 * the workflow shows, and fails at the ceiling. `factor` is for a computer of the workflow that is known to be slower.
 */
export function holdsTheLimit(what: string, took: number, limit: number, options: { factor?: number, say?: (line: string) => void } = {}): void {
    const factor = options.factor ?? CEILING_FACTOR;
    const ceiling = limit * factor;
    (options.say ?? (line => process.stdout.write(`${line}\n`)))(
        `${MEASURED}${what}: ${Math.round(took)} ms (the limit for a computer of a developer is ${limit} ms; the ceiling of this test is ${ceiling} ms)`);
    if (took >= ceiling) {
        throw new Error(`${what} took ${Math.round(took)} ms. The limit for a computer of a developer is ${limit} ms, and the ceiling of this test, ${factor} times the limit, is ${ceiling} ms.`);
    }
}

/** What a line of a log says was measured, without the time of the log before it; nothing for another line. */
export function measuredLine(line: string): string | undefined {
    const at = line.indexOf(MEASURED);
    return at < 0 ? undefined : line.slice(at + MEASURED.length).trimEnd();
}

/** Fails when something that must happen within a time took that long or longer. The time is what is tested: no factor. */
export function happensWithin(what: string, took: number, within: number): void {
    if (took >= within) {
        throw new Error(`${what}: it took ${Math.round(took)} ms, and must happen within ${within} ms.`);
    }
}

/** What an upper bound is about when it is plainly no time: a length, a place in a text, a size, a line, a state, a setting. */
const NO_TIME = /\.length\b|indexOf\(|\.size\b|byteLength|\.line\b|\.state\b|\bseconds\(LIMITS\./;

/**
 * Whether a line of a test holds something against an upper bound itself, in place of calling one of the two
 * functions. Every upper bound counts as one of a time unless it is plainly about something else: so a new
 * comparison of a time is found whatever its variable is called.
 */
export function comparesATimeItself(line: string): boolean {
    const expected = /expect\((.*)\)\.toBeLessThan(?:OrEqual)?\(/.exec(line)?.[1];
    const asserted = /assert\.ok\(([^,]*?)\s*<=?\s*[^,)]+/.exec(line)?.[1];
    return [expected, asserted].some(subject => subject !== undefined && !NO_TIME.test(subject));
}
