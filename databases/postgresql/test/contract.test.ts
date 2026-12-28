import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, test } from 'vitest';
import { runScript, ScriptFailed, ScriptRefused } from '../src/index.js';

const CONTRACT = fileURLToPath(new URL('../../../clients/contract', import.meta.url));

interface Case {
    description: string;
    script: string;
    scriptName?: string;
    fingerprintFile?: string;
    always?: boolean;
    veto?: { reason?: string };
    parameters?: Record<string, string>;
    answers?: Array<{ columns?: string[], rows?: unknown[][], notices?: string[], error?: { code: string, message: string } }>;
    expected: { outcome: 'success' | 'failure' | 'refused', sent: string[], notices?: string[], error?: { message?: string, code?: string, mentions?: string[] } };
}

const cases = fs.readdirSync(path.join(CONTRACT, 'cases')).filter(file => file.endsWith('.json')).sort()
    .map(file => ({ file, ...JSON.parse(fs.readFileSync(path.join(CONTRACT, 'cases', file), 'utf8')) as Case }));

/** Runs a case against a database that answers as the case says. Returns what a runner is judged by. */
async function play(given: Case) {
    const sent: string[] = [];
    const notices: string[] = [];
    let outcome = 'success';
    let error: { message: string, code?: string } | undefined;
    try {
        await runScript(given.script, async (sql, onNotice) => {
            const answer = given.answers?.[sent.length] ?? {};
            sent.push(sql);
            answer.notices?.forEach(onNotice);
            if (answer.error) {
                throw Object.assign(new Error(answer.error.message), { code: answer.error.code });
            }
            return (answer.rows ?? []).map(row => Object.fromEntries(row.map((value, index) => [answer.columns?.[index] ?? `column${index}`, value])));
        }, {
            parameters: given.parameters, onNotice: notice => notices.push(notice), always: given.always,
            ...(given.veto === undefined ? {} : { veto: () => Promise.resolve(given.veto?.reason) }),
            ...(given.fingerprintFile === undefined ? {} : { fingerprintFile: { text: given.fingerprintFile, script: given.scriptName ?? 'migration-script-pg.sql' } }),
        });
    } catch (thrown) {
        outcome = thrown instanceof ScriptRefused ? 'refused' : thrown instanceof ScriptFailed ? 'failure' : 'unexpected error';
        error = { message: (thrown as Error).message, code: (thrown as ScriptFailed).code };
    }
    return { sent, notices, outcome, error };
}

// M4.3-AC-02, M4.3-AC-01, M4.3-AC-03, M4.3-AC-04, M4.4-AC-08
describe('The cases of the client contract', () => {
    const schema = JSON.parse(fs.readFileSync(path.join(CONTRACT, 'case.schema.json'), 'utf8'));
    const valid = new Ajv2020({ allErrors: true }).compile(schema);

    test('there are cases', () => {
        expect(cases.length).toBeGreaterThanOrEqual(20);
    });

    test.each(cases)('$file follows the schema of a case', given => {
        const { file, ...content } = given;
        valid(content);

        expect(valid.errors ?? [], file).toEqual([]);
    });

    // M7.21-AC-05
    test('the README describes every key of a case, every line of information and every line of psql that a script has', () => {
        const readme = fs.readFileSync(path.join(CONTRACT, 'README.md'), 'utf8');

        for (const word of ['script', 'parameters', 'answers', 'columns', 'rows', 'notices', 'error', 'expected', 'outcome', 'sent', 'mentions',
            'scriptName', 'fingerprintFile', 'always', '-- @migace stored-fingerprint <query>',
            '-- @migace script format=3', '-- @migace label="<text>"', '-- @migace finally', '`\\gset`', '`\\set <name> <value>`', '`\\if <word>`', '`\\elif <word>`', '`\\else`', '`\\endif`',
            '\\if :migace_guard', '\\if :migace_veto', '\\set ON_ERROR_STOP on', '\\set AUTOCOMMIT on']) {
            expect(readme, word).toContain(word);
        }
    });
});

// M4.3-AC-05, M7.6-AC-10
describe('The reference runner passes the client contract', () => {
    test.each(cases)('$file: $description', async given => {
        const played = await play(given);

        expect(played.outcome).toBe(given.expected.outcome);
        expect(played.sent).toEqual(given.expected.sent);
        expect(played.notices).toEqual(given.expected.notices ?? []);
        if (given.expected.error?.message !== undefined) {
            expect(played.error?.message).toBe(given.expected.error.message);
        }
        if (given.expected.error?.code !== undefined) {
            expect(played.error?.code).toBe(given.expected.error.code);
        }
        for (const text of given.expected.error?.mentions ?? []) {
            expect(played.error?.message).toContain(text);
        }
    });
});
