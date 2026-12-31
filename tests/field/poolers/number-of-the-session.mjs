// number-of-the-session.mjs — the sign of M7.30-AC-02: is the process number that a client is told when it connects the
// one that the server says of the session? The same means a real session, another one means a pooler.
//
//   number-of-the-session.mjs <connections> <entry…>      needs scaled.sh up (NAME) and the poolers of the entries
import pg from 'pg';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const tool = join(dirname(fileURLToPath(import.meta.url)), 'scaled.sh'), ask = (...args) => spawnSync(tool, args, { encoding: 'utf8' }).stdout.trim();
const [connections, ...entries] = process.argv.slice(2), password = ask('password');
for (const entry of entries) {
    const [, host, port, database] = ask('url', entry).match(/\/\/(.*):(\d+)\/(.*)/), seen = { same: 0, other: 0, 'no number': 0, failed: 0 };
    for (let number = 0; number < Number(connections); number++) {
        const client = new pg.Client({ host, port: Number(port), database, user: 'bookshop', password }); client.on('error', () => { });
        try {
            await client.connect(); const { rows: [{ pid }] } = await client.query('select pg_backend_pid() as pid');
            seen[client.processID === pid ? 'same' : client.processID ? 'other' : 'no number']++;
        } catch { seen.failed++; } finally { await client.end().catch(() => { }); }
    }
    console.log(entry.padEnd(16), JSON.stringify(seen));
}
