import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { teachesNpxMig } from './npx.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/** Folders that hold no text of MIG-Ace, or text of the vault, which records what was found and decided. */
const LEFT_OUT = new Set(['node_modules', '.git', 'build', 'dist', 'out', '.gradle', '.astro', 'MIG-Ace-vault', '.vscode-test', 'attachments']);
const TEXT = /\.(md|mdx|ts|mts|mjs|js|json|ya?ml|sh|cmd|bat|ps1|kt|kts|java|astro|txt|toml)$/;

function files(folder: string): string[] {
    return fs.readdirSync(path.join(ROOT, folder), { withFileTypes: true }).flatMap(entry => {
        const file = folder === '' ? entry.name : `${folder}/${entry.name}`;
        if (entry.isDirectory()) {
            return LEFT_OUT.has(entry.name) ? [] : files(file);
        }
        return TEXT.test(entry.name) ? [file] : [];
    });
}

// M7.25-AC-05
describe('The command of MIG-Ace through npx', () => {
    test.each([
        ['npx mig --help', true],
        ['run `npx mig make`', true],
        ['npx --no-install mig compile', true],
        ["run('npx', ['mig'])", false],
        ['npx mig', true],
        ['npx  -y mig test', true],
        ['npx migace --help', false],
        ['npx --no-install migace compile', false],
        ['npm install --save-dev migace && mig test', false],
        ['npx mig-tool', false],
        ['npx migrate', false],
    ])('%s teaches npx mig: %s', (text, found) => {
        expect(teachesNpxMig(text)).toBe(found);
    });

    test('no page, message, script or note of the repository writes npx mig: it can run the package of another author', () => {
        // The two files that say what is refused.
        const own = ['tools/commands/npx.test.ts', 'tools/commands/npx.ts'];

        // M7.27-AC-02: the scripts of the tester are read too, though the rules for the tests leave them out.
        expect(files('').some(file => file.startsWith('tests/field/'))).toBe(true);
        expect(files('').filter(file => !own.includes(file) && teachesNpxMig(fs.readFileSync(path.join(ROOT, file), 'utf8')))).toEqual([]);
    });
});
