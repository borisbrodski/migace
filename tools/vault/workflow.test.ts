import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const read = (file: string) => fs.readFileSync(fileURLToPath(new URL(`../../${file}`, import.meta.url)), 'utf8');
/** The lines of the trigger `push` of a workflow, without comments. */
const pushOf = (workflow: string) => /^ {2}push:\n((?: {4}.*\n)+)/m.exec(workflow)![1].split('\n').map(line => line.trim()).filter(line => line !== '' && !line.startsWith('#'));

// M7.23-AC-01, M7.23-AC-02, M7.27-AC-02
describe('A push of the vault or of the folder of the tester alone', () => {
    test('does not start the build: a push starts it when one changed file is outside the two folders', () => {
        expect(pushOf(read('.github/workflows/build.yml'))).toEqual(['branches-ignore: [main]', "paths-ignore: ['MIG-Ace-vault/**', 'tests/field/**']"]);
    });

    test('starts the workflow of the vault, on the same branches', () => {
        expect(pushOf(read('.github/workflows/vault.yml'))).toEqual(['branches-ignore: [main]', "paths: ['MIG-Ace-vault/**', 'tests/field/**']"]);
    });

    test('runs the tests that read the vault and those that read every text of the repository, on Linux alone, and no other command', () => {
        const workflow = read('.github/workflows/vault.yml');

        expect([...workflow.matchAll(/^ +runs-on: (.+)$/gm)].map(([, system]) => system)).toEqual(['ubuntu-latest']);
        expect([...workflow.matchAll(/^ +- run: (.+)$/gm)].map(([, command]) => command)).toEqual(['npm ci', 'npm run test:vault', 'npm run test:texts']);
        expect(workflow).not.toMatch(/^ +run: \|/m);
    });

    test('the tests that read every text are the form of the command through npx and the rules for the tests; they build nothing', () => {
        const script: string = JSON.parse(read('package.json')).scripts['test:texts'];

        expect(script).toBe('vitest run --config tools/vitest.config.ts tools/commands/ tools/testing/');
        for (const tests of script.split(' ').slice(4)) {
            expect(fs.existsSync(fileURLToPath(new URL(`../../${tests}`, import.meta.url))), tests).toBe(true);
        }
    });

    test('the tests that read the vault are the checks of its links and numbers, of the criteria, and of the pages that it lists', () => {
        const script: string = JSON.parse(read('package.json')).scripts['test:vault'];

        expect(script).toBe('vitest run --config tools/vitest.config.ts tools/vault/ tools/criteria/ tools/website/two-views.test.ts');
        for (const tests of script.split(' ').slice(4)) {
            expect(fs.existsSync(fileURLToPath(new URL(`../../${tests}`, import.meta.url))), tests).toBe(true);
        }
    });

    test('the build still runs every test of the tools, those of the vault among them', () => {
        expect(read('.github/workflows/build.yml')).toContain('npm run test:tools');
        expect(JSON.parse(read('package.json')).scripts['test:tools']).toBe('vitest run --config tools/vitest.config.ts');
    });
});
