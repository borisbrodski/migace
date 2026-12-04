import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { bookshopCopy, mig, ROOT } from './support.js';

// M5.2-AC-32
describe('mig test, run as a program', () => {
    test('proves the bookshop, and says how long it took on this computer', () => {
        const started = performance.now();

        const run = mig(['test'], bookshopCopy());

        expect(run.code).toBe(0);
        expect(run.stdout).toMatch(/^Proven with 1 baseline\.$/m);
        console.log(`mig test of the bookshop on ${process.platform}: ${((performance.now() - started) / 1000).toFixed(1)} s`);
    });
});

// M5.2-AC-27
describe('The baseline 1.0.0 of the bookshop', () => {
    test('is the dump that tools/bookshop-baseline/make.mjs makes, byte for byte', async () => {
        const { bookshopBaseline, TARGET } = await import(path.join(ROOT, 'tools/bookshop-baseline/make.mjs')) as { bookshopBaseline(): Promise<string>, TARGET: string };

        expect(await bookshopBaseline()).toBe(fs.readFileSync(TARGET, 'utf8'));
    });
});
