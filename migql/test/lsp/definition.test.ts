import { describe, expect, test } from 'vitest';
import { createMigql, lines } from '../support.js';

const { services, parse } = createMigql();

/** Where "go to definition" leads from the place of `<|>` in a text: the file and the text at the target. */
async function target(marked: string): Promise<{ file: string, text: string } | undefined> {
    const offset = marked.indexOf('<|>');
    const document = await parse(marked.replace('<|>', ''), { validation: true });
    const links = await services.migql.lsp.DefinitionProvider!.getDefinition(document, { textDocument: { uri: document.textDocument.uri }, position: document.textDocument.positionAt(offset) });
    const [link] = links ?? [];
    if (!link) {
        return undefined;
    }
    const there = services.shared.workspace.LangiumDocuments.all.find(each => each.uri.toString() === link.targetUri)!;
    return { file: link.targetUri.split('/').at(-1)!, text: there.textDocument.getText(link.targetSelectionRange) };
}

// M8.1-AC-06
describe('Go to the snippet behind a name', () => {
    const STATUS = lines('migration: 20260518-1000-order-status', 'uid: 01JG0000000000000000000001', 'parts:', '  - add-column:', '      do: delete from orders',
        '  - link-status:', '      do: delete from customer');

    test('from the part of a "ran" condition to that part in its snippet', async () => {
        await parse(STATUS, { validation: true });

        expect(await target(lines('repair: 20260622-0900-repair-order-status', 'when: ran order-status.link-<|>status from 1.2.0')))
            .toEqual({ file: '20260518-1000-order-status.migql.yaml', text: 'link-status' });
    });

    test('from the name of the snippet in a "ran" condition to that snippet', async () => {
        await parse(STATUS, { validation: true });

        expect(await target(lines('repair: 20260622-0900-repair-order-status', 'when: ran order-<|>status.link-status from 1.2.0')))
            .toMatchObject({ file: '20260518-1000-order-status.migql.yaml' });
    });

    test('a name that no snippet has leads nowhere', async () => {
        expect(await target(lines('repair: 20260622-0900-repair-order-status', 'when: ran no-such-<|>snippet.part from 1.2.0'))).toBeUndefined();
    });
});
