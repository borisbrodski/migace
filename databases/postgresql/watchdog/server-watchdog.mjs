// Keeps a temporary PostgreSQL server no longer than the process that asked for it.
//
// Usage: node server-watchdog.mjs <pg_ctl> <data folder> <port>
//
// The process that starts this watchdog holds its standard input open. When that input ends,
// because the process closed it or because the process itself ended, the watchdog stops the
// server and removes the data folder. A server can therefore not be left behind.
//
// The server is started and stopped with pg_ctl, on every operating system. On Windows there is no other way:
// PostgreSQL refuses to run with the rights of an administrator, and pg_ctl starts it with fewer rights.
// A build server for Windows runs as an administrator.
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import process from 'node:process';

const [pgCtl, dataFolder, port] = process.argv.slice(2);
const logFile = `${dataFolder}.log`;
// The time zone is one for every computer: a session has that of its server unless its client names another, and a run says when it came with another than its own.
const options = `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories= -c fsync=off -c timezone=UTC`;

// On Windows the folder of a server stays in use for a moment after the server has ended: the removal is tried again for
// ten seconds there. A folder that stays is named and fails nothing; the watchdog has done its work when the server is stopped.
const tries = { maxRetries: process.platform === 'win32' ? 50 : 10, retryDelay: 200 };
const remove = () => {
    try {
        fs.rmSync(dataFolder, { recursive: true, force: true, ...tries });
        fs.rmSync(logFile, { force: true, ...tries });
    } catch (error) {
        process.stderr.write(`The folder of the temporary server ${dataFolder} could not be removed: ${error.message}\n`);
    }
};
const serverLog = () => fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';

// When the process that reads the output has ended, writing fails. That is one more sign to stop, not a crash.
process.stdout.on('error', () => stop());

// No pipe to pg_ctl: on Windows the server inherits it, and this call would wait for the server to end.
const started = spawnSync(pgCtl, ['start', '-w', '-t', '40', '-D', dataFolder, '-l', logFile, '-o', options], { stdio: 'ignore' });
if (started.status !== 0) {
    // The first line is for the process number. Without a server it stays empty.
    process.stdout.write(`\n${serverLog()}\npg_ctl start ended with the code ${started.status}. ${started.error?.message ?? ''}`, () => {
        remove();
        process.exit(1);
    });
} else {
    // The first line of this file is the process number of the server.
    const pid = Number(fs.readFileSync(path.join(dataFolder, 'postmaster.pid'), 'utf8').split('\n')[0]);
    process.stdout.write(JSON.stringify({ pid }) + '\n');
    process.stdin.on('end', stop);
    process.stdin.on('close', stop);
    process.stdin.resume();
    // A second sign, because on Windows the end of the input did not arrive when the process was killed:
    // the process that started this watchdog is gone.
    const parent = process.ppid;
    setInterval(() => {
        try {
            process.kill(parent, 0);
        } catch {
            stop();
        }
    }, 500);
}

let stopping = false;
function stop() {
    if (stopping) {
        return;
    }
    stopping = true;
    // A fast shutdown: sessions are ended, the files are closed properly.
    spawnSync(pgCtl, ['stop', '-w', '-t', '60', '-m', 'fast', '-D', dataFolder], { stdio: 'ignore' });
    remove();
    process.exit(0);
}
