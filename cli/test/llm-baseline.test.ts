import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { statementsOf } from '@migace/migql';
import { loadStatements, PGLITE } from '@migace/postgresql';
import { bookshopCopy, mig } from './support.js';

const ANSWERS = fileURLToPath(new URL('./llm/answers.yaml', import.meta.url));
const FAKE = { MIGACE_LLM_ENDPOINT: `file:${ANSWERS}` };
const steps = (stdout: string) => stdout.split('\n').filter(line => /^\S/.test(line));

/** A baseline of the bookshop, made with the given environment. */
async function baseline(env: Record<string, string>, ...args: string[]) {
    const folder = bookshopCopy();
    fs.rmSync(path.join(folder, 'baselines'), { recursive: true });
    const result = await mig(['baseline', '1.3.0', ...args], { cwd: folder, env });
    return { folder, ...result };
}

async function query(folder: string, sql: string) {
    const database = await PGLITE.create();
    try {
        await loadStatements(database, statementsOf(fs.readFileSync(path.join(folder, 'baselines/1.3.0/1.3.0.sql'), 'utf8')).map(each => ({ ...each, file: 'x' })));
        return await database.query(sql);
    } finally {
        await database.close();
    }
}

// M5.4-AC-13, M5.4-AC-14, M5.4-AC-18
describe('mig baseline with the fake LLM', () => {
    test('adds realistic rows after the generated ones, drops the rows that the database refuses, and mig test passes on it', async () => {
        const { folder, code, stdout } = await baseline(FAKE);

        expect(code).toBe(0);
        expect(stdout).toContain('  book: 5 rows of the LLM');
        expect(stdout).toContain('  order_status: 4 rows of the LLM, 1 dropped: duplicate key value violates unique constraint "uq_order_status_code"');
        expect(stdout).toContain('  order_status: the LLM gave keys that are no plain column, which were ignored: colour');
        expect(stdout).toContain('  review: 4 rows of the LLM, 1 dropped: new row for relation "review" violates check constraint "review_stars_check"');
        expect(await query(folder, "select title from public.book where title = 'Things Fall Apart'")).toEqual([{ title: 'Things Fall Apart' }]);
        expect(steps((await mig(['test'], { cwd: folder })).stdout).at(-1)).toBe('Proven with 1 baseline.');
    });

    // M5.4-AC-12
    test('spreads the foreign keys of the rows of the LLM over the referenced rows', async () => {
        const { folder } = await baseline(FAKE);

        const [{ customers }] = await query(folder, "select count(distinct customer_id)::integer as customers from public.orders where status in ('OPEN', 'PAID', 'SHIPPED', 'CANCELLED')");

        expect(customers).toBeGreaterThan(1);
    });
});

// M5.4-AC-05, M5.4-AC-09
describe('The committed file of the fake', () => {
    test('has an entry for every question that mig baseline of the bookshop asks, and no other; no question holds a value of a row', async () => {
        const entries = parse(fs.readFileSync(ANSWERS, 'utf8')) as Array<{ question: string }>;
        const { stdout } = await baseline(FAKE);

        expect(stdout.split('\n').filter(line => / rows? of the LLM/.test(line))).toHaveLength(entries.length);
        for (const entry of entries) {
            expect(entry.question).not.toMatch(/titletitle|namename|OPEN|Shipped|Harbour|@example/);
        }
    });
});

// M5.4-AC-15, M5.4-AC-16
describe('The options of the LLM', () => {
    test('without llm.endpoint the baseline is made as before, and one line says that an LLM could add realistic rows', async () => {
        const { code, stdout } = await baseline({});

        expect(code).toBe(0);
        expect(stdout).toContain('An LLM could add realistic rows: set llm.endpoint, see mig config.');
    });

    test('--no-llm makes the baseline without it; --llm-rows takes a number from 1 to 100', async () => {
        const without = await baseline(FAKE, '--no-llm');
        const wrong = await baseline(FAKE, '--llm-rows', '500');

        expect(without.stdout).not.toContain('of the LLM');
        expect(wrong.code).toBe(2);
        expect(wrong.stderr).toContain('mig baseline: --llm-rows takes a whole number from 1 to 100.');
    });

    test('a server needs its model', async () => {
        const { code, stderr } = await baseline({ MIGACE_LLM_ENDPOINT: 'http://127.0.0.1:9/v1' });

        expect(code).toBe(2);
        expect(stderr).toContain('MIGACE_LLM_ENDPOINT: llm.endpoint names a server; llm.model names the model of it. Set llm.model.');
    });
});

// M5.4-AC-17
describe('An LLM that cannot be reached', () => {
    test('gives a warning; the baseline is made with the generated rows, the command ends with exit code 0, and the summary says why', async () => {
        const { code, stdout, stderr } = await baseline({ MIGACE_LLM_ENDPOINT: 'http://127.0.0.1:9/v1', MIGACE_LLM_MODEL: 'gemma' });

        expect(code).toBe(0);
        expect(stderr).toMatch(/^warning: The LLM at http:\/\/127\.0\.0\.1:9\/v1 cannot be reached: .* The baseline is made with the generated rows only\.$/m);
        expect(stdout).toMatch(/^ {2}no rows of the LLM for book, customer, order_item, order_status, orders, review: The LLM at http/m);
    });
});
