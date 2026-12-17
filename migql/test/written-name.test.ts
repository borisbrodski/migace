import { describe, expect, test } from 'vitest';
import { expressionProblem } from '../src/expression-check.js';
import { writtenName } from '../src/written-name.js';

describe('A name as a generated snippet writes it', () => {
    test('stands without quotes when MigQL and PostgreSQL read it as the same name', () => {
        expect(['customer', 'loyalty_level', '_x1', 'value', 'date', 'index', 'rows'].map(writtenName)).toEqual(['customer', 'loyalty_level', '_x1', 'value', 'date', 'index', 'rows']);
    });

    test('stands in quotes when it is a key word of MigQL that is no name', () => {
        expect(['where', 'set', 'like', 'not', 'null', 'check', 'default', 'references', 'is', 'in', 'between', 'true'].map(writtenName))
            .toEqual(['"where"', '"set"', '"like"', '"not"', '"null"', '"check"', '"default"', '"references"', '"is"', '"in"', '"between"', '"true"']);
    });

    test('stands in quotes when PostgreSQL reserves it', () => {
        expect(['left', 'right', 'user', 'order', 'analyse', 'table', 'column', 'create', 'on', 'to', 'for', 'into', 'with', 'all'].map(writtenName))
            .toEqual(['"left"', '"right"', '"user"', '"order"', '"analyse"', '"table"', '"column"', '"create"', '"on"', '"to"', '"for"', '"into"', '"with"', '"all"']);
    });

    test('stands in quotes with upper case, other characters or a digit first; a quote inside is doubled', () => {
        expect(['Wish', 'Mixed Case', '2nd', 'a-b', 'say"x"', ''].map(writtenName)).toEqual(['"Wish"', '"Mixed Case"', '"2nd"', '"a-b"', '"say""x"""', '""']);
    });

    test('is read by MigQL as a name, for every key word of the grammar', async () => {
        const { MigqlGrammar } = await import('../src/generated/grammar.js');
        const { AstUtils, GrammarAST } = await import('langium');
        const words = [...new Set(AstUtils.streamAllContents(MigqlGrammar()).filter(GrammarAST.isKeyword).map(keyword => keyword.value).filter(word => /^[a-z_]+$/.test(word)))];

        expect(words.length).toBeGreaterThan(60);
        for (const word of words) {
            expect(await expressionProblem(`${writtenName(word)} + 1`), word).toBeUndefined();
        }
    });
});
