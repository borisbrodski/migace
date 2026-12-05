import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadModule } from 'libpg-query';
import { describe, expect, test } from 'vitest';
import { parse, stringify } from 'yaml';
import { statementsOf } from '@migace/migql';
import { computedColumns, loadStatements, PGLITE, readModel, rowWriter } from '@migace/postgresql';
import { llmRowsOf } from '../../src/baseline-command.js';
import { chatModel, type LanguageModel } from '../../src/llm.js';
import { bookshopCopy, mig } from '../support.js';

const ANSWERS = fileURLToPath(new URL('../llm/answers.yaml', import.meta.url));
const endpoint = process.env.MIGACE_LLM_ENDPOINT!;
const model = process.env.MIGACE_LLM_MODEL!;
const record = process.env.MIGACE_LLM_RECORD === 'yes';

interface Entry {
    system: string;
    question: string;
    answer: string;
}

// M5.4-AC-25, M5.4-AC-26, M5.4-AC-27
describe(`The real model ${model} at ${endpoint}`, () => {
    test('answers every question of the bookshop so that at least half of the asked rows of every table are inserted', async () => {
        const entries = parse(fs.readFileSync(ANSWERS, 'utf8')) as Entry[];
        const folder = bookshopCopy();
        expect((await mig(['baseline', 'real', '--no-llm'], { cwd: folder })).code).toBe(0);
        await loadModule();
        const database = await PGLITE.create();
        const results: string[] = [];
        try {
            await loadStatements(database, statementsOf(fs.readFileSync(path.join(folder, 'baselines/real/real.sql'), 'utf8')).map(each => ({ ...each, file: 'real.sql' })));
            const tables = (await readModel(database, 'public', 'mig_')).tables;
            const computed = await computedColumns(database, 'public');
            const writer = rowWriter(database, 'public');
            const real = chatModel({ endpoint, model, apiKey: process.env.MIGACE_LLM_API_KEY, timeoutSeconds: Number(process.env.MIGACE_LLM_TIMEOUT ?? 600) });
            for (const entry of entries) {
                const name = /^Table: (\S+)$/m.exec(entry.question)![1];
                const recorder: LanguageModel & { rows: number } = {
                    rows: Number(/^Write (\d+) rows/m.exec(entry.question)![1]),
                    ask: async (system, question) => {
                        const started = performance.now();
                        const answer = await real.ask(system, question);
                        results.push(`${name}: answered in ${((performance.now() - started) / 1000).toFixed(1)} s`);
                        if (record) {
                            entry.answer = answer.endsWith('\n') ? answer : `${answer}\n`;
                        }
                        return answer;
                    },
                };
                const result = await llmRowsOf(tables.find(table => table.name === name)!, computed, recorder, writer);
                results.push(...result.summary, ...(result.failure ? [`${name}: ${result.failure}`] : []));
                expect.soft(result.inserted, `${name}: ${result.summary.join('; ')}${result.failure ?? ''}`).toBeGreaterThanOrEqual(recorder.rows / 2);
            }
        } finally {
            await database.close();
            fs.writeFileSync(process.env.MIGACE_LLM_RESULTS!, `The real model ${model} at ${endpoint}:\n${results.map(line => `  ${line}`).join('\n')}\n`);
        }
        if (record) {
            const header = fs.readFileSync(ANSWERS, 'utf8').split('\n').filter(line => line.startsWith('#')).join('\n');
            fs.writeFileSync(ANSWERS, `${header}\n${stringify(entries, { blockQuote: 'literal', lineWidth: 0 })}`);
        }
    });
});
