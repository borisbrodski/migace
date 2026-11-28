import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const TOOL = fileURLToPath(new URL('../java.mjs', import.meta.url));

// M4.3-AC-17
test('without a JDK the Java tasks are left out with a message, and the command succeeds', () => {
    const result = spawnSync(process.execPath, [TOOL, 'test'], { env: { PATH: '', JAVA_HOME: '' }, encoding: 'utf8' });

    expect(result.stdout).toContain('No JDK found: the Java tasks "test" in clients/java are left out.');
    expect(result.status).toBe(0);
});

// M4.4-AC-31
test('"npm test" runs no Java tests and needs no network; "npm run test:java" runs them', () => {
    const scripts = (JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8')) as { scripts: Record<string, string> }).scripts;

    expect(scripts.test).not.toMatch(/java|gradle/);
    expect(scripts['test:java']).toBe('node tools/java.mjs check');
});
