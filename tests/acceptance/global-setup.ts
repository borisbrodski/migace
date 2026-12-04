import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** The scenarios run the command as a user does: built. A build is quick, and a stale one would test old code. */
export function setup(): void {
    execSync('npm run build', { cwd: fileURLToPath(new URL('../..', import.meta.url)), stdio: 'ignore' });
}
