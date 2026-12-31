// shop.mjs — the mock application of one release in a pod: it makes its own load until the cluster takes it away.
//
// What it asked, what failed and what it wrote last go into the database "results" beside the shop, every second and
// at its end: a pod that is gone cannot be asked any more. The driver is in-cluster.mjs.
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import pg from 'pg';
import { Client } from './client.mjs';

const { release, model } = JSON.parse(fs.readFileSync('/app/release/model.json', 'utf8'));
const [, host, port, database] = /\/\/([^:/]+):(\d+)\/(\w+)/.exec(process.env.BOOKSHOP_DB_URL);
const config = { host, port: Number(port), database, user: process.env.BOOKSHOP_DB_USER, password: process.env.BOOKSHOP_DB_PASSWORD };
const results = new pg.Pool({ ...config, database: 'results', max: 1, application_name: 'results' });
results.on('error', () => undefined);
const { rows: [{ number }] } = await results.query("insert into client (pod, release) values ($1, $2) returning number", [os.hostname(), release]);
const shop = new Client({ config, model, release, tag: `p${number}`, base: 10_000_000 * Number(number), rate: Number(process.env.RATE ?? 30), seed: Number(number), connections: 3 });
let sent = 0;
async function tell(ended = false) {
    const done = shop.record.slice(sent).findIndex(each => each.duration === undefined), now = ended || done < 0 ? shop.record.slice(sent) : shop.record.slice(sent, sent + done);
    sent += now.length;
    await results.query('insert into request select $1, x.start, x.kind, x.what, x.result, x.duration from jsonb_to_recordset($2::jsonb) as x (start numeric, kind text, what text, result text, duration numeric)', [number, JSON.stringify(now)]);
    await results.query('update client set last = $2, seen = clock_timestamp(), ended = $3 where number = $1', [number, JSON.stringify(shop.last), ended]);
}
await shop.prepare();
if (shop.record.some(each => each.result !== 'ok')) { console.error(shop.record.filter(each => each.result !== 'ok').slice(0, 5)); }
shop.start();
const ready = net.createServer(socket => socket.end()).listen(8080);
let telling = Promise.resolve();
const timer = setInterval(() => { telling = telling.then(() => tell()).catch(error => console.error(error.message)); }, 1000);
console.log(`${release} serves as client ${number}`);
for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, async () => {
        ready.close(); clearInterval(timer);
        await telling; await shop.stop(); await tell(true); await results.end();
        console.log(`${release}, client ${number}: ${JSON.stringify(shop.summary())}`);
        process.exit(0);
    });
}
