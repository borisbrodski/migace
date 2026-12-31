// client.mjs — a mock application of one release: it knows the schema of its release and nothing else (T7).
//
// Its knowledge is read from a database into which its release was installed fresh. It inserts rows with every column,
// updates every column, reads every table with every column and every view, and calls the procedures. Every request is
// recorded with its planned start, its duration and its result. It carries the name of its release, and a mark in the
// texts it writes, so that another release can look for its rows.
import pg from 'pg';

const APP = "c.relnamespace = 'public'::regnamespace and c.relname !~ '^mig_'";

/** What a release knows: tables with columns, keys and rules, the views with their columns, the procedures. */
export async function modelOf(config) {
    const db = new pg.Client(config);
    await db.connect();
    const rows = async sql => (await db.query(sql)).rows;
    const columns = await rows(`select c.relname as table, c.relkind as kind, a.attname as name, format_type(a.atttypid, a.atttypmod) as type, a.attnotnull as needed
        from pg_class c join pg_attribute a on a.attrelid = c.oid
        where ${APP} and c.relkind in ('r', 'v') and a.attnum > 0 and not a.attisdropped order by c.relname, a.attnum`);
    const keys = await rows(`select c.relname as table, a.attname as column, t.relname as to
        from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_class t on t.oid = k.confrelid
        join pg_attribute a on a.attrelid = c.oid and a.attnum = k.conkey[1] where k.contype = 'f' and ${APP}`);
    const unique = await rows(`select c.relname as table, a.attname as column
        from pg_index i join pg_class c on c.oid = i.indrelid join pg_attribute a on a.attrelid = c.oid and a.attnum = i.indkey[0] where i.indisunique and ${APP}`);
    const procedures = await rows(`select p.oid::regprocedure::text as name from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'p' and p.proname !~ '^mig'`);
    await db.end();
    const tables = {}, views = {};
    for (const each of columns) {
        const into = each.kind === 'r' ? tables : views;
        into[each.table] ??= [];
        into[each.table].push({
            ...each,
            refers: keys.find(key => key.table === each.table && key.column === each.name)?.to,
            unique: unique.some(one => one.table === each.table && one.column === each.name),
        });
    }
    // A table comes after those that it refers to.
    const order = [];
    const visit = table => {
        if (order.includes(table)) { return; }
        tables[table].filter(each => each.refers && each.refers !== table).forEach(each => visit(each.refers));
        order.push(table);
    };
    Object.keys(tables).forEach(visit);
    return { tables, views, order, procedures: procedures.map(each => each.name) };
}

export class Client {
    /** base: the first id of its rows; no two clients share a range. */
    constructor({ config, model, release, tag, base, rate = 40, seed = 1, connections = 4 }) {
        Object.assign(this, { model, release, tag, base, rate, next: base, own: {}, last: {}, busy: new Set(), record: [], state: seed });
        this.pool = new pg.Pool({ ...config, max: connections, application_name: `shop-${release}-${tag}` });
        this.pool.on('error', () => undefined);
    }

    /** Rows of its own in every table: a new row can refer to them, and updates find something. */
    async prepare() {
        await this.fill(3);
    }

    random(below) {
        this.state = (Math.imul(this.state, 1103515245) + 12345) >>> 0;
        return (this.state >>> 8) % below;
    }

    value(column, id) {
        const { type } = column;
        const length = Number(/\((\d+)\)/.exec(type)?.[1] ?? 60);
        if (type.startsWith('character varying') || type === 'text') {
            // A short column gets the end of the text: there the number of the row is, which makes it unlike the others.
            const text = `${this.tag}-${id}`;
            return column.unique || text.length > length ? text.slice(-length) : `${text}-${'abcdefghij'.slice(this.random(9))}`.slice(0, length);
        }
        if (type === 'boolean') { return this.random(2) === 0; }
        const day = `2026-0${1 + this.random(9)}-1${this.random(9)}`;
        if (type === 'date') { return day; }
        if (type.startsWith('timestamp')) { return `${day} 10:00:00`; }
        return 1 + this.random(5);
    }

    /** A row with every column; an optional column is empty now and then. */
    row(table, id) {
        return Object.fromEntries(this.model.tables[table].map(column => {
            if (column.name === 'id') { return ['id', id]; }
            if (!column.needed && this.random(4) === 0) { return [column.name, null]; }
            if (column.refers) {
                const there = this.own[column.refers] ?? [];
                return [column.name, there.length > 0 ? there[this.random(there.length)] : null];
            }
            return [column.name, this.value(column, id)];
        }));
    }

    async ask(kind, what, sql, values, planned = Date.now()) {
        const entry = { start: planned, kind, what, release: this.release };
        this.record.push(entry);
        try {
            const said = await this.pool.query({ text: sql, values, query_timeout: 30_000 });
            entry.result = 'ok';
            return said;
        } catch (error) {
            entry.result = `${error.code ?? 'connection'}: ${error.message}`.slice(0, 200);
            return undefined;
        } finally {
            entry.duration = Date.now() - planned;
        }
    }

    async insert(table, planned) {
        const id = this.next++, row = this.row(table, id), names = Object.keys(row);
        const sql = `insert into "${table}" (${names.map(each => `"${each}"`).join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')})`;
        if (await this.ask('insert', table, sql, Object.values(row), planned)) {
            this.own[table] ??= [];
            this.own[table].push(id);
            this.last[table] ??= {};
            this.last[table][id] = row;
        }
    }

    async update(table, planned) {
        const mine = this.own[table] ?? [];
        const able = this.model.tables[table].filter(each => each.name !== 'id' && !each.refers && !each.unique);
        if (mine.length === 0 || able.length === 0) { return this.insert(table, planned); }
        const id = mine[this.random(mine.length)], column = able[this.random(able.length)], value = this.value(column, id), key = `${table} ${id}`;
        // One write at a time for a row: the last value is known for sure.
        if (this.busy.has(key)) { return this.read(table, false, planned); }
        this.busy.add(key);
        try {
            if (await this.ask('update', `${table}.${column.name}`, `update "${table}" set "${column.name}" = $1 where id = $2`, [value, id], planned)) { this.last[table][id][column.name] = value; }
        } finally { this.busy.delete(key); }
    }

    async read(name, isView, planned) {
        const columns = (isView ? this.model.views : this.model.tables)[name].map(each => `"${each.name}"`).join(', ');
        const mine = isView ? [] : this.own[name] ?? [];
        const sql = `select ${columns} from "${name}" ${mine.length > 0 ? 'where id = $1' : 'limit 5'}`;
        await this.ask('read', name, sql, mine.length > 0 ? [mine[this.random(mine.length)]] : [], planned);
    }

    /** The rows a shop has before the upgrade: some in every table, in the order of their keys. */
    async fill(each = 60) {
        for (const table of this.model.order) {
            for (let i = 0; i < each; i++) { await this.insert(table); }
        }
        const failed = this.record.filter(one => one.result !== 'ok');
        this.record = [];
        if (failed.length > 0) { throw new Error(`the rows do not fit ${this.release}: ${failed[0].what} ${failed[0].result}`); }
    }

    /** One visit of the shop: a row into every table, a change, and every table and view read. Gives what failed. */
    async visit() {
        const from = this.record.length;
        for (const table of this.model.order) { await this.insert(table); await this.update(table); await this.read(table, false); }
        for (const view of Object.keys(this.model.views)) { await this.read(view, true); }
        return this.record.slice(from).filter(each => each.result !== 'ok').map(each => `${this.release}: ${each.kind} ${each.what}: ${each.result}`);
    }

    act(planned) {
        const table = this.model.order[this.random(this.model.order.length)], views = Object.keys(this.model.views), dice = this.random(100);
        if (dice < 25) { return this.insert(table, planned); }
        if (dice < 50) { return this.update(table, planned); }
        if (dice < 80 || views.length === 0) { return this.read(table, false, planned); }
        if (dice < 99) { return this.read(views[this.random(views.length)], true, planned); }
        const name = this.model.procedures.find(each => each.includes('interval'));
        return name ? this.ask('call', name, `call ${name.split('(')[0]}(interval '100 years')`, [], planned) : this.read(table, false, planned);
    }

    /** A steady rate: a request starts when it is planned, whether the ones before have answered or not. */
    start() {
        const begun = Date.now();
        let number = 0;
        this.open = new Set();
        this.timer = setInterval(() => {
            while (begun + number * 1000 / this.rate <= Date.now()) {
                const one = this.act(begun + number * 1000 / this.rate);
                number++;
                this.open.add(one);
                one.finally(() => this.open.delete(one));
            }
        }, 5);
    }

    /** Every request that is on its way ends; start() goes on. */
    async pause() {
        clearInterval(this.timer);
        await Promise.all([...this.open ?? []]);
    }

    async stop() {
        await this.pause();
        this.ended ??= this.pool.end();
        await this.ended;
    }

    summary() {
        const failed = this.record.filter(each => each.result !== 'ok');
        const times = this.record.map(each => each.duration).sort((a, b) => a - b);
        return {
            requests: this.record.length, failed: failed.length,
            p99: Math.round(times[Math.floor(times.length * 0.99)] ?? 0), max: Math.round(times.at(-1) ?? 0),
            errors: [...new Set(failed.map(each => `${each.kind} ${each.what}: ${each.result}`))].slice(0, 5),
        };
    }
}
