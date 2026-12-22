import * as fs from 'node:fs';

/** The version of MIG-Ace: that of the package which holds this code. */
export function version(): string {
    return (JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
}
