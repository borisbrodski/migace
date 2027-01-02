/**
 * What `mig make` leaves to the author when nobody answers: the text of every `todo` that it writes. Each kind starts
 * with words of its own, by which the page of the website about generated snippets lists it with what to do.
 */
/** What the todo of a copy says where the proposed statement holds the rows that it reads. */
const HELD = 'The statement holds the rows that it reads, so that a row which the application deletes meanwhile does not stop the copy; MigQL has no such clause, so write it as a native part. ';

export const TODO = {
    tableRename: {
        starts: 'Decide whether the table',
        text: (from: string, to: string) => `Decide whether the table ${from} is renamed to ${to}; if not, create ${to} and remove ${from}`,
    },
    sequenceRename: {
        starts: 'Decide whether the sequence',
        text: (from: string, to: string) => `Decide whether the sequence ${from} is renamed to ${to}, which keeps the number that it has reached; if not, create ${to} and remove ${from}, and ${to} starts at its first number`,
    },
    sequenceStart: {
        starts: 'Say which key takes its numbers from',
        text: (sequence: string) => `Say which key takes its numbers from the new sequence ${sequence}, by its column and its table in place of the question marks in the statement, so that the sequence starts behind the rows that are there. `
            + 'Delete this part if no table with rows takes its numbers there',
    },
    timeZone: {
        starts: 'Say in which time zone the times of',
        text: (owner: string, column: string, from: string, to: string) => `Say in which time zone the times of ${owner}.${column} were written, in place of the question mark in the statement, such as Europe/Berlin or UTC. `
            + `The type changes from ${from} to ${to}, and the zone decides which moment each time becomes`,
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
        /** `unique`: a unique constraint or index that the column is part of, as `the unique constraint <name>`. Empty values are never equal, so it allowed rows that one value for all makes equal. */
        text: (owner: string, column?: string, unique?: string) => `Choose a value for the rows of ${owner} that exist`
            + (unique === undefined ? '' : `; ${column} is part of ${unique}, and rows that differ only in ${column} while it is empty get equal with one value for all, so choose values that differ, or remove such rows in a part before`),
    },
    type: {
        starts: 'Confirm the new type of',
        text: (owner: string, column: string, from: string, to: string) => `Confirm the new type of ${owner}.${column}, ${from} to ${to}, or give the conversion behind the type, as "using <expression>"`,
    },
    partition: {
        starts: 'Write this part by hand',
        /** The text has no colon with a space behind it, so that it stands on one line of YAML. */
        text: (table: string, what: 'comes' | 'goes' | 'changes') => `Write this part by hand. ${table} is ${{
            comes: 'a partition in schema/, and the database that the snippets reach has no such table',
            goes: 'a partition in the database that the snippets reach, and schema/ has no such table',
            changes: 'partitioned, or a partition, in schema/ or in the database that the snippets reach, and not in the other',
        }[what]}. MIG-Ace knows that a table is a partition and not of which table or for which rows, so it writes no statement for it. `
            + 'Put the statement here as native SQL, such as create table … partition of … for values …, or alter table … attach partition, in place of the one that is there',
    },
    largeObject: {
        starts: 'Say whether',
        /** The text has no colon with a space behind it, so that it stands on one line of YAML. */
        text: (owner: string, column: string, from: string, to: string) => `Say whether ${owner}.${column} holds large objects. A column of the type oid holds the number of a large object where Hibernate wrote a field with Lob, `
            + `and a cast from ${from} to ${to} would keep the number and lose the content. The statement ${from === 'oid' ? 'reads the content with lo_get' : 'writes a large object for each value with lo_from_bytea'}, `
            + `as UTF-8 for a text${from === 'oid' ? '; a number that names no large object stops it' : ''}. Take this todo away if that is right. If the column holds plain numbers, take the using away`,
    },
    computed: {
        starts: 'PostgreSQL cannot change in place how',
        text: (table: string, column: string, generated: string | undefined, virtual = false) =>
            `PostgreSQL cannot change in place how ${table}.${column} is computed${generated !== undefined ? `, to ${generated}` : ''}${virtual ? ', computed when it is read (virtual)' : ''}; remove the column and add it again, or write the statement`,
    },
    domain: {
        starts: 'Change the type of the domain',
        text: (owner: string, from: string, to: string) => `Change the type of the domain ${owner} from ${from} to ${to}; PostgreSQL cannot do it while a column has the domain as its type`,
    },
    labels: {
        starts: 'Change the labels of',
        text: (owner: string, from: string[], to: string[]) => `Change the labels of ${owner} from ${from.join(', ')} to ${to.join(', ')}; PostgreSQL can only add labels, so the values need a conversion`,
    },
    copyLinks: {
        starts: 'Copy the links first if they stay',
        /** A reference goes while a new table refers to both tables. The text has no colon with a space behind it. */
        text: (from: string, column: string, to: string, proposal: string) => `Copy the links first if they stay. ${from} loses ${column}, a reference, and the new table ${to} refers to both tables. `
            + `A part before this one can copy them, such as "${proposal}". ${HELD}Then take this todo away; take it away too if nothing is to copy`,
    },
    chooseLink: {
        starts: 'Choose which link stays if the links move',
        /** A table of links goes while one of its tables gets a reference to the other. */
        text: (from: string, to: string, column: string, proposal: string) => `Choose which link stays if the links move. ${from} goes, and ${to} gets the reference ${column}. `
            + `A row of ${to} can have several links there and keeps one, so a copy has to choose, such as "${proposal}", which takes the smallest. Then take this todo away; take it away too if nothing is to copy`,
    },
    copyFirst: {
        starts: 'Copy the rows first if their values move',
        /**
         * `whole`: the table itself goes. `to` are the tables that get columns of the same names and types, `proposals` a
         * statement for each. `phases`: the project has rolling upgrades, in which the older version writes the table
         * between the two phases. `more`: the table loses columns to several tables (`among`), or loses other columns that
         * move nowhere (`alsoLost`), or a proposal holds the rows that it reads (`held`). The text has no colon with a space behind it, so that it stands on one line of YAML.
         */
        text: (from: string, whole: boolean, columns: string[], to: string[], proposals: string[], phases = false, more: { among?: string[], alsoLost?: string[], held?: boolean } = {}) =>
            `Copy the rows first if their values move. ${from} ${whole ? 'goes with' : 'loses'} ${columns.join(', ')}, and ${to.join(' and ')} ${to.length === 1 ? 'gets' : 'get'} `
            + `${columns.length === 1 && to.length === 1 ? 'a column of the same name and type' : 'columns of the same names and types'}. `
            + `A part before this one can copy them, such as "${proposals.join('" and "')}". `
            + (more.held ? HELD : '')
            + (more.among ? `${from} loses columns to ${more.among.join(' and ')}, and a copy of every row into each of them is hardly meant. ` : '')
            + (more.alsoLost ? `${from} also loses ${more.alsoLost.join(' and ')}, in a part behind the copies, which may tell which rows belong where, such as with a where behind the statement. ` : '')
            + (phases ? `This project has rolling upgrades, and between the two phases the older version still writes ${from}, so a copy in the phase start alone loses what it writes then. `
                + 'Copy once more in a part of the phase finish before this one, where the new version does not change what was copied, or keep both places the same with a trigger of schema/ between the phases. ' : '')
            + 'Then take this todo away; take it away too if nothing is to copy',
    },
    noParts: {
        starts: 'write the parts',
        text: () => 'write the parts',
    },
} as const;
