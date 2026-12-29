// What the notes of the vault must hold among themselves: a link leads to a note that exists, and a question has a
// number of its own.

/**
 * The files that the links of a note lead to, as written: `[text](../specs/m1.md#goal)` gives `../specs/m1.md`. A
 * link to the web, to a page of the website (`/docs/…`), to a place of the same note, or inside a block or a piece of code is none.
 */
export function linkedFiles(markdown) {
    const prose = markdown.replace(/^(```|~~~)[^]*?^\1.*$/gm, '').replace(/`[^`\n]*`/g, '');
    return [...prose.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map(([, target]) => target.replace(/#.*$/, ''))
        .filter(target => target !== '' && !target.startsWith('/') && !/^[a-z][a-z0-9+.-]*:/i.test(target)).map(target => decodeURIComponent(target));
}

/** The numbers of the questions of the list, in the order of the file: an item of the numbered list at the start of a line. */
export function questionNumbers(markdown) {
    return [...markdown.matchAll(/^(\d+)\. /gm)].map(([, number]) => Number(number));
}

/** What is wrong with the numbers of the questions: a number that stands twice, and one that is smaller than the one before it. */
export function numberProblems(numbers) {
    const problems = [];
    numbers.forEach((number, index) => {
        if (numbers.indexOf(number) !== index) {
            problems.push(`the number ${number} stands twice`);
        } else if (index > 0 && number < numbers[index - 1]) {
            problems.push(`the number ${number} stands behind ${numbers[index - 1]}`);
        }
    });
    return problems;
}
