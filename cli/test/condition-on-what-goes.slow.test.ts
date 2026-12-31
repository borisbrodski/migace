import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, test } from 'vitest';
import { folderWith, mig } from './support.js';

const run = (args: string[], folder: string) => mig(args, { cwd: folder, env: { NO_COLOR: '1' } });
const book = (more: string) => `create table book (id bigint primary key, title varchar(100) not null${more});\n`;
const snippet = (folder: string, name: string, uid: string, lines: string[]) =>
    fs.writeFileSync(path.join(folder, 'migrations', `${name}.migql.yaml`), [`migration: ${name}`, `uid: ${uid}`, ...lines, ''].join('\n'));

// M7.35-AC-06: release 1.1.0 has a repair that nearly every installation leaves out, 1.2.0 drops its column, and the next release changes something else.
test('a repair whose column a later release dropped: the proof of the next release passes, with the part left out in the upgrade from each release, and mig compile says as a note which snippet takes the column away', async () => {
    const folder = folderWith({ 'migace.yaml': '', 'migrations/x.txt': '', 'schema/10-tables.sql': book(', stock integer') });
    const ok = async (args: string[]) => {
        const result = await run(args, folder);
        expect(result.code, `mig ${args.join(' ')}\n${result.stdout}${result.stderr}`).toBe(0);
        return result;
    };
    await ok(['baseline', '1.0.0']);
    snippet(folder, '20260302-0900-repair', '01CONDITION000000000000001', ['parts:', '  - repair:', '      when: exists (select 1 from book where stock < 0)', '      do: update book set stock = 0 where stock < 0',
        'testdata:', '  - table: book', '    fill: all', '  - table: book', '    fill: required']);
    await ok(['release', '1.1.0']);
    fs.writeFileSync(path.join(folder, 'schema/10-tables.sql'), book(''));
    snippet(folder, '20260309-0900-stock-goes', '01CONDITION000000000000002', ['parts:', '  - drop:', '      do: alter table book drop column stock']);
    await ok(['release', '1.2.0']);
    fs.writeFileSync(path.join(folder, 'schema/10-tables.sql'), book(', note text'));
    snippet(folder, '20260316-0900-note', '01CONDITION000000000000003', ['parts:', '  - add:', '      do: alter table book add column note text',
        'testdata:', '  - table: book', '    fill: all', '  - table: book', '    fill: required']);

    const proven = await ok(['test']);

    expect(proven.stdout).not.toMatch(/FAILED|does not exist/);
    expect(proven.stdout).toMatch(/^at 1\.2\.0 +migrated: 1 snippet, 1 part +ok$/m);
    expect(proven.stdout).toMatch(/^at 1\.2\.0 +run again: nothing left to do +ok$/m);

    const compiled = await ok(['compile']);
    expect(compiled.stderr).toBe('migrations/20260302-0900-repair.migql.yaml:4:5: note: the condition of this part asks for the column book.stock, which 20260309-0900-stock-goes, part drop takes away. '
        + 'Where that part has run, the condition cannot be asked again: a script leaves the part out there if an earlier script left it out, and says so in one line. '
        + 'A database that has never decided this part and lacks the column book.stock gets the error of PostgreSQL.\n');
}, 600_000);
