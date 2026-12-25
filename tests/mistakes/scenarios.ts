import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readScenario, type Scenario } from './scenario.js';

const SCENARIOS = fileURLToPath(new URL('./scenarios', import.meta.url));

/** Every scenario of the folder, in the order of the names. MISTAKES_ONLY names one, for a look at a single scenario. */
export function scenarios(): Scenario[] {
    return fs.readdirSync(SCENARIOS).filter(name => fs.existsSync(path.join(SCENARIOS, name, 'scenario.yaml'))).sort()
        .filter(name => process.env.MISTAKES_ONLY === undefined || process.env.MISTAKES_ONLY.split(',').includes(name))
        .map(name => readScenario(name, fs.readFileSync(path.join(SCENARIOS, name, 'scenario.yaml'), 'utf8')));
}
