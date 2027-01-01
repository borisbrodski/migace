/**
 * PostgreSQL writes a list of values in two ways. For a check like `place in ('HALL', 'CELLAR')` on a `varchar` it
 * stores `ANY ((ARRAY['HALL'::character varying, 'CELLAR'::character varying])::text[])`. A dump writes that text, and
 * a database that reads the dump stores `ANY (ARRAY[('HALL'::character varying)::text, ('CELLAR'::character varying)::text])`:
 * the cast of the list has become a cast of each value. Both mean the same, and the second form is the one that stays.
 * So a schema that was built from `schema/` and one that was loaded from a baseline are read alike only when the first
 * form is read as the second. Hibernate writes such a check for every enum that it stores as a text.
 *
 * An expression of a table gets its forms from its database (`expression-forms.ts`). This rewriting of the text is
 * for the check of a domain, which has no table to be tried on.
 */

const TYPE_OF_A_LIST = /^\)::((?:"(?:[^"]|"")+"|[A-Za-z_][A-Za-z0-9_]*(?: [A-Za-z_][A-Za-z0-9_]*)*)(?:\(\d+(?:, ?\d+)?\))?)\[\]/;

/**
 * The index behind a text in quotes that starts at `at`. A doubled quote inside the text ends it here, and the text
 * goes on as a second one that starts at once: for finding what is outside the texts, that is the same.
 */
function behindQuoted(text: string, at: number): number {
    const end = text.indexOf(text[at], at + 1);
    return end < 0 ? text.length : end + 1;
}

/** The values of a list whose `[` is at `open`, and the index of its `]`; nothing where the list has no end. */
function valuesOf(text: string, open: number): { values: string[], close: number } | undefined {
    const values: string[] = [];
    let depth = 0;
    let from = open + 1;
    for (let index = open + 1; index < text.length; index++) {
        const character = text[index];
        if (character === "'" || character === '"') {
            index = behindQuoted(text, index) - 1;
        } else if (character === '(' || character === '[') {
            depth++;
        } else if (character === ')' || (character === ']' && depth > 0)) {
            depth--;
        } else if (character === ']') {
            values.push(text.slice(from, index).trim());
            return { values, close: index };
        } else if (character === ',' && depth === 0) {
            values.push(text.slice(from, index).trim());
            from = index + 1;
        }
    }
    return undefined;
}

/** The expression with every `(ARRAY[a, b])::type[]` written as `ARRAY[(a)::type, (b)::type]`. */
export function arrayCastsAsReloaded(expression: string): string {
    const START = '(ARRAY[';
    let result = '';
    let index = 0;
    while (index < expression.length) {
        const character = expression[index];
        if (character === "'" || character === '"') {
            const behind = behindQuoted(expression, index);
            result += expression.slice(index, behind);
            index = behind;
            continue;
        }
        const list = expression.startsWith(START, index) ? valuesOf(expression, index + START.length - 1) : undefined;
        const type = list && TYPE_OF_A_LIST.exec(expression.slice(list.close + 1));
        if (list && type) {
            result += `ARRAY[${list.values.map(value => `(${arrayCastsAsReloaded(value)})::${type[1]}`).join(', ')}]`;
            index = list.close + 1 + type[0].length;
            continue;
        }
        result += character;
        index++;
    }
    return result;
}
