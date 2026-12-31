import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
    {
        // tests/field/ is the folder of the tester: its scripts are no code of the product, and the coder changes nothing there.
        ignores: ['**/node_modules/**', 'tests/field/**', 'MIG-Ace-vault/journal/attachments/tree-sitter/**', 'editors/vscode/server/**', '**/.vscode-test/**', '.stryker-tmp/**', 'reports/**', '**/out/**', '**/dist/**', '**/generated/**', 'website/**', '**/.astro/**', 'build/**', 'samples/**/build/**', 'samples/**/.gradle/**', 'samples/**/lib/**', 'clients/java/build/**', 'clients/gradle/build/**', 'clients/gradle/.gradle/**', 'clients/java/.gradle/**'],
    },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
        rules: {
            semi: ['error', 'always'],
        },
    },
    {
        files: ['**/*.mjs'],
        languageOptions: { globals: { process: 'readonly', console: 'readonly', setInterval: 'readonly', URL: 'readonly' } },
    },
    {
        // The order of names and files must be the same on every computer, whatever its language.
        files: ['core/**', 'migql/**', 'databases/**'],
        rules: {
            'no-restricted-properties': ['error', {
                property: 'localeCompare',
                message: 'Order text by its characters (a < b), not with the rules of a language: the order must be the same on every computer.',
            }],
        },
    },
    {
        // Database-specific code is reached through interfaces that core/ defines.
        files: ['core/**'],
        rules: {
            'no-restricted-imports': ['error', {
                patterns: [
                    { regex: '(^|/)databases(/|$)', message: 'core/ imports nothing from databases/.' },
                    { regex: '(^|/)migql/generators(/|$)', message: 'core/ imports nothing from migql/generators/.' },
                ],
            }],
        },
    },
);
