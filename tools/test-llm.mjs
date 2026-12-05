#!/usr/bin/env node
// The tests of the questions and answers of mig baseline against a real language model, by hand.
// Usage: MIGACE_LLM_ENDPOINT=http://localhost:8080/v1 MIGACE_LLM_MODEL=<model> npm run test:llm [-- --record]
// With --record the answers of the model are written into cli/test/llm/answers.yaml; review the diff as after test:generate.
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

if (!process.env.MIGACE_LLM_ENDPOINT || !process.env.MIGACE_LLM_MODEL) {
    console.error('npm run test:llm needs MIGACE_LLM_ENDPOINT, the address of the server, such as http://localhost:8080/v1, and MIGACE_LLM_MODEL, the name of its model.');
    process.exit(2);
}
const root = fileURLToPath(new URL('..', import.meta.url));
// The test writes what each table got into this file; the test runner keeps the output of a test to itself.
const results = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'migace-llm-')), 'results.txt');
const run = spawnSync('npx', ['vitest', 'run', '--config', 'cli/test/llm-real/vitest.config.ts'], {
    cwd: root, stdio: 'inherit', shell: process.platform === 'win32',
    env: { ...process.env, MIGACE_LLM_RECORD: process.argv.includes('--record') ? 'yes' : 'no', MIGACE_LLM_RESULTS: results },
});
if (fs.existsSync(results)) {
    console.log(fs.readFileSync(results, 'utf8'));
}
fs.rmSync(path.dirname(results), { recursive: true, force: true });
process.exit(run.status ?? 1);
