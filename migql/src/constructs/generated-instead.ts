import { actionName } from '../actions/parameters.js';
import { type ActionEntry, type DoEntry, isActionEntry, isAddConstraint, isAlterTable, isCreateIndex, isDoEntry, isDropColumn, isUnique, type Part } from '../generated/ast.js';
import { phaseOf } from '../model/snippet.js';

/**
 * Where a project with rolling upgrades gets something else than a part says. A part of the phase `start` runs while
 * the application runs, so a few operations are generated in another form there. The author is told: by an editor at
 * the operation, by `mig compile` once for the part, and by the page of the documentation, all with these words.
 */

/** Where the documentation says the same, with examples. */
export const GENERATED_INSTEAD_PAGE = 'https://migace.openbrod.org/docs/zero-downtime#what-mig-ace-generates-instead';

export const GENERATED_INSTEAD = {
    'column-rename': 'In a project with rolling upgrades this is not one rename. The phase start adds the column under the new name, keeps both columns the same with a trigger, '
        + 'builds the indexes and unique constraints that schema/ gives the new column, and copies the values; the phase finish drops the old column. '
        + 'So each version of the application finds the name that it knows.',
    'drop-column': 'In a project with rolling upgrades this drop is spread over the two phases. The phase start only lifts the mandatory rule of the column, '
        + 'so that the new version can insert without it; the phase finish drops the column, when no instance of the older version uses it any more.',
    'create-index': 'In a project with rolling upgrades this index is built with "concurrently", in a statement outside a transaction. '
        + 'So the application can write while the index is built; the build takes longer, and the next run clears away a try that did not end.',
    'add-unique': 'In a project with rolling upgrades the index of this constraint is built first, with "create unique index concurrently" in a statement outside a transaction, '
        + 'and the constraint then takes that index. So the application can write while the index is built.',
} as const;

export type GeneratedInstead = keyof typeof GENERATED_INSTEAD;

/** The operation of a part that is generated in another form with rolling upgrades, and which form; nothing for every other part. */
export function generatedInstead(part: Part): { entry: DoEntry | ActionEntry, property: 'statement' | 'action', kind: GeneratedInstead } | undefined {
    if (phaseOf(part) === 'finish') {
        return undefined;
    }
    for (const entry of part.entries) {
        if (isActionEntry(entry) && actionName(entry) === 'column-rename') {
            return { entry, property: 'action', kind: 'column-rename' };
        }
        if (isDoEntry(entry)) {
            const kind = ofStatement(entry);
            return kind && { entry, property: 'statement', kind };
        }
    }
    return undefined;
}

function ofStatement(entry: DoEntry): GeneratedInstead | undefined {
    const statement = entry.statement;
    // An index that the author builds with "concurrently" is built as written.
    if (isCreateIndex(statement)) {
        return statement.concurrently ? undefined : 'create-index';
    }
    if (!isAlterTable(statement)) {
        return undefined;
    }
    return isDropColumn(statement.action) ? 'drop-column'
        : isAddConstraint(statement.action) && isUnique(statement.action.constraint?.rule) ? 'add-unique' : undefined;
}

/** What the author is told about such an operation: the text, and where the documentation says more. */
export function generatedInsteadText(kind: GeneratedInstead): string {
    return `${GENERATED_INSTEAD[kind]} See ${GENERATED_INSTEAD_PAGE}`;
}
