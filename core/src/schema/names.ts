/**
 * The names of a schema that a statement can use: every table and view with its columns, and the type of each column
 * as the database writes it, such as `character varying(200)`. This is what an editor completes and checks; it is far
 * less than the model of a schema, and a database gives it with one question.
 */
export type SchemaNames = ReadonlyMap<string, ReadonlyMap<string, string>>;

/** A name as the database knows it, from a name as SQL writes it: without quotes it is in small letters, in quotes it is as written. */
function known(name: string): string {
    return name.startsWith('"') && name.endsWith('"') && name.length >= 2 ? name.slice(1, -1).replace(/""/g, '"') : name.toLowerCase();
}

/** A name as an author has to write it, so that the database finds it: in quotes where SQL would read it as another name. */
export function written(name: string): string {
    return /^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`;
}

/** The table that a name of a statement means, as the schema names it, or nothing when the schema has none. */
export function tableOf(names: SchemaNames, table: string): string | undefined {
    return names.has(known(table)) ? known(table) : undefined;
}

/** The column that a name of a statement means in a table, with its type, or nothing. */
export function columnOf(names: SchemaNames, table: string, column: string): { name: string, type: string } | undefined {
    const type = names.get(known(table))?.get(known(column));
    return type === undefined ? undefined : { name: known(column), type };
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
 * is close to none by a slip: two changes turn any name of two letters into any other.
 */
export function closeNames(wrong: string, candidates: Iterable<string>): string[] {
    const sought = known(wrong).toLowerCase();
    const slips = sought.length <= 3 ? 0 : sought.length <= 6 ? 1 : 2;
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
