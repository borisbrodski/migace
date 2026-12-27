/**
 * The names of a schema that a statement can use: every table and view with its columns, and the type of each column
 * as the database writes it, such as `character varying(200)`. This is what an editor completes and checks; it is far
 * less than the model of a schema, and a database gives it with one question.
 */
export type SchemaNames = ReadonlyMap<string, ReadonlyMap<string, string>>;

/**
 * What a schema has besides its tables and columns, as far as a statement or a row of test data names it. An editor
 * completes and checks these names too. Like the names, a database gives them with one question.
 */
export interface SchemaObjects {
    /** The names of the constraints of each table, by the name of the table. */
    constraints: ReadonlyMap<string, readonly string[]>;
    /** The indexes of the schema, each with the table that it stands on. */
    indexes: ReadonlyMap<string, string>;
    /** The sequences that a statement can name. The sequence of an identity column is not among them. */
    sequences: readonly string[];
    /** The columns of each table that a row must give: mandatory, without a default, not an identity and not computed. */
    mandatory: ReadonlyMap<string, readonly string[]>;
}

/** How many slips of the hand turn one text into the other: a character too many, one too few, a wrong one, or two that changed places. */
function distance(one: string, other: string): number {
    let beforePrevious: number[] = [];
    let previous = Array.from({ length: other.length + 1 }, (_, index) => index);
    for (let row = 1; row <= one.length; row++) {
        const current = [row];
        for (let column = 1; column <= other.length; column++) {
            const swapped = row > 1 && column > 1 && one[row - 1] === other[column - 2] && one[row - 2] === other[column - 1];
            current.push(Math.min(
                previous[column] + 1, current[column - 1] + 1, previous[column - 1] + (one[row - 1] === other[column - 1] ? 0 : 1),
                swapped ? beforePrevious[column - 2] + 1 : Infinity,
            ));
        }
        beforePrevious = previous;
        previous = current;
    }
    return previous[other.length];
}

/**
 * The names that an author most likely meant by a name that does not exist: those that a slip of the hand turns into
 * it, and those that begin with it or that it begins with. The nearest come first, and three are enough. A short name
 * of two letters is close to none by a slip: one change turns `id` into `ip`, which nobody meant.
 */
export function closeNames(wrong: string, candidates: Iterable<string>): string[] {
    const sought = wrong.toLowerCase();
    const slips = sought.length <= 2 ? 0 : sought.length <= 6 ? 1 : 2;
    return [...candidates]
        .map((name, index) => {
            const lower = name.toLowerCase();
            const prefix = sought.length >= 3 && (lower.startsWith(sought) || sought.startsWith(lower));
            const far = distance(sought, lower);
            return { name, index, far, close: far <= slips || prefix };
        })
        .filter(each => each.close)
        .sort((a, b) => a.far - b.far || a.index - b.index)
        .slice(0, 3)
        .map(each => each.name);
}
