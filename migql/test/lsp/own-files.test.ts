import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { ofAProjectInside } from '../../src/lsp/own-files.js';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';

const root = temporaryFolder('migql-own-');
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
for (const project of ['shop', 'shop/tools/inner', 'beside']) {
    fs.mkdirSync(path.join(root, project, 'migrations'), { recursive: true });
    fs.writeFileSync(path.join(root, project, 'migace.yaml'), '');
}
fs.mkdirSync(path.join(root, 'shop/drafts'), { recursive: true });
const at = (relative: string) => path.join(root, ...relative.split('/'));

// M8.7-AC-09: a file belongs to the nearest migace.yaml above it.
describe('What belongs to a project inside a folder of a language server', () => {
    const shop = [at('shop')];

    test('is a file of that project, at any depth, and the folder of that project itself', () => {
        expect(ofAProjectInside(at('shop/tools/inner/migrations/a.migql.yaml'), shop)).toBe(true);
        expect(ofAProjectInside(at('shop/tools/inner/migace.yaml'), shop)).toBe(true);
        expect(ofAProjectInside(at('shop/tools/inner'), shop)).toBe(true);
    });

    test('is not a file of the project of the server: its snippets, a draft in a folder without a project file, the folder itself', () => {
        expect(ofAProjectInside(at('shop/migrations/a.migql.yaml'), shop)).toBe(false);
        expect(ofAProjectInside(at('shop/drafts/a.migql.yaml'), shop)).toBe(false);
        expect(ofAProjectInside(at('shop/tools'), shop)).toBe(false);
        expect(ofAProjectInside(at('shop'), shop)).toBe(false);
    });

    test('is not a file of a project beside it: that file is outside the folder, and this rule says nothing about it', () => {
        expect(ofAProjectInside(at('beside/migrations/a.migql.yaml'), shop)).toBe(false);
        expect(ofAProjectInside(at('beside'), shop)).toBe(false);
    });

    test('is nothing for a server whose folder is no project itself, and for a server without a folder', () => {
        expect(ofAProjectInside(at('shop/tools/inner/migrations/a.migql.yaml'), [root])).toBe(false);
        expect(ofAProjectInside(at('shop/migrations/a.migql.yaml'), [root])).toBe(false);
        expect(ofAProjectInside(at('shop/tools/inner/migrations/a.migql.yaml'), [])).toBe(false);
    });

    test('is found for the folder that is a project among several folders of a server', () => {
        expect(ofAProjectInside(at('shop/tools/inner/migrations/a.migql.yaml'), [at('beside'), at('shop')])).toBe(true);
    });
});
