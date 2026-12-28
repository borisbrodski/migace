import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';

const FOLDER = fileURLToPath(new URL('../../migql/grammars/', import.meta.url));

/** The grammars that MIG-Ace brings for the colours of native SQL, as `migql/grammars/README.md` names them. */
const GRAMMARS = [
    { file: 'postgres.wasm.gz', bytes: 14_977_858, sha256: '5147a8d6816424d3dc3527e824ff1579d392441a6de5b2ca54e35f2d0314413c' },
    { file: 'plpgsql.wasm.gz', bytes: 135_122, sha256: 'fae3d23d0758cfc79fc374295cb584e3db08de3b9d2560828bd644ae9c737ba6' },
];

// M8.5-AC-07, question 165
describe('The grammars for the colours of native SQL', () => {
    test.each(GRAMMARS)('$file is the file that the README names: its size and its digest, unpacked', ({ file, bytes, sha256 }) => {
        const unpacked = gunzipSync(fs.readFileSync(`${FOLDER}${file}`));

        expect(unpacked.length).toBe(bytes);
        expect(createHash('sha256').update(unpacked).digest('hex')).toBe(sha256);
        // WebAssembly: a computer needs nothing but Node for it.
        expect(unpacked.subarray(0, 4).toString('latin1')).toBe('\0asm');
        expect(fs.readFileSync(`${FOLDER}README.md`, 'utf8')).toContain(sha256);
    });

    test('are small enough to come with every install: together under a megabyte, compressed', () => {
        expect(GRAMMARS.reduce((sum, each) => sum + fs.statSync(`${FOLDER}${each.file}`).size, 0)).toBeLessThan(1024 * 1024);
    });

    test('come with their queries and with the licence of their authors', () => {
        expect(fs.readdirSync(FOLDER).sort()).toEqual(['LICENSE-tree-sitter-postgres.txt', 'README.md', 'plpgsql-highlights.scm', 'plpgsql.wasm.gz', 'postgres-highlights.scm', 'postgres.wasm.gz']);
        expect(fs.readFileSync(`${FOLDER}LICENSE-tree-sitter-postgres.txt`, 'utf8')).toContain('Redistribution and use in source and binary forms');
    });
});
