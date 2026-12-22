#!/usr/bin/env node
// The package "migace" where nothing of the repository is: this file and the package are copied into an empty folder,
// the files of the repository are removed, and then this file installs the package and uses it on a project that it
// writes itself. It uses Node and npm only. Usage: node alone.mjs <file of the package>
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const [given] = process.argv.slice(2);
if (given === undefined || !fs.existsSync(given)) {
    console.error('Usage: node alone.mjs <file of the package>');
    process.exit(2);
}
const packageFile = path.resolve(given);
const windows = process.platform === 'win32';
const folder = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'migace-alone-'));

function run(program, args, cwd) {
    const result = spawnSync(windows ? `${program}.cmd` : program, args, { cwd, encoding: 'utf8', shell: windows });
    console.log(`$ ${program} ${args.join(' ')}\n${result.stdout}${result.stderr}`);
    return result;
}

function expected(what, holds) {
    if (!holds) {
        console.error(`FAILED: ${what}`);
        process.exitCode = 1;
    }
}

try {
    expected('npm install <file> succeeds', run('npm', ['install', packageFile, '--no-audit', '--no-fund'], folder).status === 0);

    // A project of its own: one table, and one snippet that adds a column to it, with a test row for the column.
    const project = path.join(folder, 'shop');
    fs.mkdirSync(path.join(project, 'schema'), { recursive: true });
    fs.mkdirSync(path.join(project, 'migrations'));
    fs.writeFileSync(path.join(project, 'migace.yaml'), '');
    fs.writeFileSync(path.join(project, 'schema/10-tables.sql'), 'create table book (id bigint primary key, title varchar(200) not null);\n');
    const mig = (...args) => run('npx', ['--no-install', 'mig', ...args], project);

    const version = mig('--version');
    expected('mig --version prints a version', version.status === 0 && /^\d+\.\d+\.\d+(-dev)?\n$/.test(version.stdout));
    expected('mig baseline makes the first baseline', mig('baseline', 'first', '--no-llm').status === 0);

    fs.writeFileSync(path.join(project, 'schema/10-tables.sql'), 'create table book (id bigint primary key, title varchar(200) not null, author varchar(200));\n');
    fs.writeFileSync(path.join(project, 'migrations/20260302-0900-book-author.migql.yaml'),
        ['migration: 20260302-0900-book-author', 'uid: 01JG0000000000000000000001', 'parts:', '  - add-author:', '      do: alter table book add column author varchar(200)',
            'testdata:', '  - table: book', '    fill: all', "    row: { author: 'Ada Lovelace' }", ''].join('\n'));
    const compiled = mig('compile');
    expected('mig compile writes the script and its fingerprint file', compiled.status === 0
        && fs.existsSync(path.join(project, 'build/migace/migration-script-pg.sql')) && fs.existsSync(path.join(project, 'build/migace/migration-script-pg.json')));
    const tested = mig('test');
    expected('mig test proves the project', tested.status === 0 && /^Proven with 1 baseline\.$/m.test(tested.stdout));
    console.log(process.exitCode ? 'The package does not work alone.' : 'The package works alone.');
} finally {
    fs.rmSync(folder, { recursive: true, force: true });
}
