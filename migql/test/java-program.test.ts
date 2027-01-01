import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { programArguments } from './server/java-program.js';
import { temporaryFolder } from '../../tools/testing/temporary-folder.js';

const folders: string[] = [];
afterEach(() => folders.splice(0).forEach(folder => fs.rmSync(folder, { recursive: true, force: true })));

/** A build folder of the Java runner with the files that are named. */
function build(...files: string[]): string {
    const folder = temporaryFolder('migace-java-build-');
    folders.push(folder);
    for (const file of files) {
        fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
        fs.writeFileSync(path.join(folder, file), '');
    }
    return folder;
}

const CONNECTION = { host: 'localhost', port: 5432, user: 'shop' };
const NOT_BUILT = /^The Java runner is not built: this test needs clients\/java\/build\/libs\/migace-runner\.jar and the PostgreSQL driver in clients\/java\/build\/driver\. Build them with "node tools\/java\.mjs jar copyDriver", or run "npm run test:server", which does\.$/;

// M7.16-AC-07
describe('The Java program of a test on a server', () => {
    test('is started with the runner and every file of the driver on its class path, in the time zone UTC on every computer, and its options behind the address', () => {
        const folder = build('libs/migace-runner.jar', 'driver/postgresql-42.7.5.jar', 'driver/checker.jar');

        const args = programArguments(CONNECTION, 'bookshop', ['--phase', 'start'], folder);

        expect(args[0]).toBe('-cp');
        expect(args[1].split(path.delimiter).map(each => path.relative(folder, each).split(path.sep).join('/')).sort()).toEqual(['driver/checker.jar', 'driver/postgresql-42.7.5.jar', 'libs/migace-runner.jar']);
        // M7.39-AC-06: the driver gives a session the time zone of its Java machine, and a run says when that is another one than its own.
        expect(args.slice(2)).toEqual(['-Duser.timezone=UTC', 'org.openbrod.migace.Main', '--url', 'jdbc:postgresql://localhost:5432/bookshop', '--user', 'shop', '--schema', 'public', '--phase', 'start']);
    });

    test('says in one line what it needs when the runner or its driver is not built', () => {
        expect(() => programArguments(CONNECTION, 'bookshop', [], build())).toThrow(NOT_BUILT);
        expect(() => programArguments(CONNECTION, 'bookshop', [], build('libs/migace-runner.jar'))).toThrow(NOT_BUILT);
        expect(() => programArguments(CONNECTION, 'bookshop', [], build('driver/postgresql-42.7.5.jar'))).toThrow(NOT_BUILT);
        expect(() => programArguments(CONNECTION, 'bookshop', [], path.join(build(), 'driver', 'empty'))).toThrow(NOT_BUILT);
    });
});
