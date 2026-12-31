// walks.mjs — random walks through the tree of releases, against a small model of an installation (T8, section 3, point 5).
//
//   RELEASES=<tree>/releases node walks.mjs [--seed <n>] [--walks <n>] [--steps <n>] [--postgresql 15|16|17|18] [--path <fast-check path>]
//   --replica yes: a primary with a replica, and one more way in which a run ends: the primary dies and the replica takes over.
//   KNOWN_TOO=yes judges the known finding about 1.0.0 as well: a play of the tool against itself, which has to find it.
//
// A walk is a list of steps: start, finish and whole runs of any release, by the runner or by psql, some of them ended in
// the middle by the server, by kill -9 or by a crash of the server; dry runs and start checks; indexes and tables of an administrator; a row that a part cannot take; visits of
// the applications that may run. The model says what the manual promises for each step. fast-check makes a walk that
// breaks a promise smaller and prints it with the seed and the path that play it again. Needs what play.mjs needs.
import fc from 'fast-check';
import * as fs from 'node:fs';
import pg from 'pg';
import { TwoServers } from './two-servers.mjs';
import { parseArgs } from 'node:util';
import { Server, catalog, leftovers, migrate, scriptOf } from '../search/play.mjs';
import { SPAN, compatible, difference, lostValues, modelFor, said, startCheck, config } from './checks.mjs';
import { Client } from './client.mjs';

const { values: given } = parseArgs({ options: { seed: { type: 'string' }, walks: { type: 'string' }, steps: { type: 'string' }, postgresql: { type: 'string' }, path: { type: 'string' }, replica: { type: 'string' } } });
const RELEASES = fs.readdirSync(process.env.RELEASES).sort();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
/** The snippets that a release has: its script names every one. */
const snippets = new Map(RELEASES.map(release => [release, new Set(fs.readFileSync(scriptOf(release), 'utf8').match(/\b2026\d{4}-\d{4}-[a-z-]+/g))]));
const holds = (all, some) => [...snippets.get(some)].every(each => snippets.get(all).has(each));
/** What left the script with "mig archive": a database has to have run it before. */
const { ARCHIVED = new Map([['3.4.0', '2.0.0']]), WITHOUT_NOTES = ['1.0.0', '3.2.0', '3.3.0', '3.4.0'] } = await import(process.env.PATHS ?? './paths.mjs');
const able = (release, at) => holds(release, at) && (!ARCHIVED.has(release) || holds(at, ARCHIVED.get(release)));
const OWN = /own_/;

const must = (right, words) => { if (!right) { throw new Error(words); } };

/** The database of one walk, and the applications that visit it. */
class Shop {
    constructor(server, database) {
        this.server = server; this.database = database; this.clients = new Map(); this.story = [];
        this.pool = new pg.Pool({ ...config(server, database), max: 2, application_name: 'walk' });
        this.pool.on('error', () => undefined);
        // The checks ask by a connection of their own: a psql for each question takes most of the time of a walk.
        this.direct = Object.create(server, { json: { value: async (_, sql) => (await this.pool.query(sql)).rows } });
    }
    async end() {
        for (const client of this.clients.values()) { await client.stop(); }
        await this.pool.end();
        await this.server.psql('postgres', `drop database if exists ${this.database} with (force)`);
    }
    /** How many sessions of a run there are; with a function of the server, which it is called for each. */
    async running(what = 'pid') {
        const { rows } = await this.pool.query(`select count(${what})::int as n from pg_stat_activity where application_name like 'migace-%' and datname = current_database()`);
        return rows[0].n;
    }
    async truth() {
        const rows = Object.fromEntries((await this.server.json(this.database, 'select * from mig_meta')).map(row => Object.values(row)));
        const [, word, fingerprint] = /^(\w+)\W+(s1:\w+)/.exec(rows.phase ?? '') ?? [];
        return { release: rows.release, word, phase: RELEASES.find(each => JSON.parse(fs.readFileSync(scriptOf(each).replace(/\.sql$/, '.json'), 'utf8')).fingerprint === fingerprint) };
    }
    async visit(release) {
        if (!this.clients.has(release)) {
            const base = SPAN * (this.clients.size + 1);
            this.clients.set(release, new Client({ config: config(this.server, this.database), model: await modelFor(this.server, release), release, tag: `v${this.clients.size}`, base, seed: base + 7, connections: 1 }));
        }
        const failed = await this.clients.get(release).visit();
        must(failed.length === 0, `the application ${release} fails: ${failed.slice(0, 3).join(' | ')}`);
    }
    /** Every value of every application is there, read through the columns of a release. */
    async values(release) {
        const reader = await modelFor(this.server, release);
        for (const client of this.clients.values()) {
            const { wrong } = await lostValues(this.direct, this.database, client, reader);
            must(wrong.length === 0, `values are lost for ${release}: ${wrong.slice(0, 3).join(' | ')}`);
        }
    }
    async schema(release) {
        const wrong = difference(await catalog(this.server, this.database), await this.server.reference(release)).filter(each => !OWN.test(each));
        must(wrong.length === 0, `the schema is not that of ${release}: ${wrong.slice(0, 4).join(' | ')}`);
    }
    /** What a refusal and a question must leave as it is. */
    async state() {
        const meta = await this.server.sql(this.database, "select key, value from mig_meta where key in ('phase', 'release', 'fingerprint') order by key");
        return JSON.stringify([await catalog(this.server, this.database), meta]);
    }
}

/** The server notices within a second or two that the program is gone; psql in its container may even come to its end. */
async function gone(server, database) {
    for (let i = 0; i < 300; i++) { if (await server.sql(database, "select count(*) from pg_stat_activity where application_name like 'migace-%' and datname = current_database()") === '0') { return; } await wait(100); }
    throw new Error('the session of a killed run is still there after 30 seconds');
}

/** The model: at, the release that is finished; started, one that has started; doubt, the run that was cut or that failed. */
const serving = model => model.doubt?.phase === 'all' ? [] : model.doubt?.phase === 'start' ? [model.at] : model.doubt?.phase === 'finish' ? [model.started] : model.started ? [model.at, model.started] : [model.at];

const oldWithoutPhases = (model, release) => release === '1.0.0' && model.at === '1.0.0' && model.started !== undefined;

/** What the manual promises for a run: 'ok', 'refused', or undefined where it does not say. */
function promise(model, release, phase, by) {
    if (model.poisoned) { return undefined; }
    // 2026-12-31-old-script-without-phases-says-up-to-date-in-an-upgrade.md
    if (oldWithoutPhases(model, release) && !process.env.KNOWN_TOO) { return undefined; }
    // psql gives the parameter "phase" to a script that has none, and gets an error; the runner knows better.
    if (release === '1.0.0' && by === 'psql' && phase !== 'all') { return 'refused'; }
    if (model.doubt) { return model.doubt.release === release && model.doubt.phase === phase ? 'ok' : undefined; }
    if (phase === 'start') {
        if (model.started) { return model.started === release ? 'ok' : 'refused'; }
        return release === model.at || compatible(release).includes(model.at) ? 'ok' : 'refused';
    }
    if (phase === 'finish') { return release === (model.started ?? model.at) ? 'ok' : 'refused'; }
    if (model.started) { return model.started === release ? 'ok' : able(release, model.started) ? undefined : 'refused'; }
    return able(release, model.at) ? 'ok' : 'refused';
}

/** The ways in which a run ends in the middle: the server ends its session, its program is killed, the server crashes and comes back. */
const HOW = { cut: 'cut', kill: 'killed', crash: 'server crashed', failover: 'primary replaced' };

class Run {
    constructor(release, phase, by, cut, how = 'cut') { Object.assign(this, { release, phase, by, cut, how }); }
    check() { return true; }
    toString() { return `${this.phase} ${this.release} by ${this.by}${this.cut === undefined ? '' : `, ${HOW[this.how]} after ${this.cut} ms`}`; }
    async run(model, shop) {
        // 2026-12-31-too-old-locks-out-the-version-that-serves.md: a full run that is refused as too old marks the database as failed.
        if (this.phase === 'all' && !process.env.KNOWN_TOO && !able(this.release, model.at) && holds(this.release, model.at)) { return; }
        const { server, database } = shop, promised = promise(model, this.release, this.phase, this.by), before = await shop.state();
        let over = false;
        let child;
        const going = migrate(server, database, { upgrade: this.release, phase: this.phase, by: this.by }, one => { child = one; }).then(answer => { over = true; return answer; });
        let met = 0, lost = false;
        // A third of the times the replica gets all that the primary has, a third nothing more once the session of the run is there, and a third nothing of the run at all.
        if (this.how === 'failover') { await server.together(); if (this.cut % 3 === 2) { await server.fallBehind(); } }
        if (this.cut !== undefined) {
            // From the moment when the session is there.
            // (asked by the open connection: a psql in the container is slower than many a run)
            for (let i = 0; i < 2000 && !over; i++) { if (await shop.running() > 0) { break; } await wait(5); }
            const behind = this.how === 'failover' && this.cut % 3 === 1 ? server.fallBehind() : undefined;
            await wait(this.cut);
            await behind;
            if (this.how === 'failover') { met = over ? 0 : 1; await server.failover(); lost = true; }
            else if (!over && this.how === 'crash') { met = 1; await server.crash(); }
            else if (!over && this.how === 'kill') { met = 1; child.kill('SIGKILL'); await gone(server, database); }
            else if (!over) { met = await shop.running('pg_terminate_backend(pid)'); }
        }
        const answer = await going, words = said(answer.out).split('\n').slice(-3).join(' / ').slice(0, 700);
        shop.story.push(`${this} -> ${answer.code}${met > 0 ? ` (${HOW[this.how]})` : ''}`);
        // A run that said "done" can be lost with the primary, wholly or in part: only the database knows.
        if (lost && answer.code === 0 && before === await shop.state()) { return this.after(model, shop); }
        if ((answer.code !== 0 && met > 0) || (lost && promised !== 'refused')) {
            const truth = await shop.truth();
            // It can have been refused before the cut, and it can have come to its end.
            const refused = promised === 'refused' && before === await shop.state();
            if (!refused) {
                must(promised !== 'refused', `${this} has to be refused, and changed the database before the cut`);
                model.doubt = { release: this.release, phase: this.phase };
                if (truth.word === 'finished' && truth.phase === this.release && this.phase !== 'start') { model.at = this.release; model.started = undefined; model.doubt = undefined; }
                else if (this.phase === 'finish') { model.started = this.release; }
            }
            return this.after(model, shop);
        }
        if (promised === 'ok') { must(answer.code === 0, `${this} has to go through: ${words}`); }
        if (promised === 'refused') { must(answer.code !== 0, `${this} has to be refused, and went through: ${words}`); }
        if (answer.code !== 0) {
            if (before !== await shop.state()) {
                must(promised !== 'refused', `${this} was refused and changed the database`);
                must(model.poisoned || model.doubt, `${this} failed and changed the database: ${words}`);
            }
            if (model.poisoned && /own_block/.test(answer.out)) {
                model.doubt = { release: this.release, phase: this.phase };
                if (this.phase === 'finish') { model.started = this.release; }
            } else { must(/release|compatible|script/.test(answer.out), `${this} is refused without a reason: ${words}`); }
        } else if (oldWithoutPhases(model, this.release) || (model.doubt && this.release === model.at && this.release !== model.doubt.release)) {
            // The script of the release before says that all is well, and changes nothing: the started or broken upgrade is still there.
            must(before === await shop.state(), `${this} changed the database`);
        } else if (this.phase === 'start' && model.doubt?.phase === 'finish' && this.release === model.doubt.release && (await shop.truth()).word === 'finishing') {
            // Its start has run, and says so; the finish that was cut is still to be ended, and the release before stays out.
            must(before === await shop.state(), `${this} changed a database whose finish was cut`);
            must(!(await startCheck(server, database, model.at)).ok, `after a cut finish and ${this}, ${model.at} may start again`);
        } else {
            const nothing = this.phase === 'start' && !model.started && this.release === model.at;
            model.doubt = undefined;
            if (this.phase === 'start') { if (!nothing) { model.started = this.release; } } else { model.at = this.release; model.started = undefined; }
        }
        return this.after(model, shop);
    }
    async after(model, shop) {
        if (!model.started && !model.doubt) {
            await shop.schema(model.at);
            const left = (await leftovers(shop.server, shop.database)).filter(each => each.kind !== 'session');
            must(left.length === 0, `left behind: ${left.map(each => `${each.kind} ${each.name}`).join(', ')}`);
        }
        for (const release of serving(model)) { await shop.visit(release); await shop.values(release); }
    }
}

/** A run that goes on in the way of the manual: which one that is, the moment decides. */
class Next extends Run {
    constructor(aim, by, cut, how) { super(undefined, undefined, by, cut, how); this.aim = aim; }
    toString() { return this.release ? super.toString() : `next (${this.aim}) by ${this.by}${this.cut === undefined ? '' : `, ${HOW[this.how]} after ${this.cut} ms`}`; }
    async run(model, shop) {
        if (model.doubt) { Object.assign(this, model.doubt); }
        else if (model.started) { Object.assign(this, { release: model.started, phase: 'finish' }); }
        else {
            const whole = this.aim % 5 === 0, ways = RELEASES.filter(each => each !== model.at && (whole ? able(each, model.at) : compatible(each).includes(model.at)));
            Object.assign(this, { release: ways[this.aim % Math.max(ways.length, 1)] ?? model.at, phase: whole ? 'all' : 'start' });
        }
        await super.run(model, shop);
    }
}

/** The script of the release that the database is at: once more, or as the old one after the start of the next. */
class Same extends Run {
    constructor(phase, by) { super(undefined, phase, by); }
    toString() { return this.release ? super.toString() : `${this.phase} of the release before by ${this.by}`; }
    async run(model, shop) { this.release = model.at; await super.run(model, shop); }
}

/** A question changes nothing, and the start check answers what the manual says for this moment. */
class Ask {
    constructor(release) { this.release = release; }
    check() { return true; }
    toString() { return `check and dry run of ${this.release}`; }
    async run(model, shop) {
        const before = await shop.state();
        const answer = await startCheck(shop.server, shop.database, this.release);
        const dry = await migrate(shop.server, shop.database, { upgrade: this.release, dry: true });
        shop.story.push(`${this} -> ${answer.ok}, ${dry.code}`);
        must(before === await shop.state(), 'a question changed the database');
        // 2026-12-31-no-dry-run-and-no-status-after-an-archive.md
        must(!/read-only transaction/.test(dry.out) || (ARCHIVED.has(this.release) && !process.env.KNOWN_TOO), `the dry run of ${this.release} cannot be made: ${said(dry.out).slice(0, 300)}`);
        if (!model.doubt) { must(answer.ok === serving(model).includes(this.release), `the start check of ${this.release} says ${answer.ok}: ${answer.words}`); }
        else if (serving(model).includes(this.release) && model.doubt.phase === 'start') { must(answer.ok, `after a ${model.doubt.phase} that did not end, ${this.release} cannot start: ${answer.words}`); }
    }
}

/** What an administrator does by hand. */
class Hand {
    constructor(kind) { this.kind = kind; }
    check(model) { return this.kind === 'block' ? !model.poisoned && !model.doubt && ![model.at, model.started].some(each => WITHOUT_NOTES.includes(each)) : this.kind === 'unblock' ? Boolean(model.poisoned) : !model.hands.includes(this.kind); }
    toString() { return `by hand: ${this.kind}`; }
    async run(model, shop) {
        shop.story.push(`${this}`);
        await shop.server.sql(shop.database, {
            index: 'create index own_index on orders (created_at, id)', table: 'create table own_table (id bigint primary key references customer)',
            block: "alter table customer add constraint own_block check (notes not like 'level %') not valid", unblock: 'alter table customer drop constraint if exists own_block',
        }[this.kind]);
        if (this.kind === 'block') { model.poisoned = true; } else if (this.kind === 'unblock') { model.poisoned = false; } else { model.hands.push(this.kind); }
    }
}

const release = fc.constantFrom(...RELEASES), by = fc.constantFrom('runner', 'psql'), phase = fc.constantFrom('start', 'finish', 'start', 'finish', 'all');
const steps = [
    fc.tuple(release, phase, by).map(([one, which, who]) => new Run(one, which, who)),
    fc.tuple(fc.nat(59), by).map(([aim, who]) => new Next(aim, who)),
    fc.tuple(fc.nat(59), by).map(([aim, who]) => new Next(aim, who)),
    fc.tuple(fc.nat(59), by, fc.integer({ min: 0, max: 90 }), fc.constantFrom(...(given.replica ? ['cut', 'kill', 'crash', 'failover', 'failover', 'failover'] : ['cut', 'kill', 'crash']))).map(([aim, who, cut, how]) => new Next(aim, who, cut, how)),
    fc.tuple(phase, by).map(([which, who]) => new Same(which, who)),
    release.map(one => new Ask(one)),
    fc.constantFrom('index', 'table', 'block', 'unblock').map(kind => new Hand(kind)),
];

const seed = Number(given.seed ?? Date.now() % 1e9), version = Number(given.postgresql ?? 18);
const server = new (given.replica ? TwoServers : Server)(version, `walks-${process.pid}`);
let number = 0, taken = 0;
const ended = { cut: 0, killed: 0, 'server crashed': 0, 'primary replaced': 0 };
await server.up();
try {
    const result = await fc.check(fc.asyncProperty(fc.oneof(release, fc.constantFrom(RELEASES[0], RELEASES[1])), fc.commands(steps, { maxCommands: Number(given.steps ?? 20), size: 'max' }), async (first, commands) => {
        const database = `w${number++}`;
        await server.sql('postgres', `create database ${database}`);
        const shop = new Shop(server, database);
        try {
            number % 5 === 0 && console.log(`${new Date().toISOString().slice(11, 19)} ${number} walks, ${taken} steps`);
            const install = await migrate(server, database, { upgrade: first, install: true });
            must(install.code === 0, `the install of ${first} failed: ${install.out}`);
            await fc.asyncModelRun(() => ({ model: { at: first, started: undefined, doubt: undefined, poisoned: false, hands: [] }, real: shop }), commands);
        } catch (error) {
            console.log(`${new Date().toISOString().slice(11, 19)} broken: installed ${first}; ${shop.story.join('; ')}\n    ${String(error.message).slice(0, 900)}`);
            throw error;
        } finally {
            taken += shop.story.length;
            for (const word of Object.keys(ended)) { ended[word] += shop.story.filter(line => line.endsWith(`(${word})`)).length; }
            await shop.end();
        }
    }), { seed, numRuns: Number(given.walks ?? 10), ...(given.path ? { path: given.path } : {}), maxSkipsPerRun: 1000, interruptAfterTimeLimit: Number(process.env.LIMIT_S ?? 3600) * 1000, markInterruptAsFailure: false });
    console.log(result.failed ? `BROKEN, PostgreSQL ${version}, seed ${seed}, path ${result.counterexamplePath}\n${fc.stringify(result.counterexample)}\n${String(result.errorInstance?.message ?? result.error).slice(0, 1500)}` : `ok: PostgreSQL ${version}, seed ${seed}, ${result.numRuns} walks`);
    console.log(`${number} walks and ${taken} steps played; runs ended in the middle: ${Object.entries(ended).map(([word, n]) => `${word} ${n}`).join(', ')}`);
    if (given.replica) { console.log(`the primary was replaced ${server.failovers} times, and ${Math.round(server.lost / 1024)} kB of its log were lost with it`); }
    process.exitCode = result.failed ? 1 : 0;
} finally { await server.down(); }
