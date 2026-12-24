#!/usr/bin/env node
// Runs the fast stage, "npm test", part by part, and writes the seconds of each part into build/fast-stage.json.
// The workflow runs it on Linux: the tests of the tools then fail when a part, or the whole stage, is over its limit.
// Usage: node tools/fast-stage.mjs
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { measured, overTheLimits } from './stages/fast-stage.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
try {
    const seconds = measured((command, folder) => spawnSync(command, { cwd: path.join(root, folder), stdio: 'inherit', shell: true }).status ?? 1);
    const whole = Math.round(Object.values(seconds).reduce((sum, took) => sum + took, 0) * 10) / 10;
    fs.mkdirSync(path.join(root, 'build'), { recursive: true });
    fs.writeFileSync(path.join(root, 'build/fast-stage.json'),
        `${JSON.stringify({ at: new Date().toISOString(), workflow: process.env.GITHUB_ACTIONS === 'true', platform: process.platform, processors: os.cpus().length, seconds }, null, 2)}\n`);
    console.log(`MEASURED the fast stage on ${os.cpus().length} processors: ${Object.entries(seconds).map(([name, took]) => `${name} ${took} s`).join(', ')}; ${whole} s as a whole`);
    overTheLimits(seconds).forEach(line => console.log(line));
} catch (error) {
    console.error(error.message);
    process.exit(1);
}
