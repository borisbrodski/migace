/** The longest name of PostgreSQL, in bytes. */
const LONGEST = 63;

/**
 * The name that PostgreSQL gives an index or a constraint without one: the table, its columns and a label,
 * shortened as PostgreSQL shortens them. A primary key has the table and its label, `pkey`, and no columns.
 * A second object with the same name would get a number, which is not known here.
 */
export function chosenName(table: string, columns: string[], label: 'idx' | 'key' | 'pkey' | 'check'): string {
    if (label === 'pkey') {
        return `${clipped(table, LONGEST - label.length - 1)}_${label}`;
    }
    let joined = '';
    for (const column of columns) {
        joined = clipped(`${joined}${joined ? '_' : ''}${column}`, LONGEST);
        if (Buffer.byteLength(joined) >= LONGEST) {
            break;
        }
    }
    let [first, second] = [Buffer.byteLength(table), Buffer.byteLength(joined)];
    while (first + second > LONGEST - label.length - 2) {
        if (first > second) {
            first--;
        } else {
            second--;
        }
    }
    return `${clipped(table, first)}_${clipped(joined, second)}_${label}`;
}

/** The start of a text that fits into a number of bytes, without half a character at its end. */
function clipped(text: string, bytes: number): string {
    let result = text;
    while (Buffer.byteLength(result) > bytes) {
        result = [...result].slice(0, -1).join('');
    }
    return result;
}
