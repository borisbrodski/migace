// two-servers.mjs — a primary with a streaming replica behind one address, for walks.mjs --replica yes (T6, T8).
//
// failover() does what a manager such as Patroni does: the primary dies, the replica takes over, and a new replica is
// made from it. The replica is asynchronous, as in most setups: what the primary did not send before it died is lost.
// fallBehind() makes that loss real: from that moment on the primary sends nothing more.
import * as net from 'node:net';
import { Server, run } from '../search/play.mjs';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export class TwoServers extends Server {
    number = 0; failovers = 0; lost = 0;

    async up() {
        this.relay = net.createServer(client => {
            const server = net.connect(this.target, '127.0.0.1');
            const close = () => { client.destroy(); server.destroy(); };
            for (const each of [client, server]) { each.on('error', close); each.on('close', close); each.setNoDelay(true); }
            client.pipe(server); server.pipe(client);
        });
        await new Promise(resolve => this.relay.listen(0, '127.0.0.1', resolve));
        await super.up();
        await this.psql('postgres', "\\! echo 'host replication all all scram-sha-256' >> $PGDATA/pg_hba.conf\nselect pg_reload_conf()");
        await this.attach();
    }
    /** The port of the relay stays; what it leads to changes. */
    async address() { await super.address(); this.target = Number(this.port); this.port = this.relay.address().port; }

    async attach() {
        this.replica = `migace-pg-${this.name}-r${++this.number}`;
        const image = `docker.io/library/postgres:${this.version}`;
        const started = await run('podman', ['run', '-d', '--name', this.replica, '--label', 'org.openbrod.migace.field=pg', '--memory', '768m', '--memory-swap', '768m', '--shm-size', '256m', '--user', 'postgres',
            '--network', 'slirp4netns:allow_host_loopback=true', '-e', 'POSTGRES_PASSWORD', '-e', 'PGPASSWORD', '-p', '127.0.0.1::5432', '--entrypoint', 'sh', image, '-c',
            `[ -s "$PGDATA/copied" ] || { rm -rf "$PGDATA"/*; until pg_basebackup -h 10.0.2.2 -p ${this.target} -U postgres -R -X stream -c fast -D "$PGDATA"; do rm -rf "$PGDATA"/*; sleep 0.2; done; rm -f "$PGDATA/copied"; chmod 700 "$PGDATA"; echo yes > "$PGDATA/copied"; }; exec postgres -c max_connections=200 -c fsync=off -c track_functions=all -c wal_retrieve_retry_interval=100ms`],
        { env: { POSTGRES_PASSWORD: this.password, PGPASSWORD: this.password } });
        if (started.code !== 0) { throw new Error(started.out); }
        await this.together();
    }
    /** The replica has everything that the primary has: what was there before a run cannot be lost with it. */
    async together() {
        for (let i = 0; i < 600; i++) {
            if ((await this.psql('postgres', "select 1 from pg_stat_replication where state = 'streaming' and flush_lsn = pg_current_wal_flush_lsn()")).out.trim() === '1') { return; }
            await wait(50);
        }
        throw new Error('the replica does not follow');
    }
    async fallBehind() { this.behind = this.psql('postgres', "select pid from pg_stat_replication \\gset\n\\setenv WALSENDER :pid\n\\! kill -STOP $WALSENDER"); await this.behind; }

    async failover() {
        const end = this.behind ? await this.psql('postgres', 'select pg_current_wal_flush_lsn()') : undefined;
        await run('podman', ['kill', '-s', 'KILL', this.box]);
        const dead = this.box;
        this.box = this.replica; await this.address();
        if (end?.code === 0) { this.lost += Number(await this.sql('postgres', `select greatest(0, pg_wal_lsn_diff('${end.out.trim()}', pg_last_wal_receive_lsn()))`)); }
        await this.sql('postgres', 'select pg_promote(true, 30)');
        this.behind = undefined; this.failovers++;
        await run('podman', ['rm', '-f', '-v', dead]);
        await this.attach();
    }
    async down() {
        this.relay.close();
        await run('podman', ['rm', '-f', '-v', this.box, this.replica]);
    }
}
