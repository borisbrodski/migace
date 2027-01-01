import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, test } from 'vitest';
import { bookshopCopy, mig } from './support.js';

const warnings = (stderr: string) => stderr.split('\n').filter(line => line.includes('a database that is installed new has no row there'));

// M7.39-AC-12: the bookshop inserts its statuses in a snippet and in schema/. Without the second place an upgraded
// database had five statuses and a new one none, and mig test said "Proven".
test('mig test warns where a part fills a table that schema/ leaves without rows, and says nothing where schema/ has the rows too', async () => {
    const folder = bookshopCopy();
    const complete = await mig(['test'], { cwd: folder, env: { NO_COLOR: '1' } });
    expect(warnings(complete.stderr)).toEqual([]);

    fs.writeFileSync(path.join(folder, 'schema/130-reference-data.sql'), '-- The statuses are forgotten here.\n');
    const forgotten = await mig(['test'], { cwd: folder, env: { NO_COLOR: '1' } });

    expect(warnings(forgotten.stderr)).toEqual([
        'warning: 20260518-1000-order-status, part add-statuses inserts rows into order_status, and a database that is installed new has no row there: schema/ makes the table and not its rows. '
        + 'An installation that is upgraded has the rows, and a new one does not. Write the same insert into a file of schema/, behind the table. '
        + 'See https://migace.openbrod.org/docs/first-run/#rows-a-new-database-needs',
    ]);
}, 600_000);
