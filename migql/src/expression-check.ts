import { EmptyFileSystem, URI } from 'langium';
import { createMigqlServices } from './migql-module.js';

const { shared } = createMigqlServices(EmptyFileSystem);
let count = 0;

/** The first error of a snippet with this text under `do`, in the words of the parser and the checks; nothing without one. */
async function problemUnderDo(lines: string[]): Promise<string | undefined> {
    const name = `20000101-0000-check-${++count}`;
    const uri = URI.parse(`memory:///${name}/${name}.migql.yaml`);
    const source = [`migration: ${name}`, `uid: CHECK-${count}`, 'parts:', '  - p:', '      do: |', ...lines.map(line => `        ${line}`), ''].join('\n');
    const document = shared.workspace.LangiumDocumentFactory.fromString(source, uri);
    shared.workspace.LangiumDocuments.addDocument(document);
    try {
        await shared.workspace.DocumentBuilder.build([document], { validation: true });
        const errors = (document.diagnostics ?? []).filter(diagnostic => diagnostic.severity === 1);
        if (errors.length === 0) {
            return undefined;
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
export async function expressionProblem(text: string): Promise<string | undefined> {
    if (/[\r\n]/.test(text)) {
        return 'The value must stand on one line.';
    }
    return problemUnderDo([`update t set c = ${text}`]);
}

/** Why a text is not one statement of MigQL; nothing when it is one. A generated part asks it before it is written under `do`. */
export function statementProblem(text: string): Promise<string | undefined> {
    return problemUnderDo(text.split(/\r?\n/));
}
