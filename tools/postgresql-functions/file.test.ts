import { describe, expect, test } from 'vitest';
// @ts-expect-error: a module of the tools, written in JavaScript
import { listsFile, majorOf, minorOf } from './file.mjs';

describe('The file of the functions that come with PostgreSQL', () => {
    // M6.5-AC-01
    test('has a list for each version in the order of the versions, and the exact version of the server it was written from', () => {
        expect(listsFile({ 16: ['abs', 'any_value'], 15: ['abs'] }, { 16: '16.16', 15: '15.20' })).toBe([
            '// Written by tools/postgresql-functions.mjs from the catalogue of each version. Do not change it by hand.',
            '',
            '/** The names of the functions and procedures in pg_catalog, for each major version of PostgreSQL that has a list. */',
            'export const BUILT_IN_FUNCTIONS: Record<number, readonly string[]> = {',
            '    15: [',
            "        'abs',",
            '    ],',
            '    16: [',
            "        'abs', 'any_value',",
            '    ],',
            '};',
            '',
            '/** The version of the server that each list was written from. A minor release may add a name. */',
            'export const WRITTEN_FROM: Record<number, string> = {',
            "    15: '15.20',",
            "    16: '16.16',",
            '};',
            '',
        ].join('\n'));
    });

    test('breaks a list into lines of at most 140 characters', () => {
        const names = Array.from({ length: 40 }, (_, index) => `function_number_${index}`);

        const lines = (listsFile({ 15: names }, { 15: '15.20' }) as string).split('\n');

        expect(Math.max(...lines.map(line => line.length))).toBeLessThanOrEqual(140);
        expect(lines.filter(line => line.includes('function_number_')).join(' ').match(/'function_number_\d+',/g)).toHaveLength(40);
    });

    test('reads the versions of a server from what it says: 15.20 (Ubuntu 15.20-1.pgdg22.04+1) is 15.20, of the major version 15', () => {
        expect(minorOf('15.20 (Ubuntu 15.20-1.pgdg22.04+1)')).toBe('15.20');
        expect(minorOf('18.7')).toBe('18.7');
        expect(majorOf('15.20 (Ubuntu 15.20-1.pgdg22.04+1)')).toBe(15);
    });
});
