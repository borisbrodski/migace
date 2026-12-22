import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** The tests install the package as a user gets it: built from the code as it is now. */
export function setup(): void {
    execSync('npm run package', { cwd: fileURLToPath(new URL('../..', import.meta.url)), stdio: 'ignore' });
}
