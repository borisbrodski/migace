import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { ordinaryTextsWithBackslash } from '../../generators/postgresql/native-strings.js';

beforeAll(() => loadModule());

// M7.21-AC-23
describe('The ordinary texts of a statement that have a backslash', () => {
    test('are those in single quotes without a letter before them, as written, in their order', () => {
        expect(ordinaryTextsWithBackslash("update orders set note = 'C:\\new' || 'plain' where note = 'D:\\\\x' or note = 'it''s \\ here'"))
            .toEqual(["'C:\\new'", "'D:\\\\x'", "'it''s \\ here'"]);
    });

    test('a text with E, a text in dollar quotes, a text with U& and a name in double quotes are read the same with both values, and are none of them', () => {
        expect(ordinaryTextsWithBackslash("select E'old\\n', e'x\\y', $$a\\b$$, $tag$c\\d$tag$, U&'d\\0061t', \"a\\name\" from t")).toEqual([]);
    });

    test('a backslash outside a text, in a comment, is none', () => {
        expect(ordinaryTextsWithBackslash("select 'plain' -- a \\ in a comment\n/* and \\ here */ from t")).toEqual([]);
    });

    test('a statement that PostgreSQL cannot read has none: the build says that it cannot read it', () => {
        expect(ordinaryTextsWithBackslash("select 'open")).toEqual([]);
    });

    test('the same text twice is named once', () => {
        expect(ordinaryTextsWithBackslash("select 'a\\b', 'a\\b', 'c\\d'")).toEqual(["'a\\b'", "'c\\d'"]);
    });
});
