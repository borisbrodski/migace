/** A place in a file: a line and a character, both counted from 0, and the number of characters. */
export interface PlaceInText {
    line: number;
    character: number;
    length: number;
}

/**
 * Where a character of a statement stands in a file that holds the statement: PostgreSQL names the place of an error by
 * the character of what it was sent, and an author wants it in the file. The lines of the statement are looked for as
 * the ends of lines of the file that follow each other, between the lines `from` and `to`: so a text of YAML holds
 * them, on the line of its key or as a block with an indentation. The place is the word that starts at the character,
 * a text in quotes, or one character. A statement that the file does not hold as it is has no place.
 */
export function placeInText(lines: string[], from: number, to: number, statement: string, offset: number): PlaceInText | undefined {
    const written = lines.map(line => line.trimEnd());
    const sent = statement.split('\n').map(line => line.trimEnd());
    const before = statement.slice(0, offset).split('\n');
    const [row, column] = [before.length - 1, before.at(-1)!.length];
    if (sent[0] === '') {
        return undefined;
    }
    const isAt = (line: number) => sent.every((each, index) => written[line + index].endsWith(each)
        && (index === 0 || written[line + index].slice(0, written[line + index].length - each.length).trim() === ''));
    for (let line = from; line + sent.length - 1 <= Math.min(to, written.length - 1); line++) {
        if (isAt(line)) {
            const length = /^(?:[A-Za-z0-9_]+|'[^']*')/.exec(sent[row].slice(column))?.[0].length ?? 1;
            return { line: line + row, character: written[line + row].length - sent[row].length + column, length };
        }
    }
    return undefined;
}
