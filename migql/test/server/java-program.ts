import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const JAVA_BUILD = fileURLToPath(new URL('../../../clients/java/build', import.meta.url));
const JAR = path.join(JAVA_BUILD, 'libs', 'migace-runner.jar');
const DRIVER = path.join(JAVA_BUILD, 'driver');

/** Without a JDK the tests of the Java program are left out. */
export const hasJdk = spawnSync('java', ['-version']).status === 0;

/** The arguments of `java` that start the runner as a program on a database, with its options behind the address. */
export function programArguments(connection: { host: string, port: number, user: string }, database: string, options: string[]): string[] {
    const drivers = fs.readdirSync(DRIVER).map(file => path.join(DRIVER, file));
    return ['-cp', [JAR, ...drivers].join(path.delimiter), 'org.openbrod.migace.Main',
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
