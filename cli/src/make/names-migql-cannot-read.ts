import type { SchemaModel } from '@openbrod/migace-core';
import { DOUBLE_QUOTE_IN_A_NAME } from '@openbrod/migace-migql';

/**
 * The names of a schema that no snippet can say, each as a sentence: those with a double quote in them. `mig make`
 * and `mig baseline` name such a thing in what they write, and MigQL refuses the name there, with errors that lead
 * elsewhere; so both stop before they write, with the sentence that MigQL has for such a name.
 */
export function namesMigqlCannotRead(model: SchemaModel): string[] {
    const named = [
        ...model.tables.flatMap(table => [
            [`the table ${table.name}`, table.name],
            ...table.columns.map(column => [`the column ${table.name}.${column.name}`, column.name]),
            ...[...(table.primaryKey ? [table.primaryKey] : []), ...table.uniques, ...table.foreignKeys, ...table.checks].map(each => [`the constraint ${each.name} of ${table.name}`, each.name]),
            ...table.indexes.map(index => [`the index ${index.name} of ${table.name}`, index.name]),
        ]),
        ...model.sequences.map(sequence => [`the sequence ${sequence.name}`, sequence.name]),
        ...model.enums.map(type => [`the type ${type.name}`, type.name]),
        ...model.domains.map(domain => [`the domain ${domain.name}`, domain.name]),
    ];
    return named.filter(([, name]) => name.includes('"')).map(([what]) => `${what} has a double quote in its name. ${DOUBLE_QUOTE_IN_A_NAME}`);
}
