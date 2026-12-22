import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadModule } from 'libpg-query';
import { describe, expect, test } from 'vitest';
import { parse, stringify } from 'yaml';
import { statementsOf } from '@openbrod/migace-migql';
import { computedColumns, loadStatements, PGLITE, readModel, rowWriter } from '@openbrod/migace-postgresql';
import { llmRowsOf } from '../../src/baseline-command.js';
import { schemaContext } from '../../src/llm-context.js';
import { makeCommand } from '../../src/make-command.js';
import { COMMANDS } from '../../src/main.js';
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
            const schemaModel = await readModel(database, 'public', 'mig_');
            const tables = schemaModel.tables;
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
                // The context without the descriptions of earlier snippets, which need the plan of the project.
                const context = schemaContext(schemaModel, [name], { writing: [], earlier: [] }, Number(process.env.MIGACE_LLM_CONTEXT_LENGTH ?? 8000)).text;
                const result = await llmRowsOf(tables.find(table => table.name === name)!, computed, recorder, writer, context);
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

// M6.2-AC-14, M6.2-AC-15
describe(`mig make with the real model ${model} at ${endpoint}`, () => {
    test('names and describes the snippets of the bookshop without order-status with an answer that is right', async () => {
        const folder = bookshopCopy();
        fs.rmSync(path.join(folder, 'migrations', '20260518-1000-order-status.migql.yaml'));
        fs.rmSync(path.join(folder, 'migrations', '20260622-0900-repair-order-status.migql.yaml'));
        const make = makeCommand(PGLITE, { now: () => new Date(2026, 11, 6, 9, 5), uid: () => '01REALMODEL' });
        const started = performance.now();
        const { stdout, stderr } = await mig(['make', '--batch'], {
            cwd: folder, commands: [...COMMANDS.filter(command => command.name !== 'make'), make],
            env: { NO_COLOR: '1', MIGACE_LLM_ENDPOINT: endpoint, MIGACE_LLM_MODEL: model, MIGACE_LLM_TIMEOUT: process.env.MIGACE_LLM_TIMEOUT ?? '600',
                ...(process.env.MIGACE_LLM_API_KEY ? { MIGACE_LLM_API_KEY: process.env.MIGACE_LLM_API_KEY } : {}) },
        });
        const seconds = ((performance.now() - started) / 1000).toFixed(1);
        const files = fs.readdirSync(path.join(folder, 'migrations')).filter(file => file.startsWith('20261206'));
        const docs = files.flatMap(file => [file, ...fs.readFileSync(path.join(folder, 'migrations', file), 'utf8').split('\n')
            .filter(line => /^(doc: | {2}- |\s+doc: )/.test(line)).map(line => `  ${line}`)]);
        fs.appendFileSync(process.env.MIGACE_LLM_RESULTS!, `\nmig make with the real model, ${seconds} s:\n${stderr.split('\n').filter(line => line.includes('LLM')).map(line => `  ${line}`).join('\n')}\n` +
            `${stdout.slice(stdout.indexOf('Wrote')).split('\n').map(line => `  ${line}`).join('\n')}\n${docs.map(line => `  ${line}`).join('\n')}\n`);

        expect(stderr).not.toMatch(/warning: the (LLM did not help|answer of the LLM is not used)/);
        expect(files.length).toBeGreaterThan(0);
    }, 900_000);
});

// M6.3-AC-17
describe(`mig make with the real model ${model} at ${endpoint}, for test data`, () => {
    test('gives the entries of the bookshop without order-status values of which at least half are kept', async () => {
        const folder = bookshopCopy();
        fs.rmSync(path.join(folder, 'migrations', '20260518-1000-order-status.migql.yaml'));
        fs.rmSync(path.join(folder, 'migrations', '20260622-0900-repair-order-status.migql.yaml'));
        const make = makeCommand(PGLITE, { now: () => new Date(2026, 11, 6, 9, 5), uid: () => '01REALMODEL' });
        const started = performance.now();
        // The answer in the terminal is the status of the orders that exist; without it a todo is left and no test data is asked for.
        const { stdout, stderr } = await mig(['make', 'order-status'], {
            cwd: folder, commands: [...COMMANDS.filter(command => command.name !== 'make'), make], answers: ['5'],
            env: { NO_COLOR: '1', MIGACE_LLM_ENDPOINT: endpoint, MIGACE_LLM_MODEL: model, MIGACE_LLM_TIMEOUT: process.env.MIGACE_LLM_TIMEOUT ?? '600',
                ...(process.env.MIGACE_LLM_API_KEY ? { MIGACE_LLM_API_KEY: process.env.MIGACE_LLM_API_KEY } : {}) },
        });
        const seconds = ((performance.now() - started) / 1000).toFixed(1);
        const text = fs.readFileSync(path.join(folder, 'migrations', '20261206-0905-order-status.migql.yaml'), 'utf8');
        fs.appendFileSync(process.env.MIGACE_LLM_RESULTS!, `\nmig make with the real model, test data, ${seconds} s:\n${stderr.split('\n').filter(line => line.startsWith('warning: ')).map(line => `  ${line}`).join('\n')}\n` +
            `${text.slice(text.indexOf('testdata:')).split('\n').map(line => `  ${line}`).join('\n')}\n  ${stdout.split('\n').find(line => line.startsWith('Test data: ')) ?? 'no line about the test data'}\n`);

        const [, kept, wanted] = /^Test data: .*, (\d+) of (\d+) values/m.exec(stdout)!.map(Number);
        expect(kept).toBeGreaterThanOrEqual(wanted / 2);
    }, 900_000);
});
