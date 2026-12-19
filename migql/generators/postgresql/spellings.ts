import { AstUtils } from 'langium';
import { aliasesOf, FUNCTIONS } from '../../src/functions.js';
import { isFunctionCall } from '../../src/generated/ast.js';
import type { ProjectSnippet } from '../../src/project.js';
import { generatedFunction } from './expressions.js';

/**
 * The spellings of a function between which the choice is free on PostgreSQL: the main name and the aliases that
 * generate the same function. `substr` and `char_length` generate functions of their own, so they are never a choice.
 */
function freeSpellings(main: string): string[] {
    return [main, ...aliasesOf(main).filter(alias => generatedFunction(alias) === generatedFunction(main))];
}

/**
 * The spelling that a project uses most for a function, by the main name of the function, where it is not the main
 * name itself. `mig make` writes a call in this spelling. Without a use, and with a tie between the most used
 * spellings, the main name stays. The snippets of the archive count like the others.
 */
export function chosenSpellings(snippets: ProjectSnippet[]): Map<string, string> {
    const uses = new Map<string, number>();
    for (const each of snippets) {
        for (const call of AstUtils.streamAllContents(each.snippet).filter(isFunctionCall)) {
            const name = call.name.toLowerCase();
            uses.set(name, (uses.get(name) ?? 0) + 1);
        }
    }
    const chosen = new Map<string, string>();
    for (const main of Object.keys(FUNCTIONS)) {
        const counted = freeSpellings(main).map(spelling => ({ spelling, uses: uses.get(spelling) ?? 0 })).sort((a, b) => b.uses - a.uses);
        if (counted.length > 1 && counted[0].uses > counted[1].uses && counted[0].spelling !== main) {
            chosen.set(main, counted[0].spelling);
        }
    }
    return chosen;
}

/**
 * A text of MigQL with every call of a function in the spelling that was chosen for it. Only a call by a free
 * spelling is rewritten: the text of a call that generates a function of its own stays, so that the database gets
 * the same function again. Names in quotes and the content of texts are left alone.
 */
export function inSpelling(text: string, chosen: Map<string, string>): string {
    const spellingOf = new Map([...chosen].flatMap(([main, spelling]) => freeSpellings(main).map((each): [string, string] => [each, spelling])));
    // A text in single quotes, a name in double quotes, or a name with the parenthesis of a call behind it.
    return text.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|\b([A-Za-z_][A-Za-z_0-9]*)(?=\s*\()/g, (found, name: string | undefined) =>
        (name === undefined ? found : spellingOf.get(name.toLowerCase()) ?? found));
}
