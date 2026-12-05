import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const root = fileURLToPath(new URL('../..', import.meta.url));

// M5.4-AC-25
describe('npm run test:llm', () => {
    test('ends with a message that names both variables when they are not set', () => {
        const env = { ...process.env };
        delete env.MIGACE_LLM_ENDPOINT;
        delete env.MIGACE_LLM_MODEL;

        const run = spawnSync(process.execPath, [path.join(root, 'tools/test-llm.mjs')], { cwd: root, env, encoding: 'utf8' });

        expect(run.status).toBe(2);
        expect(run.stderr).toContain('MIGACE_LLM_ENDPOINT');
        expect(run.stderr).toContain('MIGACE_LLM_MODEL');
    });

    test('has tests that npm test does not run: their files do not end in .test.ts', () => {
        const files = fs.readdirSync(path.join(root, 'cli/test/llm-real')).filter(name => name.endsWith('.ts') && name !== 'vitest.config.ts');

        expect(files.length).toBeGreaterThan(0);
        expect(files.filter(name => /\.test\.ts$/.test(name))).toEqual([]);
    });
});
