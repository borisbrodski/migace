import { EmptyFileSystem, type Lexer } from 'langium';
import { createMigqlServices } from '../migql-module.js';
import { type Checksum, partChecksums } from './checksum.js';

let lexer: Lexer | undefined;

/** The checksums of the parts of a snippet that is given as text, by the name of the part, in the order of the text. */
export function checksumsOfText(text: string): Map<string, Checksum> {
    lexer ??= createMigqlServices(EmptyFileSystem).migql.parser.Lexer;
    return partChecksums(lexer.tokenize(text).tokens);
}
