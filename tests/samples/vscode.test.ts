import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, test } from 'vitest';
import { ROOT, STAGING } from './support.js';

const VERSION = fs.readFileSync(path.join(ROOT, 'version.txt'), 'utf8').trim();
const VSIX = path.join(STAGING, 'vscode', `migace-${VERSION}.vsix`);
const RUN = path.join(ROOT, 'editors/vscode/test/e2e/run.mjs');

// M8.1-AC-12
test('the staged extension installs into a clean VS Code and opens the Spring Boot sample', () => {
    expect(fs.existsSync(VSIX), `${VSIX}: "npm run stage" packs the extension`).toBe(true);
    // VS Code needs a screen. A Linux computer without one, such as that of the workflow, gets a screen that nobody sees.
    const headless = process.platform === 'linux' && !process.env.DISPLAY;
    const args = [RUN, '--vsix', VSIX, '--workspace', path.join(ROOT, 'samples/spring-boot-bookshop')];

    const ran = headless ? spawnSync('xvfb-run', ['-a', process.execPath, ...args], { encoding: 'utf8' }) : spawnSync(process.execPath, args, { encoding: 'utf8' });

    const said = `${ran.stdout}${ran.stderr}`.split('\n').filter(line => /✓|×|Tests in VS Code|Error|installed/.test(line)).join('\n');
    expect(said).toContain('Tests in VS Code, sample: 2 passed, 0 failed.');
    expect(ran.status, said).toBe(0);
}, 900_000);
