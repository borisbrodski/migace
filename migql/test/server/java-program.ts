import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const JAVA_BUILD = fileURLToPath(new URL('../../../clients/java/build', import.meta.url));

/** Without a JDK the tests of the Java program are left out. */
export const hasJdk = spawnSync('java', ['-version']).status === 0;

/**
 * The arguments of `java` that start the runner as a program on a database, with its options behind the address.
 * `build` is the folder into which the build of the runner writes. Without the runner and its driver there, the test
 * says what it needs, where it would fail with a folder that is missing.
 */
export function programArguments(connection: { host: string, port: number, user: string }, database: string, options: string[], build = JAVA_BUILD): string[] {
    const jar = path.join(build, 'libs', 'migace-runner.jar');
    const driver = path.join(build, 'driver');
    const drivers = fs.existsSync(driver) ? fs.readdirSync(driver).map(file => path.join(driver, file)) : [];
    if (!fs.existsSync(jar) || drivers.length === 0) {
        throw new Error('The Java runner is not built: this test needs clients/java/build/libs/migace-runner.jar and the PostgreSQL driver in clients/java/build/driver. '
            + 'Build them with "node tools/java.mjs jar copyDriver", or run "npm run test:server", which does.');
    }
    // The driver sets the zone of a session to that of its Java machine: UTC here, so that a run says the same on every computer.
    return ['-cp', [jar, ...drivers].join(path.delimiter), '-Duser.timezone=UTC', 'org.openbrod.migace.Main',
        '--url', `jdbc:postgresql://${connection.host}:${connection.port}/${database}`, '--user', connection.user, '--schema', 'public', ...options];
}

/** Starts the program and gives its end, so that several of them run at the same time. */
export function programStarted(args: string[]): Promise<{ code: number | null, lines: string[], errors: string }> {
    return new Promise((resolve, reject) => {
        const child = spawn('java', args);
        let output = '';
        let errors = '';
        child.stdout.on('data', (data: Buffer) => { output += data.toString('utf8'); });
        child.stderr.on('data', (data: Buffer) => { errors += data.toString('utf8'); });
        child.on('error', reject);
        child.on('close', code => resolve({ code, lines: output.split(/\r?\n/).filter(line => line.length > 0), errors }));
    });
}
