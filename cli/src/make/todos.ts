/**
 * What `mig make` leaves to the author when nobody answers: the text of every `todo` that it writes. Each kind starts
 * with words of its own, by which the page of the website about generated snippets lists it with what to do.
 */
export const TODO = {
    tableRename: {
        starts: 'Decide whether the table',
        text: (from: string, to: string) => `Decide whether the table ${from} is renamed to ${to}; if not, create ${to} and remove ${from}`,
    },
    columnRename: {
        starts: 'Decide whether',
        text: (table: string, from: string, to: string) => `Decide whether ${table}.${from} is renamed to ${table}.${to}; if not, add ${table}.${to} and remove ${table}.${from}`,
    },
    removal: {
        starts: 'Decide whether the',
        text: (what: string) => `Decide whether the ${what} is removed; its data would be lost`,
    },
    value: {
        starts: 'Choose a value for the rows of',
        text: (owner: string) => `Choose a value for the rows of ${owner} that exist`,
    },
    type: {
        starts: 'Confirm the new type of',
        text: (owner: string, column: string, from: string, to: string) => `Confirm the new type of ${owner}.${column}, ${from} to ${to}, or give the conversion with using`,
    },
    computed: {
        starts: 'PostgreSQL cannot change in place how',
        text: (table: string, column: string, generated: string | undefined) =>
            `PostgreSQL cannot change in place how ${table}.${column} is computed${generated !== undefined ? `, to ${generated}` : ''}; remove the column and add it again, or write the statement`,
    },
    domain: {
        starts: 'Change the type of the domain',
        text: (owner: string, from: string, to: string) => `Change the type of the domain ${owner} from ${from} to ${to}; PostgreSQL cannot do it while a column has the domain as its type`,
    },
    labels: {
        starts: 'Change the labels of',
        text: (owner: string, from: string[], to: string[]) => `Change the labels of ${owner} from ${from.join(', ')} to ${to.join(', ')}; PostgreSQL can only add labels, so the values need a conversion`,
    },
    noParts: {
        starts: 'write the parts',
        text: () => 'write the parts',
    },
} as const;
