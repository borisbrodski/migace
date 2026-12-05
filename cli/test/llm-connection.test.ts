import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { chatModel, fakeModel, LlmFailed } from '../src/llm.js';
import { folderWith } from './support.js';

// M5.4-AC-01, M5.4-AC-02, M5.4-AC-03, M5.4-AC-04
describe('The fake language model', () => {
    const FILE = [
        '- system: You write test rows for a bookshop.',
        '  question: |',
        '    Table: book',
        '    Write 2 rows.',
        '  answer: |',
        `    [{ "title": "The Trial" }, { "title": "Middlemarch" }]`,
        '',
    ].join('\n');

    test('answers from a file of entries with system, question and answer', async () => {
        const model = fakeModel(path.join(folderWith({ 'answers.yaml': FILE }), 'answers.yaml'));

        expect(await model.ask('You write test rows for a bookshop.', 'Table: book\nWrite 2 rows.')).toBe('[{ "title": "The Trial" }, { "title": "Middlemarch" }]\n');
    });

    test('compares without \\r and without white space at the ends of lines', async () => {
        const model = fakeModel(path.join(folderWith({ 'answers.yaml': FILE.replace(/\n/g, '\r\n') }), 'answers.yaml'));

        expect(await model.ask('You write test rows for a bookshop.  ', 'Table: book   \r\nWrite 2 rows.\n')).toContain('The Trial');
    });

    test('refuses a question that the file does not have, and shows it as an entry to paste', async () => {
        const file = path.join(folderWith({ 'answers.yaml': FILE }), 'answers.yaml');

        await expect(fakeModel(file).ask('You write test rows for a bookshop.', 'Table: review\nWrite 2 rows.')).rejects.toThrow([
            `The file ${file} has no answer to this question. Add this entry and write its answer:`,
            '- system: |',
            '    You write test rows for a bookshop.',
            '  question: |',
            '    Table: review',
            '    Write 2 rows.',
            '  answer: |',
            '    []',
        ].join('\n'));
    });

    test('of an empty file has no entry and refuses every question', async () => {
        const model = fakeModel(path.join(folderWith({ 'answers.yaml': '' }), 'answers.yaml'));

        expect(model.unasked()).toEqual([]);
        await expect(model.ask('You write test rows for a bookshop.', 'Table: book\nWrite 2 rows.')).rejects.toThrow('has no answer to this question');
    });

    test('says which entries were asked', async () => {
        const model = fakeModel(path.join(folderWith({ 'answers.yaml': FILE }), 'answers.yaml'));
        expect(model.unasked()).toHaveLength(1);

        await model.ask('You write test rows for a bookshop.', 'Table: book\nWrite 2 rows.');

        expect(model.unasked()).toEqual([]);
    });
});

// M5.4-AC-22, M5.4-AC-23
describe('The connection to a server with the chat completions of OpenAI', () => {
    const servers: http.Server[] = [];
    afterEach(async () => {
        await Promise.all(servers.splice(0).map(server => new Promise(resolve => server.close(resolve))));
    });

    /** A server in the test process that answers as the test says, and records what it got. */
    async function server(answer: (body: unknown) => { status: number, body: string } | 'never'): Promise<{ endpoint: string, requests: Array<{ body: unknown, authorization?: string }> }> {
        const requests: Array<{ body: unknown, authorization?: string }> = [];
        const created = http.createServer((request, response) => {
            let text = '';
            request.on('data', chunk => { text += chunk; });
            request.on('end', () => {
                const body = JSON.parse(text) as unknown;
                requests.push({ body, ...(request.headers.authorization ? { authorization: request.headers.authorization } : {}) });
                expect(request.url).toBe('/v1/chat/completions');
                const reply = answer(body);
                if (reply !== 'never') {
                    response.writeHead(reply.status, { 'content-type': 'application/json' }).end(reply.body);
                }
            });
        });
        servers.push(created);
        await new Promise<void>(resolve => created.listen(0, '127.0.0.1', resolve));
        return { endpoint: `http://127.0.0.1:${(created.address() as AddressInfo).port}/v1`, requests };
    }

    const OK = { status: 200, body: JSON.stringify({ choices: [{ message: { role: 'assistant', content: '[{"title": "Emma"}]' } }] }) };

    test('sends the model, the system text and the question as two messages with temperature 0, and takes the text of the first choice', async () => {
        const { endpoint, requests } = await server(() => OK);

        const answer = await chatModel({ endpoint, model: 'gemma', timeoutSeconds: 5 }).ask('system text', 'the question');

        expect(answer).toBe('[{"title": "Emma"}]');
        expect(requests).toEqual([{ body: { model: 'gemma', temperature: 0, messages: [{ role: 'system', content: 'system text' }, { role: 'user', content: 'the question' }] } }]);
    });

    test('sends a key as a bearer token', async () => {
        const { endpoint, requests } = await server(() => OK);

        await chatModel({ endpoint, model: 'gemma', apiKey: 'secret', timeoutSeconds: 5 }).ask('s', 'q');

        expect(requests[0].authorization).toBe('Bearer secret');
    });

    test.each([
        [() => ({ status: 500, body: '{"error": "out of memory"}' }), /^The LLM answered with the status 500: \{"error": "out of memory"\}$/],
        [() => ({ status: 200, body: '{"result": 1}' }), /^The answer of the LLM has no text of a first choice\.$/],
        [() => ({ status: 200, body: 'not json' }), /^The answer of the LLM is no JSON:/],
    ])('fails with a reason when the server fails: %#', async (answer, message) => {
        const { endpoint } = await server(answer);

        const failure = await chatModel({ endpoint, model: 'gemma', timeoutSeconds: 5 }).ask('s', 'q').then(() => new Error('no failure'), (error: Error) => error);

        expect(failure).toBeInstanceOf(LlmFailed);
        expect(failure.message).toMatch(message);
    });

    test('fails when no answer comes before the time limit', async () => {
        const { endpoint } = await server(() => 'never');

        await expect(chatModel({ endpoint, model: 'gemma', timeoutSeconds: 0.2 }).ask('s', 'q')).rejects.toThrow('The LLM did not answer within 0.2 seconds.');
    });

    test('fails when the server cannot be reached', async () => {
        await expect(chatModel({ endpoint: 'http://127.0.0.1:9/v1', model: 'gemma', timeoutSeconds: 5 }).ask('s', 'q')).rejects.toThrow(/^The LLM at http:\/\/127\.0\.0\.1:9\/v1 cannot be reached:/);
    });
});

describe('The committed file of the fake', () => {
    test('is a list of entries', () => {
        expect(fs.existsSync(new URL('./llm/answers.yaml', import.meta.url))).toBe(true);
    });
});
