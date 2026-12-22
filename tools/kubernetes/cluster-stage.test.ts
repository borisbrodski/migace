import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const scripts = (JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;

// M7.10-AC-12
describe('The tests on a cluster', () => {
    test('stop with a clear message without KUBECONFIG, before any test and before anything is built', () => {
        const environment = { ...process.env };
        delete environment.KUBECONFIG;

        const stage = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--config', path.join(ROOT, 'tests/cluster/vitest.config.ts')],
            { cwd: ROOT, env: environment, encoding: 'utf8' });

        expect(stage.status).not.toBe(0);
        expect(`${stage.stdout}${stage.stderr}`).toContain('npm run test:cluster needs a cluster. Set KUBECONFIG to the kubeconfig of a cluster for tests, such as one of kind or k3s; '
            + 'the tests work in a namespace of their own, which they create and remove. clients/kubernetes/README.md says how.');
        expect(`${stage.stdout}${stage.stderr}`).not.toMatch(/\d+ passed/);
    });

    test('say which file is missing when KUBECONFIG names none', () => {
        const stage = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--config', path.join(ROOT, 'tests/cluster/vitest.config.ts')],
            { cwd: ROOT, env: { ...process.env, KUBECONFIG: path.join(ROOT, 'no-such-kubeconfig') }, encoding: 'utf8' });

        expect(stage.status).not.toBe(0);
        expect(`${stage.stdout}${stage.stderr}`).toContain(`KUBECONFIG names ${path.join(ROOT, 'no-such-kubeconfig')}, and there is no such file.`);
    });

    test('are a command of their own: no other stage runs them, and the workflow does not', () => {
        expect(scripts['test:cluster']).toBe('npm run stage && vitest run --config tests/cluster/vitest.config.ts');
        // The second command builds a cluster in Docker for the same tests, and removes it again.
        expect(scripts['test:cluster:docker']).toBe('npm run stage && node tools/cluster/in-docker.mjs');
        for (const [name, script] of Object.entries(scripts)) {
            if (!name.startsWith('test:cluster')) {
                expect(script, name).not.toMatch(/test:cluster|tests\/cluster|tools\/cluster/);
            }
        }
        const workflows = path.join(ROOT, '.github/workflows');
        for (const file of fs.readdirSync(workflows)) {
            expect(fs.readFileSync(path.join(workflows, file), 'utf8'), file).not.toMatch(/test:cluster|tests\/cluster|KUBECONFIG/);
        }
    });

    // M7.10 choice 4: no test prints the kubeconfig. Only the setup of the stage names the variable, and it only asks whether the file is there.
    test('read nothing of a kubeconfig themselves: kubectl and helm take the file by the variable', () => {
        const files = fs.readdirSync(path.join(ROOT, 'tests/cluster')).filter(name => name.endsWith('.ts'));
        const naming = files.filter(file => fs.readFileSync(path.join(ROOT, 'tests/cluster', file), 'utf8').includes('process.env.KUBECONFIG'));

        expect(naming).toEqual(['global-setup.ts']);
        expect(fs.readFileSync(path.join(ROOT, 'tests/cluster/global-setup.ts'), 'utf8')).not.toMatch(/readFile|createReadStream/);
    });
});
