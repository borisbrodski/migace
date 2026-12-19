import { AstUtils, EmptyFileSystem, URI } from 'langium';
import { FUNCTIONS } from './functions.js';
import { isFunctionCall } from './generated/ast.js';
import { createMigqlServices } from './migql-module.js';

const { shared } = createMigqlServices(EmptyFileSystem);
let count = 0;

/** How strict a check is. */
export interface CheckOptions {
    /**
     * A call of a function by an alias is a problem. A generated part is written from the SQL of a database, where
     * `substr` is a function of its own and not another name of `substring`.
     */
    mainNamesOnly?: boolean;
}

/** The first error of a snippet with this text under `do`, in the words of the parser and the checks; nothing without one. */
async function problemUnderDo(lines: string[], options: CheckOptions): Promise<string | undefined> {
    const name = `20000101-0000-check-${++count}`;
    const uri = URI.parse(`memory:///${name}/${name}.migql.yaml`);
    const source = [`migration: ${name}`, `uid: CHECK-${count}`, 'parts:', '  - p:', '      do: |', ...lines.map(line => `        ${line}`), ''].join('\n');
    const document = shared.workspace.LangiumDocumentFactory.fromString(source, uri);
    shared.workspace.LangiumDocuments.addDocument(document);
    try {
        await shared.workspace.DocumentBuilder.build([document], { validation: true });
        const errors = (document.diagnostics ?? []).filter(diagnostic => diagnostic.severity === 1);
        if (errors.length === 0) {
            const alias = options.mainNamesOnly
                ? AstUtils.streamAllContents(document.parseResult.value).filter(isFunctionCall).find(call => !Object.hasOwn(FUNCTIONS, call.name.toLowerCase())) : undefined;
            return alias ? `"${alias.name}" is an alias. A generated part calls a function by its main name.` : undefined;
        }
        const message = errors[0].message;
        return typeof message === 'string' ? message : message.value;
    } finally {
        shared.workspace.LangiumDocuments.deleteDocument(uri);
    }
}

/**
 * Why a text is not one MigQL expression, in the words of the parser and the checks; nothing when it is one.
 * The text stands as the value of an update, so that the same rules hold as in a written part.
 */
export async function expressionProblem(text: string, options: CheckOptions = {}): Promise<string | undefined> {
    if (/[\r\n]/.test(text)) {
        return 'The value must stand on one line.';
    }
    return problemUnderDo([`update t set c = ${text}`], options);
}

/** Why a text is not one statement of MigQL; nothing when it is one. A generated part asks it before it is written under `do`. */
export function statementProblem(text: string, options: CheckOptions = {}): Promise<string | undefined> {
    return problemUnderDo(text.split(/\r?\n/), options);
}
