import type { PlanSnippet } from '@openbrod/migace-core';

/** A condition of a part that asks for a column or a table which a later part takes away. */
export interface ConditionOnWhatGoes {
    /** The snippet and the part of the condition. */
    uid: string;
    part: string;
    /** `the column book.stock` or `the table book`. */
    what: string;
    /** The snippet and the part that take it away. */
    by: string;
}

/** The names that a condition uses, without those inside its texts: a question about the schema names a column in a text, and can always be asked. */
function namesIn(sql: string): Set<string> {
    const withoutTexts = sql.replace(/'(?:[^']|'')*'/g, ' ');
    return new Set([...withoutTexts.matchAll(/"((?:[^"]|"")+)"|[A-Za-z_][\w$]*/g)].map(match => (match[1] !== undefined ? match[1].replace(/""/g, '"') : match[0].toLowerCase())));
}

/**
 * M7.35-AC-06: on a database of the newest release such a condition can never be asked again. A script judges it by
 * the rule of M7.35-AC-05: a part that an earlier script left out stays left out. The author hears of it at the build,
 * for the parts of the snippets that a release has (`released`). The names are found by their words in the condition:
 * a column counts when the condition names it and its table, a table when the condition names it.
 */
export function conditionsOnWhatGoes(snippets: PlanSnippet[], released: (uid: string) => boolean): ConditionOnWhatGoes[] {
    const parts = snippets.flatMap(snippet => snippet.parts.map(part => ({ snippet, part })));
    return parts.flatMap(({ snippet, part }, index): ConditionOnWhatGoes[] => {
        if (part.when === undefined || !released(snippet.uid)) {
            return [];
        }
        const names = namesIn(part.when.sql);
        for (const later of parts.slice(index + 1)) {
            const by = `${later.snippet.name}, part ${later.part.name}`;
            for (const step of later.part.steps) {
                const table = (step.tables ?? []).find(each => names.has(each));
                if (table !== undefined) {
                    return [{ uid: snippet.uid, part: part.name, what: `the table ${table}`, by }];
                }
                const column = /\bdrop\s+column\b/i.test(step.sql) ? (step.columns ?? []).find(each => names.has(each.slice(0, each.indexOf('.'))) && names.has(each.slice(each.indexOf('.') + 1))) : undefined;
                if (column !== undefined) {
                    return [{ uid: snippet.uid, part: part.name, what: `the column ${column}`, by }];
                }
            }
        }
        return [];
    });
}

/** The note of a build at the part with the condition. */
export function conditionOnWhatGoesText(found: ConditionOnWhatGoes): string {
    return `the condition of this part asks for ${found.what}, which ${found.by} takes away. Where that part has run, the condition cannot be asked again: `
        + 'a script leaves the part out there if an earlier script left it out, and says so in one line. A database that has never decided this part and lacks '
        + `${found.what} gets the error of PostgreSQL.`;
}
