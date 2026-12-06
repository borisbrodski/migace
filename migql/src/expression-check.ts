import { EmptyFileSystem, URI } from 'langium';
import { createMigqlServices } from './migql-module.js';

const { shared } = createMigqlServices(EmptyFileSystem);
let count = 0;

/**
 * Why a text is not one MigQL expression, in the words of the parser and the checks; nothing when it is one.
 * The text stands as the value of an update, so that the same rules hold as in a written part.
 */
export async function expressionProblem(text: string): Promise<string | undefined> {
    if (/[\r\n]/.test(text)) {
        return 'The value must stand on one line.';
    }
    const name = `20000101-0000-expression-${++count}`;
    const uri = URI.parse(`memory:///${name}/${name}.migql.yaml`);
    const source = [`migration: ${name}`, `uid: EXPRESSION-${count}`, 'parts:', '  - p:', '      do: |', `        update t set c = ${text}`, ''].join('\n');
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
