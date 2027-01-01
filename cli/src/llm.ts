import { readText } from '@openbrod/migace-core';
import * as path from 'node:path';
import { parse, stringify } from 'yaml';
import type { Invocation } from './command.js';
import { UsageError } from './errors.js';
import type { Project } from './project.js';

/**
 * A language model: it takes a system text and a question and returns the text of its answer. `mig baseline` asks
 * one for realistic rows; the tests use a fake that answers from a file of questions and answers.
 */
export interface LanguageModel {
    ask(system: string, question: string): Promise<string>;
}

/** The model did not answer: it cannot be reached, it answered with an error, or it was too slow. */
export class LlmFailed extends Error { }

interface Entry {
    system: string;
    question: string;
    answer: string;
}

/** A file checked out on Windows still matches: without \r, and without white space at the ends of lines. */
const normal = (text: string) => text.replace(/\r\n/g, '\n').split('\n').map(line => line.trimEnd()).join('\n').trim();

/** The fake: it knows the exact questions of its file, and refuses any other with the entry to paste. */
export function fakeModel(file: string): LanguageModel & { unasked(): Entry[] } {
    const entries = (parse(readText(file)) as Entry[] | null) ?? [];
    const asked = new Set<Entry>();
    return {
        async ask(system, question) {
            const entry = entries.find(each => normal(each.system) === normal(system) && normal(each.question) === normal(question));
            if (!entry) {
                const pasted = stringify([{ system: `${normal(system)}\n`, question: `${normal(question)}\n`, answer: '[]\n' }], { blockQuote: 'literal' }).trimEnd();
                throw new LlmFailed(`The file ${file} has no answer to this question. Add this entry and write its answer:\n${pasted}`);
            }
            asked.add(entry);
            return entry.answer;
        },
        unasked: () => entries.filter(entry => !asked.has(entry)),
    };
}

/**
 * The first JSON object or array in an answer, whatever stands around it: a sentence before it, a fenced block.
 * Nothing when the answer has none.
 */
export function firstJson(answer: string, kind: 'object'): Record<string, unknown> | undefined;
export function firstJson(answer: string, kind: 'array'): unknown[] | undefined;
export function firstJson(answer: string, kind: 'object' | 'array'): Record<string, unknown> | unknown[] | undefined {
    const [open, close] = kind === 'object' ? ['{', '}'] : ['[', ']'];
    for (let start = answer.indexOf(open); start >= 0; start = answer.indexOf(open, start + 1)) {
        for (let end = answer.indexOf(close, start); end >= 0; end = answer.indexOf(close, end + 1)) {
            try {
                const value = JSON.parse(answer.slice(start, end + 1)) as unknown;
                if (typeof value === 'object' && value !== null && Array.isArray(value) === (kind === 'array')) {
                    return value as Record<string, unknown> | unknown[];
                }
            } catch {
                // Not yet the end of the value.
            }
        }
    }
    return undefined;
}

export interface ChatSettings {
    /** The base address, such as http://localhost:8080/v1. */
    endpoint: string;
    model: string;
    apiKey?: string;
    timeoutSeconds: number;
}

/** A server with the chat completions of OpenAI, which local servers such as llama.cpp, Ollama and vLLM offer. */
export function chatModel(settings: ChatSettings): LanguageModel {
    return {
        async ask(system, question) {
            const abort = new AbortController();
            const timer = setTimeout(() => abort.abort(), settings.timeoutSeconds * 1000);
            let response: Response;
            try {
                response = await fetch(`${settings.endpoint.replace(/\/+$/, '')}/chat/completions`, {
                    method: 'POST',
                    signal: abort.signal,
                    headers: { 'content-type': 'application/json', ...(settings.apiKey ? { authorization: `Bearer ${settings.apiKey}` } : {}) },
                    body: JSON.stringify({ model: settings.model, temperature: 0, messages: [{ role: 'system', content: system }, { role: 'user', content: question }] }),
                });
                const text = await response.text();
                if (!response.ok) {
                    throw new LlmFailed(`The LLM answered with the status ${response.status}: ${text.slice(0, 200)}`);
                }
                let body: { choices?: Array<{ message?: { content?: unknown } }> };
                try {
                    body = JSON.parse(text) as typeof body;
                } catch {
                    throw new LlmFailed(`The answer of the LLM is no JSON: ${text.slice(0, 200)}`);
                }
                const content = body.choices?.[0]?.message?.content;
                if (typeof content !== 'string') {
                    throw new LlmFailed('The answer of the LLM has no text of a first choice.');
                }
                return content;
            } catch (error) {
                if (error instanceof LlmFailed) {
                    throw error;
                }
                if (abort.signal.aborted) {
                    throw new LlmFailed(`The LLM did not answer within ${settings.timeoutSeconds} seconds.`);
                }
                throw new LlmFailed(`The LLM at ${settings.endpoint} cannot be reached: ${(error as Error).message}`);
            } finally {
                clearTimeout(timer);
            }
        },
    };
}

/** The LLM of the settings, or none: without llm.endpoint, or with --no-llm. `file:` names a file of answers of the fake. */
export function configuredModel(project: Project, invocation: Invocation): LanguageModel | undefined {
    const endpoint = project.settings.get<string | undefined>('llm.endpoint');
    if (!endpoint || invocation.options.has('no-llm')) {
        return undefined;
    }
    if (endpoint.startsWith('file:')) {
        return fakeModel(path.resolve(project.settings.folder, endpoint.slice('file:'.length)));
    }
    const model = project.settings.get<string | undefined>('llm.model');
    if (!model) {
        throw new UsageError(`${project.settings.where('llm.endpoint')}: llm.endpoint names a server; llm.model names the model of it. Set llm.model.`);
    }
    return chatModel({ endpoint, model, apiKey: project.settings.get<string | undefined>('llm.api-key'), timeoutSeconds: project.settings.get<number>('llm.timeout') });
}
