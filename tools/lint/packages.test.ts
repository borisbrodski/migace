import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const root = fileURLToPath(new URL('../..', import.meta.url));
const json = (file: string) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')) as Record<string, Record<string, string> | string[]>;

function sources(folder: string): string[] {
    return fs.readdirSync(path.join(root, folder), { withFileTypes: true }).flatMap(entry => {
        const file = path.join(folder, entry.name);
        if (entry.isDirectory()) {
            return ['node_modules', 'out', 'generated'].includes(entry.name) ? [] : sources(file);
        }
        return file.endsWith('.ts') ? [file] : [];
    });
}

// M5.1-AC-01
describe('The package cli', () => {
    test('is a package of the workspace with the command mig, and uses core, migql and databases/postgresql', () => {
        const cli = json('cli/package.json');

        expect(json('package.json').workspaces).toContain('cli');
        expect(cli.bin).toEqual({ mig: 'bin/mig.mjs' });
        expect(Object.keys(cli.dependencies)).toEqual(expect.arrayContaining(['@openbrod/migace-core', '@openbrod/migace-migql', '@openbrod/migace-postgresql']));
    });

    test('is used by no other package', () => {
        for (const file of ['core/package.json', 'migql/package.json', 'databases/postgresql/package.json']) {
            const { dependencies = {}, devDependencies = {} } = json(file) as Record<string, Record<string, string>>;
            expect({ ...dependencies, ...devDependencies }, file).not.toHaveProperty('@openbrod/migace-cli');
        }
        const importing = ['core', 'migql', 'databases'].flatMap(sources).filter(file => /from '(@migace\/cli|(\.\.\/)+cli\/)/.test(fs.readFileSync(path.join(root, file), 'utf8')));
        expect(importing).toEqual([]);
    });
});
